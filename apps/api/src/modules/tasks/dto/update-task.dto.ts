import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';
import { TASK_PRIORITIES } from './create-task.dto';

export const TASK_STATUSES = [
  'open',
  'in_progress',
  'blocked',
  'done',
  'verified',
  'cancelled',
] as const;

export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsIn(TASK_PRIORITIES)
  priority?: (typeof TASK_PRIORITIES)[number];

  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: (typeof TASK_STATUSES)[number];

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsDateString()
  dueAt?: string;
}
