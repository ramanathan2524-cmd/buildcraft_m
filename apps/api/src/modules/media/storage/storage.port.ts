/** Injection token for the storage port. */
export const STORAGE_PORT = Symbol('STORAGE_PORT');

export interface SignedUrl {
  url: string;
  expiresAt: string; // ISO
}

export interface ObjectStat {
  exists: boolean;
  size?: number;
  contentType?: string;
  checksumSha256?: string;
}

/**
 * Abstraction over private object storage. Production uses Supabase Storage; tests
 * use an in-memory double. Large binaries are uploaded/downloaded DIRECTLY between
 * the client and storage via these signed URLs — never proxied through the API.
 */
export interface StoragePort {
  createSignedUploadUrl(bucket: string, path: string, ttlSeconds: number): Promise<SignedUrl>;
  stat(bucket: string, path: string): Promise<ObjectStat>;
  /** `downloadAs` forces a download with that file name instead of inline display. */
  createSignedDownloadUrl(bucket: string, path: string, ttlSeconds: number, downloadAs?: string): Promise<SignedUrl>;
  remove(bucket: string, paths: string[]): Promise<void>;
}
