import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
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

/** Partial update of the org's per-priority SLA windows (hours, 1 .. 8760). */
export class UpdateSlaSettingsDto {
  @IsOptional() @IsInt() @Min(1) @Max(8760) urgentResponseHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(8760) urgentResolutionHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(8760) highResponseHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(8760) highResolutionHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(8760) mediumResponseHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(8760) mediumResolutionHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(8760) lowResponseHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(8760) lowResolutionHours?: number;

  /** Hours after an actionable breach before it escalates; 0 disables escalation. */
  @IsOptional() @IsInt() @Min(0) @Max(8760) escalationHours?: number;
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
