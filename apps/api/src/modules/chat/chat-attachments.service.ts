import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DbService } from '../../db/db.service';
import { STORAGE_PORT, type StoragePort } from '../media/storage/storage.port';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { baseType, CHAT_MAX_BYTES, classifyChatFile } from './chat-files.util';
import type { ReserveAttachmentDto } from './dto/chat.dto';

const BUCKET = 'media';
const UPLOAD_TTL = 2 * 3600;
const VIEW_TTL = 600; // long enough to play a voice note, short enough to stay private

interface Ctx {
  orgId: string | null;
  userId: string;
}
interface Row {
  id: string;
  bucket: string;
  storage_path: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  kind: string;
  status: string;
}

/**
 * Files and voice notes sent in chat. Bytes go straight between the client and
 * private storage; RLS limits every row to members of the channel.
 */
@Injectable()
export class ChatAttachmentsService {
  private readonly logger = new Logger('ChatAttachments');

  constructor(
    private readonly db: DbService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  private tenant(ctx: Ctx): { orgId: string; userId: string } {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return { orgId: ctx.orgId, userId: ctx.userId };
  }

  private async load(ctx: Ctx, id: string): Promise<Row> {
    const row = await this.db.withTenant(this.tenant(ctx), (client) =>
      client
        .query(
          `select id, bucket, storage_path, filename, content_type, size_bytes::int as size_bytes, kind, status
             from chat_attachments where id = $1`,
          [id],
        )
        .then((r) => r.rows[0] as Row | undefined),
    );
    if (!row) throw new NotFoundException('Attachment not found');
    return row;
  }

  async reserve(ctx: Ctx, channelId: string, dto: ReserveAttachmentDto) {
    const tenant = this.tenant(ctx);
    const file = classifyChatFile(dto.contentType);
    if (!file) throw new BadRequestException('This file type cannot be sent in chat');
    if (dto.byteSize > CHAT_MAX_BYTES[file.kind]) {
      throw new BadRequestException(`The largest ${file.kind} allowed is ${CHAT_MAX_BYTES[file.kind] / 1024 / 1024} MB`);
    }
    const path = `${tenant.orgId}/chat/${channelId}/${randomUUID()}.${file.ext}`;

    const { id, stale } = await this.db.withTenant(tenant, async (client) => {
      const member = (await client.query('select app_is_channel_member($1) as m', [channelId])).rows[0] as { m: boolean };
      if (!member.m) throw new ForbiddenException('Not a member of this channel');
      // Files picked but never sent would otherwise use up the plan's storage.
      const old = (
        await client.query(
          `delete from chat_attachments
            where uploaded_by = current_user_id() and message_id is null and created_at < now() - interval '1 day'
           returning storage_path`,
        )
      ).rows as { storage_path: string }[];
      await this.subscriptions.assertCanStore(client, tenant.orgId, dto.byteSize);
      const row = (
        await client.query(
          `insert into chat_attachments
             (org_id, channel_id, uploaded_by, kind, bucket, storage_path, filename, content_type, size_bytes, duration_ms)
           values (current_org_id(), $1, current_user_id(), $2, $3, $4, $5, $6, $7, $8) returning id`,
          [channelId, file.kind, BUCKET, path, dto.filename, file.type, dto.byteSize, dto.durationMs ?? null],
        )
      ).rows[0] as { id: string };
      return { id: row.id, stale: old.map((o) => o.storage_path) };
    });
    if (stale.length) await this.removeObjects(stale);

    try {
      const signed = await this.storage.createSignedUploadUrl(BUCKET, path, UPLOAD_TTL);
      return { id, kind: file.kind, contentType: file.type, upload: { ...signed, bucket: BUCKET, path } };
    } catch (err) {
      this.logger.error(err instanceof Error ? err.message : String(err));
      await this.deleteRow(ctx, id);
      throw new ServiceUnavailableException('File storage is currently unavailable');
    }
  }

  /** Confirm the bytes arrived and match what was declared. */
  async finalize(ctx: Ctx, id: string): Promise<{ id: string; status: string }> {
    const row = await this.load(ctx, id);
    if (row.status === 'ready') return { id, status: 'ready' };
    const stat = await this.storage.stat(row.bucket, row.storage_path);
    if (!stat.exists) throw new BadRequestException('The file did not finish uploading. Try again.');
    const wrongSize = stat.size != null && Number(stat.size) !== row.size_bytes;
    const wrongType = stat.contentType != null && baseType(stat.contentType) !== row.content_type;
    if (wrongSize || wrongType) {
      await this.discard(ctx, id);
      throw new BadRequestException('The uploaded file does not match what was selected');
    }
    const updated = await this.db.withTenant(this.tenant(ctx), (client) =>
      client.query(`update chat_attachments set status = 'ready' where id = $1 and status = 'reserved'`, [id]),
    );
    if (!updated.rowCount) throw new ConflictException('Attachment changed. Try again.');
    return { id, status: 'ready' };
  }

  async url(ctx: Ctx, id: string) {
    const row = await this.load(ctx, id);
    if (row.status !== 'ready') throw new ConflictException('This file is still uploading');
    // Documents are always downloaded, never rendered inline.
    const signed = await this.storage.createSignedDownloadUrl(
      row.bucket, row.storage_path, VIEW_TTL, row.kind === 'document' ? row.filename : undefined,
    );
    return { ...signed, contentType: row.content_type, filename: row.filename };
  }

  /** Remove an attachment that has not been sent. */
  async discard(ctx: Ctx, id: string): Promise<void> {
    const row = await this.load(ctx, id);
    if (!(await this.deleteRow(ctx, id))) throw new ConflictException('This file has already been sent');
    await this.removeObjects([row.storage_path]);
  }

  private async deleteRow(ctx: Ctx, id: string): Promise<boolean> {
    const r = await this.db.withTenant(this.tenant(ctx), (client) =>
      client.query(
        `delete from chat_attachments where id = $1 and uploaded_by = current_user_id() and message_id is null`,
        [id],
      ),
    );
    return (r.rowCount ?? 0) > 0;
  }

  private async removeObjects(paths: string[]): Promise<void> {
    await this.storage.remove(BUCKET, paths).catch((err: unknown) => {
      this.logger.warn(`could not remove ${paths.length} unused file(s): ${err instanceof Error ? err.message : err}`);
    });
  }
}
