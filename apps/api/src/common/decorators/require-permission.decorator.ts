import { SetMetadata } from '@nestjs/common';

export const REQUIRE_PERMISSION = 'buildcraft:permission';

/**
 * Declares the permission key (resource:action) a route requires. Enforced by
 * PermissionsGuard against the caller's effective permissions in the active org.
 */
export const RequirePermission = (permission: string) =>
  SetMetadata(REQUIRE_PERMISSION, permission);
