import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { ReserveMediaDto } from './dto/reserve-media.dto';
import { FinalizeMediaDto } from './dto/finalize-media.dto';
import { STORAGE_PORT, StoragePort } from './storage/storage.port';

const BUCKET = 'media';
const UPLOAD_TTL = 2 * 3600; // seconds
const DOWNLOAD_TTL = 120; // short-lived signed download

const ALLOWED: Record<string, Record<string, string>> = {
  image: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' },
  video: { 'video/mp4': 'mp4', 'video/quicktime': 'mov' },
  document: { 'application/pdf': 'pdf' },
};
const MAX_BYTES: Record<string, number> = {
  image: 15 * 1024 * 1024,
  video: 50 * 1024 * 1024,
  document: 25 * 1024 * 1024,
};

export interface MediaAsset {
  id: string;
  project_id: string;
  kind: string;
  content_type: string;
  filename: string | null;
  size_bytes: number | null;
  status: string;
  scan_status: string;
  reject_reason: string | null;
  created_at: string;
}

const COLS = `id, project_id, kind, content_type, filename, size_bytes, status,
  scan_status, reject_reason, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class MediaService {
  constructor(
    private readonly db: DbService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async isProjectMember(client: PoolClient, projectId: string, userId: string): Promise<boolean> {
    return (
      (
        await client.query(
          `select 1 from project_members
             where project_id = $1 and user_id = $2 and status = 'active' limit 1`,
          [projectId, userId],
        )
      ).rows.length > 0
    );
  }

  /** Stage 1: reserve a private object and return a signed upload URL. */
  async reserve(ctx: Ctx, dto: ReserveMediaDto) {
    const orgId = this.requireOrg(ctx);
    const ext = ALLOWED[dto.kind]?.[dto.contentType.toLowerCase()];
    if (!ext) throw new BadRequestException(`content type ${dto.contentType} not allowed for ${dto.kind}`);
    if (dto.byteSize > MAX_BYTES[dto.kind]) {
      throw new BadRequestException(`file exceeds the ${dto.kind} size limit`);
    }

    const storagePath = `${orgId}/${dto.projectId}/${randomUUID()}.${ext}`;

    const asset = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
        throw new ForbiddenException('Not a member of this project');
      }
      // Enforce the plan's storage entitlement before reserving the object.
      await this.subscriptions.assertCanStore(client, orgId, dto.byteSize);
      return (
        await client.query(
          `insert into media_assets
             (org_id, project_id, uploaded_by, kind, bucket, storage_path, filename,
              content_type, reserved_size_bytes, checksum_sha256, captured_at, geo)
           values (current_org_id(), $1, current_user_id(), $2, $3, $4, $5, $6, $7, $8, $9,
             case when $10::float8 is null or $11::float8 is null then null
                  else ST_SetSRID(ST_MakePoint($10::float8,$11::float8),4326)::geography end)
           returning ${COLS}`,
          [
            dto.projectId, dto.kind, BUCKET, storagePath, dto.filename ?? null,
            dto.contentType.toLowerCase(), dto.byteSize, dto.checksum ?? null,
            dto.capturedAt ?? null, dto.lng ?? null, dto.lat ?? null,
          ],
        )
      ).rows[0] as MediaAsset;
    });

    try {
      const signed = await this.storage.createSignedUploadUrl(BUCKET, storagePath, UPLOAD_TTL);
      return { asset, upload: { url: signed.url, expiresAt: signed.expiresAt, bucket: BUCKET, path: storagePath } };
    } catch {
      // No signed URL was issued to the caller. Release only this unused
      // reservation so unavailable storage cannot exhaust a firm's quota.
      await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
        client.query(
          `delete from media_assets
             where id = $1 and uploaded_by = current_user_id() and status = 'reserved'`,
          [asset.id],
        ),
      );
      throw new ServiceUnavailableException('Project storage is currently unavailable');
    }
  }

  /** Stage 2: verify the uploaded object; gate until it is clean. */
  async finalize(ctx: Ctx, id: string, dto: FinalizeMediaDto): Promise<MediaAsset> {
    const orgId = this.requireOrg(ctx);

    // Read the asset + storage path within the tenant.
    const row = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const r = (
        await client.query(
          `select id, kind, bucket, storage_path, content_type,
                  reserved_size_bytes::int as reserved_size_bytes,
                  checksum_sha256, status from media_assets where id = $1`,
          [id],
        )
      ).rows[0] as
        | {
            id: string; kind: string; bucket: string; storage_path: string;
            content_type: string; reserved_size_bytes: number | null;
            checksum_sha256: string | null; status: string;
          }
        | undefined;
      if (!r) throw new NotFoundException('Media asset not found');
      return r;
    });

    if (row.status === 'verified' || row.status === 'uploaded') {
      // Idempotent: already finalized.
      return this.getOwned(ctx, id);
    }
    if (row.status !== 'reserved') {
      throw new ConflictException(`Asset is ${row.status}; cannot finalize`);
    }

    const stat = await this.storage.stat(row.bucket, row.storage_path);

    let reject: string | null = null;
    if (!stat.exists) {
      // Object never arrived — leave reserved, tell the client to (re)upload.
      throw new BadRequestException('Uploaded object not found in storage');
    }
    const observedSize = stat.size ?? row.reserved_size_bytes ?? null;
    if (stat.size != null && row.reserved_size_bytes != null && stat.size !== row.reserved_size_bytes) {
      reject = 'size_mismatch';
    } else if (observedSize != null && observedSize > MAX_BYTES[row.kind]) {
      reject = 'too_large';
    } else if (stat.contentType && stat.contentType.toLowerCase() !== row.content_type) {
      reject = 'content_type_mismatch';
    } else {
      const provided = dto.checksum?.toLowerCase() ?? row.checksum_sha256?.toLowerCase();
      const observed = stat.checksumSha256?.toLowerCase();
      if (provided && observed && provided !== observed) reject = 'checksum_mismatch';
    }

    // Scan gating (spec §: gate rather than claim a clean scan when unavailable).
    const scanMode = process.env.MEDIA_SCAN_MODE ?? 'none';
    let status: string;
    let scanStatus: string;
    if (reject) {
      status = 'rejected';
      scanStatus = 'skipped';
    } else if (scanMode === 'trusted_dev') {
      // DEV/TEST ONLY — treats uploads as clean. Never enable in production.
      status = 'verified';
      scanStatus = 'clean';
    } else {
      // No scanner configured: keep the asset gated (not available to others).
      status = 'uploaded';
      scanStatus = 'skipped';
    }

    const updated = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const u = (
        await client.query(
          `update media_assets set status = $2, scan_status = $3, reject_reason = $4,
             size_bytes = $5, checksum_sha256 = coalesce($6, checksum_sha256),
             received_at = now(), version = version + 1
           where id = $1 and status = 'reserved' returning ${COLS}`,
          [id, status, scanStatus, reject, observedSize, (dto.checksum ?? stat.checksumSha256 ?? null)?.toLowerCase() ?? null],
        )
      ).rows[0] as MediaAsset | undefined;
      if (!u) throw new ConflictException('Asset changed concurrently');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'media.finalize', 'media', $1, $2)`,
        [id, JSON.stringify({ status, scanStatus, reject })],
      );
      return u;
    });
    if (reject) throw new BadRequestException(`Upload rejected: ${reject}`);
    return updated;
  }

  /** Verified media for a project (available to viewers). */
  async listForProject(ctx: Ctx, projectId: string): Promise<MediaAsset[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${COLS} from media_assets
             where project_id = $1 and status = 'verified' order by created_at desc limit 200`,
          [projectId],
        )
        .then((r) => r.rows as MediaAsset[]),
    );
  }

  /** The caller's own uploads, including still-gated ones. */
  async listMine(ctx: Ctx): Promise<MediaAsset[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select ${COLS} from media_assets
             where uploaded_by = current_user_id() order by created_at desc limit 200`,
        )
        .then((r) => r.rows as MediaAsset[]),
    );
  }

  private async getOwned(ctx: Ctx, id: string): Promise<MediaAsset> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from media_assets where id = $1`, [id]).then((x) => x.rows[0] as MediaAsset | undefined),
    );
    if (!r) throw new NotFoundException('Media asset not found');
    return r;
  }

  /** Short-lived signed download — only for verified assets. */
  async downloadUrl(ctx: Ctx, id: string) {
    const orgId = this.requireOrg(ctx);
    const row = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select bucket, storage_path, status, content_type, filename from media_assets where id = $1`, [id])
        .then((r) => r.rows[0] as { bucket: string; storage_path: string; status: string; content_type: string; filename: string | null } | undefined),
    );
    if (!row) throw new NotFoundException('Media asset not found');
    if (row.status !== 'verified') {
      throw new ConflictException('Asset is not available (pending verification/scan)');
    }
    const signed = await this.storage.createSignedDownloadUrl(row.bucket, row.storage_path, DOWNLOAD_TTL);
    return { url: signed.url, expiresAt: signed.expiresAt, contentType: row.content_type, filename: row.filename };
  }
}
