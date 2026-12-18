import { IsOptional, IsString, Length, Matches } from 'class-validator';

export class CreateOrganizationDto {
  @IsString()
  @Length(2, 120)
  name!: string;

  /** Optional URL-safe slug; derived from the name when omitted. */
  @IsOptional()
  @IsString()
  @Length(2, 60)
  @Matches(/^[a-z0-9][a-z0-9-]*$/, { message: 'slug must be lowercase letters, digits and hyphens' })
  slug?: string;

  /** Optional starting plan code; defaults to the free plan. */
  @IsOptional()
  @IsString()
  @Length(2, 40)
  plan?: string;
}
