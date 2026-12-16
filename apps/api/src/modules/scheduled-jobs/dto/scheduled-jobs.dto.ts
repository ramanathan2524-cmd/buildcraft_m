import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export const JOB_KINDS = [
  'ppm_run',
  'portfolio_alerts',
  'webhook_dispatch',
  'retention_sweep',
  'report_snapshot',
  'subscription_billing',
] as const;
export type JobKind = (typeof JOB_KINDS)[number];

/** Create or update (upsert) a job's schedule for a kind. */
export class UpsertJobDto {
  @IsIn(JOB_KINDS)
  kind!: JobKind;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8760)
  frequencyHours?: number;
}
