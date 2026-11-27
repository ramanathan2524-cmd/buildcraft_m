import { IsIn, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const SAFETY_TYPES = ['incident', 'near_miss', 'hazard'] as const;
export const SAFETY_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

export class ReportIncidentDto {
  @IsUuid()
  projectId!: string;

  @IsOptional()
  @IsIn(SAFETY_TYPES)
  type?: (typeof SAFETY_TYPES)[number];

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsIn(SAFETY_SEVERITIES)
  severity?: (typeof SAFETY_SEVERITIES)[number];

  @IsOptional()
  @IsUuid()
  mediaAssetId?: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;
}
