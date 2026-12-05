import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Partial update of the org's branding. Every field is optional; an empty
 * string clears that field (stored NULL). The colour is semantically validated
 * (and normalised) in the service via the pure util, and the email / url are
 * sanity-checked there too, so a bad value yields a clean 400.
 */
export class UpdateBrandingDto {
  @IsOptional() @IsString() @MaxLength(120) displayName?: string;
  @IsOptional() @IsString() @MaxLength(20) brandColor?: string;
  @IsOptional() @IsString() @MaxLength(200) supportEmail?: string;
  @IsOptional() @IsString() @MaxLength(500) supportUrl?: string;
}
