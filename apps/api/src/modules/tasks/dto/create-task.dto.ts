import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export class CreateTaskDto {
  @IsUuid()
  projectId!: string;

  @IsOptional()
  @IsUuid()
  activityId?: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsIn(TASK_PRIORITIES)
  priority?: (typeof TASK_PRIORITIES)[number];

  @IsOptional()
  @IsDateString()
  dueAt?: string;
}
