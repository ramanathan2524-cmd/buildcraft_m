import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateChannelDto, PostMessageDto } from './dto/chat.dto';

export interface Channel {
  id: string;
  project_id: string | null;
  type: string;
  name: string | null;
  created_at: string;
  unread?: number;
}
export interface Message {
  id: string;
  channel_id: string;
  sender_id: string | null;
  body: string;
  reply_to: string | null;
  created_at: string;
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class ChatService {
  constructor(
    private readonly db: DbService,
    private readonly notifications: NotificationsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async ensureChannelMember(client: PoolClient, channelId: string): Promise<void> {
    const m = (await client.query('select app_is_channel_member($1) as m', [channelId]))
      .rows[0] as { m: boolean } | undefined;
    if (!m?.m) throw new ForbiddenException('Not a member of this channel');
  }

  private async isOrgMember(client: PoolClient, userId: string): Promise<boolean> {
    return (
      (
        await client.query(
          `select 1 from memberships where org_id = current_org_id() and user_id = $1 and status = 'active' limit 1`,
          [userId],
        )
      ).rows.length > 0
    );
  }

  async createChannel(ctx: Ctx, dto: CreateChannelDto): Promise<Channel> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const channel = (
        await client.query(
          `insert into chat_channels (org_id, project_id, type, name, created_by)
             values (current_org_id(), $1, coalesce($2,'group'), $3, current_user_id())
           returning id, project_id, type, name, created_at`,
          [dto.projectId ?? null, dto.type ?? null, dto.name ?? null],
        )
      ).rows[0] as Channel;

      const members = new Set<string>([ctx.userId, ...(dto.memberIds ?? [])]);
      for (const uid of members) {
        if (uid !== ctx.userId && !(await this.isOrgMember(client, uid))) {
          throw new BadRequestException(`User ${uid} is not a member of this organization`);
        }
        // No ON CONFLICT here: the channel is brand-new (no existing members) and
        // ON CONFLICT would additionally enforce the SELECT policy, which the
        // creator does not yet satisfy (they become a member in this same loop).
        await client.query(
          `insert into channel_members (org_id, channel_id, user_id)
             values (current_org_id(), $1, $2)`,
          [channel.id, uid],
        );
      }
      return channel;
    });
  }

  async listChannels(ctx: Ctx): Promise<Channel[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select c.id, c.project_id, c.type, c.name, c.created_at,
                  (select count(*)::int from messages m
                     where m.channel_id = c.id and m.sender_id <> current_user_id()
                       and (cm.last_read_at is null or m.created_at > cm.last_read_at)) as unread
             from chat_channels c
             join channel_members cm on cm.channel_id = c.id and cm.user_id = current_user_id()
            order by c.created_at desc`,
        )
        .then((r) => r.rows as Channel[]),
    );
  }

  /** Channel detail with members + their last_read_at (read receipts). */
  async getChannel(ctx: Ctx, id: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const channel = (
        await client.query(`select id, project_id, type, name, created_at from chat_channels where id = $1`, [id])
      ).rows[0] as Channel | undefined;
      if (!channel) throw new NotFoundException('Channel not found'); // RLS hides non-member channels
      const members = (
        await client.query(
          `select user_id, last_read_at from channel_members where channel_id = $1 order by created_at`,
          [id],
        )
      ).rows;
      return { channel, members };
    });
  }

  async addMember(ctx: Ctx, channelId: string, userId: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (!(await this.isOrgMember(client, userId))) {
        throw new BadRequestException('User is not a member of this organization');
      }
      const row = (
        await client.query(
          `insert into channel_members (org_id, channel_id, user_id)
             values (current_org_id(), $1, $2) on conflict (channel_id, user_id) do nothing
           returning user_id`,
          [channelId, userId],
        )
      ).rows[0] as { user_id: string } | undefined;
      // No row => either already a member, or RLS blocked (not creator/member of the channel).
      if (!row) {
        const already = (
          await client.query(`select 1 from channel_members where channel_id = $1 and user_id = $2`, [channelId, userId])
        ).rows.length;
        if (!already) throw new ForbiddenException('Cannot add members to this channel');
      }
      return { userId };
    });
  }

  async listMessages(ctx: Ctx, channelId: string, before?: string): Promise<Message[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.ensureChannelMember(client, channelId);
      return (
        await client.query(
          `select id, channel_id, sender_id, body, reply_to, created_at from messages
             where channel_id = $1 and deleted_at is null ${before ? 'and created_at < $2::timestamptz' : ''}
             order by created_at desc limit 50`,
          before ? [channelId, before] : [channelId],
        )
      ).rows as Message[];
    });
  }

  async postMessage(ctx: Ctx, channelId: string, dto: PostMessageDto): Promise<Message> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.ensureChannelMember(client, channelId); // clean 403 instead of an RLS error
      const inserted = (
        await client.query(
          `insert into messages (org_id, channel_id, sender_id, body, reply_to)
             values (current_org_id(), $1, current_user_id(), $2, $3)
           returning id, channel_id, sender_id, body, reply_to, created_at`,
          [channelId, dto.body, dto.replyTo ?? null],
        )
      ).rows[0] as Message | undefined;
      if (!inserted) throw new ForbiddenException('Not a member of this channel');

      // keep the sender's own read cursor current
      await client.query(
        `update channel_members set last_read_at = now() where channel_id = $1 and user_id = current_user_id()`,
        [channelId],
      );

      // notify mentioned channel members (in the same transaction)
      for (const uid of dto.mentions ?? []) {
        if (uid === ctx.userId) continue;
        const member = (
          await client.query(`select 1 from channel_members where channel_id = $1 and user_id = $2`, [channelId, uid])
        ).rows.length;
        if (member) {
          await this.notifications.emit(client, uid, 'chat.mention', {
            channelId, messageId: inserted.id,
          });
        }
      }
      return inserted;
    });
  }

  async markRead(ctx: Ctx, channelId: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(
        `update channel_members set last_read_at = now() where channel_id = $1 and user_id = current_user_id()`,
        [channelId],
      ),
    );
  }
}
