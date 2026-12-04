import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const ASSET_CATEGORIES = [
  'mechanical', 'electrical', 'plumbing', 'hvac', 'elevator', 'fire_safety', 'structural', 'finishes', 'other',
] as const;
export const DEFECT_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

export class CreateAssetDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  name!: string;

  @IsOptional()
  @IsIn(ASSET_CATEGORIES)
  category?: (typeof ASSET_CATEGORIES)[number];

  @IsOptional()
  @IsString()
  @Length(0, 200)
  location?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  manufacturer?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  model?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  serialNo?: string;

  @IsOptional()
  @IsDateString()
  commissionedAt?: string;

  @IsOptional()
  @IsDateString()
  warrantyStart?: string;

  @IsOptional()
  @IsDateString()
  warrantyEnd?: string;

  @IsOptional()
  @IsDateString()
  defectLiabilityUntil?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;
}

export class UpdateAssetDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  name?: string;

  @IsOptional()
  @IsIn(ASSET_CATEGORIES)
  category?: (typeof ASSET_CATEGORIES)[number];

  @IsOptional()
  @IsString()
  @Length(0, 200)
  location?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  manufacturer?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  model?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  serialNo?: string;

  @IsOptional()
  @IsDateString()
  commissionedAt?: string;

  @IsOptional()
  @IsDateString()
  warrantyStart?: string;

  @IsOptional()
  @IsDateString()
  warrantyEnd?: string;

  @IsOptional()
  @IsDateString()
  defectLiabilityUntil?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;
}

export class RaiseDefectDto {
  @IsString()
  @Length(2, 300)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsIn(DEFECT_SEVERITIES)
  severity?: (typeof DEFECT_SEVERITIES)[number];
}

export class ResolveDefectDto {
  @IsString()
  @Length(2, 2000)
  resolution!: string;
}
