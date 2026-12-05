import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { RETENTION_DAYS_MAX, RETENTION_DAYS_MIN } from '../retention.util';

export class UpdateRetentionSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(RETENTION_DAYS_MIN)
  @Max(RETENTION_DAYS_MAX)
  apiKeyUsageDays?: number;

  @IsOptional()
  @IsInt()
  @Min(RETENTION_DAYS_MIN)
  @Max(RETENTION_DAYS_MAX)
  webhookDeliveryDays?: number;

  @IsOptional()
  @IsInt()
  @Min(RETENTION_DAYS_MIN)
  @Max(RETENTION_DAYS_MAX)
  jobRunDays?: number;
}
