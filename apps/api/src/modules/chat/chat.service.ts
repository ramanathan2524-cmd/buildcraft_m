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
  sender_name: string | null;
  body: string;
  reply_to: string | null;
  created_at: string;
  mention_all: boolean;
  mentions: { id: string; name: string }[];
  attachments: {
    id: string;
    kind: string;
    filename: string;
    content_type: string;
    size_bytes: number;
    duration_ms: number | null;
  }[];
}
export interface ChatPerson {
  id: string;
  name: string;
  role: string | null;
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
          `select cm.user_id, cm.last_read_at,
                  coalesce(nullif(u.display_name, ''), split_part(u.email, '@', 1), 'Member') as name
             from channel_members cm left join app_users u on u.id = cm.user_id
            where cm.channel_id = $1 order by cm.created_at`,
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

  /** Active members who can use chat, i.e. everyone who can be tagged. */
  async listPeople(ctx: Ctx): Promise<ChatPerson[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => this.people(client));
  }

  private async people(client: PoolClient, ids?: string[]): Promise<ChatPerson[]> {
    return (
      await client.query(
        `select m.user_id as id, coalesce(nullif(u.display_name, ''), split_part(u.email, '@', 1), 'Member') as name,
                m.primary_role as role
           from memberships m join app_users u on u.id = m.user_id
          where m.org_id = current_org_id() and m.status = 'active'
            and ($1::uuid[] is null or m.user_id = any($1::uuid[]))
            and (exists (select 1 from membership_roles mr
                           join role_permissions rp on rp.role_id = mr.role_id
                           join permissions p on p.id = rp.permission_id
                          where mr.membership_id = m.id and p.key = 'chat:read')
                 or exists (select 1 from access_grants ag
                             where ag.org_id = m.org_id and ag.user_id = m.user_id
                               and ag.permission_key = 'chat:read'
                               and (ag.expires_at is null or ag.expires_at > now())))
          order by 2`,
        [ids ?? null],
      )
    ).rows as ChatPerson[];
  }

  private async fetchMessages(client: PoolClient, where: string, params: unknown[]): Promise<Message[]> {
    return (
      await client.query(
        `select m.id, m.channel_id, m.sender_id,
                coalesce(nullif(u.display_name, ''), split_part(u.email, '@', 1)) as sender_name,
                m.body, m.reply_to, m.created_at, m.mention_all,
                coalesce((select json_agg(json_build_object('id', mu.id,
                            'name', coalesce(nullif(mu.display_name, ''), split_part(mu.email, '@', 1))) order by mu.id)
                            from app_users mu where mu.id = any(m.mentions)), '[]'::json) as mentions,
                coalesce((select json_agg(json_build_object('id', a.id, 'kind', a.kind, 'filename', a.filename,
                            'content_type', a.content_type, 'size_bytes', a.size_bytes,
                            'duration_ms', a.duration_ms) order by a.created_at, a.id)
                            from chat_attachments a where a.message_id = m.id), '[]'::json) as attachments
           from messages m left join app_users u on u.id = m.sender_id
          where m.deleted_at is null and ${where}
          order by m.created_at desc limit 50`,
        params,
      )
    ).rows as Message[];
  }

  async listMessages(ctx: Ctx, channelId: string, before?: string): Promise<Message[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.ensureChannelMember(client, channelId);
      return before
        ? this.fetchMessages(client, 'm.channel_id = $1 and m.created_at < $2::timestamptz', [channelId, before])
        : this.fetchMessages(client, 'm.channel_id = $1', [channelId]);
    });
  }

  async postMessage(ctx: Ctx, channelId: string, dto: PostMessageDto): Promise<Message & { notTagged: string[] }> {
    const orgId = this.requireOrg(ctx);
    const body = (dto.body ?? '').trim();
    const attachmentIds = [...new Set(dto.attachmentIds ?? [])];
    if (!body && attachmentIds.length === 0) throw new BadRequestException('Write a message or attach a file');

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.ensureChannelMember(client, channelId); // clean 403 instead of an RLS error
      const { tagged, notTagged } = await this.resolveMentions(client, ctx.userId, channelId, dto);

      const inserted = (
        await client.query(
          `insert into messages (org_id, channel_id, sender_id, body, reply_to, mentions, mention_all)
             values (current_org_id(), $1, current_user_id(), $2, $3, $4::uuid[], $5)
           returning id`,
          [channelId, body, dto.replyTo ?? null, tagged, dto.mentionAll ?? false],
        )
      ).rows[0] as { id: string };

      if (attachmentIds.length) {
        const sent = await client.query(
          `update chat_attachments set message_id = $1
            where id = any($2::uuid[]) and channel_id = $3 and status = 'ready'
              and message_id is null and uploaded_by = current_user_id()`,
          [inserted.id, attachmentIds, channelId],
        );
        if (sent.rowCount !== attachmentIds.length) {
          throw new BadRequestException('An attachment is not ready or was already sent'); // rolls back
        }
      }

      // keep the sender's own read cursor current
      await client.query(
        `update channel_members set last_read_at = now() where channel_id = $1 and user_id = current_user_id()`,
        [channelId],
      );

      const [message] = await this.fetchMessages(client, 'm.id = $1', [inserted.id]);
      await this.notifyTagged(client, ctx.userId, channelId, message, tagged, dto.mentionAll ?? false);
      return { ...message, notTagged };
    });
  }

  /**
   * Decide who is really tagged. People outside the channel are added when the
   * sender asked for it — never to a direct chat, and never a project-restricted
   * user (e.g. a client) into a channel of a project they cannot see.
   */
  private async resolveMentions(client: PoolClient, me: string, channelId: string, dto: PostMessageDto) {
    const wanted = [...new Set((dto.mentions ?? []).map((id) => id.toLowerCase()))].filter((id) => id !== me);
    if (wanted.length === 0) return { tagged: [] as string[], notTagged: [] as string[] };

    const inChannel = new Set(
      (
        await client.query(`select user_id from channel_members where channel_id = $1 and user_id = any($2::uuid[])`, [
          channelId, wanted,
        ])
      ).rows.map((r: { user_id: string }) => r.user_id),
    );
    const outside = wanted.filter((id) => !inChannel.has(id));
    if (outside.length && dto.addMentioned) {
      const eligible = (await this.people(client, outside)).map((p) => p.id);
      const added = (
        await client.query(
          `insert into channel_members (org_id, channel_id, user_id)
             select current_org_id(), c.id, m.user_id
               from chat_channels c
               join memberships m on m.org_id = c.org_id and m.user_id = any($2::uuid[]) and m.status = 'active'
              where c.id = $1 and c.type <> 'direct'
                and (c.project_id is null or not m.project_scoped or exists (
                      select 1 from project_members pm
                       where pm.project_id = c.project_id and pm.user_id = m.user_id and pm.status = 'active'))
           on conflict (channel_id, user_id) do nothing
           returning user_id`,
          [channelId, eligible],
        )
      ).rows as { user_id: string }[];
      added.forEach((r) => inChannel.add(r.user_id));
    }
    return {
      tagged: wanted.filter((id) => inChannel.has(id)),
      notTagged: wanted.filter((id) => !inChannel.has(id)),
    };
  }

  private async notifyTagged(
    client: PoolClient, me: string, channelId: string, message: Message, tagged: string[], all: boolean,
  ): Promise<void> {
    const recipients = new Set(tagged);
    if (all) {
      const rows = (await client.query(`select user_id from channel_members where channel_id = $1`, [channelId])).rows;
      rows.forEach((r: { user_id: string }) => recipients.add(r.user_id));
    }
    recipients.delete(me);
    if (recipients.size === 0) return;
    const channel = (await client.query(`select name from chat_channels where id = $1`, [channelId])).rows[0] as
      | { name: string | null }
      | undefined;
    for (const uid of recipients) {
      await this.notifications.emit(client, uid, 'chat.mention', {
        channelId,
        messageId: message.id,
        channelName: channel?.name ?? null,
        senderName: message.sender_name,
        preview: message.body.slice(0, 120),
      });
    }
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
