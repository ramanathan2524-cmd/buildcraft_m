import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';
import { ISSUE_SEVERITIES } from './create-issue.dto';

export const ISSUE_STATUSES = ['open', 'in_progress', 'resolved', 'verified', 'closed'] as const;

export class UpdateIssueDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsIn(ISSUE_SEVERITIES)
  severity?: (typeof ISSUE_SEVERITIES)[number];

  @IsOptional()
  @IsIn(ISSUE_STATUSES)
  status?: (typeof ISSUE_STATUSES)[number];

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  correctiveAction?: string;
}
