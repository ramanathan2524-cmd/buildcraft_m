import { IsIn, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const ISSUE_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

export class CreateIssueDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsIn(ISSUE_SEVERITIES)
  severity?: (typeof ISSUE_SEVERITIES)[number];

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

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
