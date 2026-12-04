import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const NCR_SEVERITIES = ['minor', 'major', 'critical'] as const;
export const NCR_SOURCES = ['inspection', 'survey', 'audit', 'observation', 'other'] as const;
export const NCR_DISPOSITIONS = ['rework', 'repair', 'use_as_is', 'scrap', 'reject'] as const;
export const NCR_STATUSES = ['open', 'in_progress', 'resolved', 'verified', 'closed'] as const;

export class CreateNcrDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsString()
  @Length(2, 4000)
  description!: string;

  @IsOptional()
  @IsIn(NCR_SEVERITIES)
  severity?: (typeof NCR_SEVERITIES)[number];

  @IsOptional()
  @IsIn(NCR_SOURCES)
  source?: (typeof NCR_SOURCES)[number];

  @IsOptional()
  @IsUuid()
  inspectionId?: string;

  @IsOptional()
  @IsUuid()
  mediaAssetId?: string;

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;
}

export class UpdateNcrDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(2, 4000)
  description?: string;

  @IsOptional()
  @IsIn(NCR_SEVERITIES)
  severity?: (typeof NCR_SEVERITIES)[number];

  @IsOptional()
  @IsIn(NCR_STATUSES)
  status?: (typeof NCR_STATUSES)[number];

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsIn(NCR_DISPOSITIONS)
  disposition?: (typeof NCR_DISPOSITIONS)[number];

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  rootCause?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  correctiveAction?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  preventiveAction?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;
}
