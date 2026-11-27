import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';
import { SAFETY_SEVERITIES } from './report-incident.dto';

export const SAFETY_STATUSES = ['reported', 'investigating', 'actioned', 'closed'] as const;

export class UpdateIncidentDto {
  @IsOptional()
  @IsIn(SAFETY_STATUSES)
  status?: (typeof SAFETY_STATUSES)[number];

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsIn(SAFETY_SEVERITIES)
  severity?: (typeof SAFETY_SEVERITIES)[number];

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  correctiveAction?: string;
}
