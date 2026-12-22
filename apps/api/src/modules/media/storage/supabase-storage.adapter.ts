import { Injectable, Logger } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ObjectStat, SignedUrl, StoragePort } from './storage.port';

/**
 * Production storage adapter backed by Supabase Storage (private buckets).
 * Uses the server-only service key — never exposed to clients. Signed URLs are
 * short-lived bearer credentials; callers pass small TTLs.
 */
@Injectable()
export class SupabaseStorageAdapter implements StoragePort {
  private readonly logger = new Logger('SupabaseStorage');
  private client: SupabaseClient | null = null;

  private getClient(): SupabaseClient {
    if (this.client) return this.client;
    const url = process.env.SUPABASE_URL;
    // Setup guides use Supabase's own name for this key; accept both.
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required for storage operations');
    }
    this.client = createClient(url, key, { auth: { persistSession: false } });
    return this.client;
  }

  async createSignedUploadUrl(bucket: string, path: string, _ttlSeconds: number): Promise<SignedUrl> {
    const { data, error } = await this.getClient().storage.from(bucket).createSignedUploadUrl(path);
    if (error || !data) throw new Error(`createSignedUploadUrl failed: ${error?.message}`);
    // Supabase upload tokens are valid ~2h; we still finalize via explicit checks.
    return { url: data.signedUrl, expiresAt: new Date(Date.now() + 2 * 3600_000).toISOString() };
  }

  async stat(bucket: string, path: string): Promise<ObjectStat> {
    const slash = path.lastIndexOf('/');
    const dir = slash >= 0 ? path.slice(0, slash) : '';
    const name = slash >= 0 ? path.slice(slash + 1) : path;
    const { data, error } = await this.getClient().storage.from(bucket).list(dir, { search: name });
    if (error) throw new Error(`stat failed: ${error.message}`);
    const obj = data?.find((o) => o.name === name);
    if (!obj) return { exists: false };
    const meta = obj.metadata as { size?: number; mimetype?: string } | undefined;
    return { exists: true, size: meta?.size, contentType: meta?.mimetype };
  }

  async remove(bucket: string, paths: string[]): Promise<void> {
    const { error } = await this.getClient().storage.from(bucket).remove(paths);
    if (error) throw new Error(`remove failed: ${error.message}`);
  }

  async createSignedDownloadUrl(
    bucket: string, path: string, ttlSeconds: number, downloadAs?: string,
  ): Promise<SignedUrl> {
    const { data, error } = await this.getClient().storage.from(bucket)
      .createSignedUrl(path, ttlSeconds, downloadAs ? { download: downloadAs } : undefined);
    if (error || !data) throw new Error(`createSignedDownloadUrl failed: ${error?.message}`);
    return { url: data.signedUrl, expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString() };
  }
}
