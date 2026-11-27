import { Matches, type ValidationOptions } from 'class-validator';

/**
 * UUID-shape validator: 8-4-4-4-12 hex, matching what PostgreSQL's `uuid` type
 * accepts. We use this instead of class-validator's strict @IsUUID() (which also
 * enforces RFC-4122 version/variant nibbles) so that any valid Postgres UUID —
 * including real gen_random_uuid() v4 ids — is accepted. The DB still enforces
 * the real `uuid` type; RLS + permissions are the actual access controls.
 */
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const IsUuid = (options?: ValidationOptions): PropertyDecorator =>
  Matches(UUID_REGEX, { message: '$property must be a UUID', ...options });
