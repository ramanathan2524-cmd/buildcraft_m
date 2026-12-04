import { IsIn, IsISO8601, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const ACTION_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;

export class CreateMeetingDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsISO8601()
  meetingDate!: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  location?: string;

  @IsOptional()
  @IsString()
  @Length(0, 8000)
  agenda?: string;

  @IsOptional()
  @IsString()
  @Length(0, 4000)
  attendees?: string;
}

export class UpdateMeetingDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsISO8601()
  meetingDate?: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  location?: string;

  @IsOptional()
  @IsString()
  @Length(0, 8000)
  agenda?: string;

  @IsOptional()
  @IsString()
  @Length(0, 4000)
  attendees?: string;
}

export class AddActionItemDto {
  @IsString()
  @Length(2, 1000)
  description!: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  assignee?: string;

  @IsOptional()
  @IsISO8601()
  dueDate?: string;
}

export class UpdateActionItemDto {
  @IsOptional()
  @IsString()
  @Length(2, 1000)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  assignee?: string;

  @IsOptional()
  @IsISO8601()
  dueDate?: string;
}

export class SetActionStatusDto {
  @IsIn(ACTION_STATUSES)
  status!: (typeof ACTION_STATUSES)[number];
}
