import { ForbiddenException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Authorize a cross-tenant platform operation by a shared key in the
 * `x-platform-key` header, compared in constant time. Fails CLOSED: if
 * PLATFORM_ADMIN_KEY is unset the check always rejects, so platform endpoints
 * are unusable until an operator configures the secret. Platform routes carry no
 * org/user session, so this key is their only credential.
 */
export function assertPlatformKey(provided: string | undefined): void {
  const expected = process.env.PLATFORM_ADMIN_KEY;
  if (!expected || !provided) throw new ForbiddenException('Platform key required');
  // Hash both sides to a fixed width so the compare is constant-time and
  // length-independent.
  const a = createHash('sha256').update(expected).digest();
  const b = createHash('sha256').update(provided).digest();
  if (!timingSafeEqual(a, b)) throw new ForbiddenException('Invalid platform key');
}
