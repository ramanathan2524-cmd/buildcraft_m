import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

/** Query filters for the audit trail. All optional; results are newest-first. */
export class ListAuditDto {
  @IsOptional()
  @IsString()
  @Length(1, 60)
  resourceType?: string;

  @IsOptional()
  @IsUuid()
  resourceId?: string;

  @IsOptional()
  @IsUuid()
  actorId?: string;

  // Prefix match, e.g. "invoice." matches invoice.reconcile.accepted, invoice.approved…
  @IsOptional()
  @IsString()
  @Length(1, 80)
  action?: string;

  @IsOptional()
  @IsDateString()
  since?: string;

  @IsOptional()
  @IsDateString()
  until?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}
