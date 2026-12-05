import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class CreateApiKeyDto {
  @IsString()
  @Length(2, 120)
  name!: string;

  /** Permission keys the key may exercise; must be a subset of the creator's. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Matches(/^[a-z_]+:[a-z_]+$/, { each: true, message: 'each scope must look like resource:action' })
  scopes!: string[];

  /** Optional ISO-8601 expiry; omit for a non-expiring key. */
  @IsOptional()
  @IsISO8601()
  expiresAt?: string;

  /** Optional per-minute request budget; omit for the application default. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  rateLimitPerMin?: number;

  /** Optional source IPv4 addresses / CIDR blocks the key may be used from; omit for any. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Length(7, 18, { each: true })
  allowedCidrs?: string[];
}
