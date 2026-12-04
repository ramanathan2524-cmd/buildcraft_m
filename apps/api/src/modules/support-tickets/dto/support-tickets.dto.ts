import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const TICKET_CATEGORIES = ['incident', 'bug', 'request', 'question', 'other'] as const;
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const TICKET_STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'] as const;

export class CreateTicketDto {
  @IsString()
  @Length(2, 200)
  subject!: string;

  @IsString()
  @Length(2, 8000)
  body!: string;

  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: (typeof TICKET_CATEGORIES)[number];

  @IsOptional()
  @IsIn(TICKET_PRIORITIES)
  priority?: (typeof TICKET_PRIORITIES)[number];

  @IsOptional()
  @IsUuid()
  projectId?: string;
}

export class UpdateTicketDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  subject?: string;

  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: (typeof TICKET_CATEGORIES)[number];

  @IsOptional()
  @IsIn(TICKET_PRIORITIES)
  priority?: (typeof TICKET_PRIORITIES)[number];

  @IsOptional()
  @IsIn(TICKET_STATUSES)
  status?: (typeof TICKET_STATUSES)[number];

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 4000)
  resolution?: string;
}

export class AddCommentDto {
  @IsString()
  @Length(1, 8000)
  body!: string;

  /** An agent-only note, hidden from the requester. Requires ticket:manage. */
  @IsOptional()
  @IsBoolean()
  internal?: boolean;
}
