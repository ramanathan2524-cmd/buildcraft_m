/**
 * TEST DOUBLE for StoragePort. Lets a test simulate a client's direct upload
 * (put) and then observe it via stat — so the reserve→finalize flow can be
 * exercised without a live Supabase Storage backend. Never used in production.
 */
import type { ObjectStat, SignedUrl, StoragePort } from '../../src/modules/media/storage/storage.port';

interface StoredMeta {
  size: number;
  contentType?: string;
  checksumSha256?: string;
}

export class InMemoryStorage implements StoragePort {
  private objects = new Map<string, StoredMeta>();
  private key(bucket: string, path: string) {
    return `${bucket}/${path}`;
  }

  /** Simulate the client having uploaded bytes to the signed URL. */
  put(bucket: string, path: string, meta: StoredMeta): void {
    this.objects.set(this.key(bucket, path), meta);
  }

  async createSignedUploadUrl(bucket: string, path: string, _ttl: number): Promise<SignedUrl> {
    return { url: `memory://upload/${bucket}/${path}`, expiresAt: new Date(Date.now() + 7200_000).toISOString() };
  }

  async stat(bucket: string, path: string): Promise<ObjectStat> {
    const o = this.objects.get(this.key(bucket, path));
    return o
      ? { exists: true, size: o.size, contentType: o.contentType, checksumSha256: o.checksumSha256 }
      : { exists: false };
  }

  async remove(bucket: string, paths: string[]): Promise<void> {
    paths.forEach((p) => this.objects.delete(this.key(bucket, p)));
  }

  has(bucket: string, path: string): boolean {
    return this.objects.has(this.key(bucket, path));
  }

  async createSignedDownloadUrl(bucket: string, path: string, ttl: number): Promise<SignedUrl> {
    return {
      url: `memory://download/${bucket}/${path}?ttl=${ttl}`,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }
}
