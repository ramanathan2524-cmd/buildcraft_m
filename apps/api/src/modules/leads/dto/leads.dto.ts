import { Type } from 'class-transformer';
import { IsDateString, IsEmail, IsIn, IsNumber, IsOptional, IsString, Length, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const LEAD_SOURCES = ['referral', 'website', 'tender', 'cold', 'other'] as const;
export const LEAD_STAGES = ['new', 'qualified', 'proposal', 'won', 'lost'] as const;

export class CreateLeadDto {
  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional() @IsString() @Length(0, 200) company?: string;
  @IsOptional() @IsString() @Length(0, 200) contactName?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsString() @Length(0, 60) contactPhone?: string;

  @IsOptional() @IsIn(LEAD_SOURCES) source?: (typeof LEAD_SOURCES)[number];

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estimatedValue?: number;

  @IsOptional() @IsString() @Length(3, 3) currency?: string;
  @IsOptional() @IsUuid() ownerId?: string;
  @IsOptional() @IsDateString() expectedCloseDate?: string;
  @IsOptional() @IsString() @Length(0, 4000) notes?: string;
}

export class UpdateLeadDto {
  @IsOptional() @IsString() @Length(2, 200) title?: string;
  @IsOptional() @IsString() @Length(0, 200) company?: string;
  @IsOptional() @IsString() @Length(0, 200) contactName?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsString() @Length(0, 60) contactPhone?: string;
  @IsOptional() @IsIn(LEAD_SOURCES) source?: (typeof LEAD_SOURCES)[number];

  /** Stage move — never to `won` (convert instead). */
  @IsOptional() @IsIn(LEAD_STAGES) stage?: (typeof LEAD_STAGES)[number];

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estimatedValue?: number;

  @IsOptional() @IsString() @Length(3, 3) currency?: string;
  @IsOptional() @IsUuid() ownerId?: string;
  @IsOptional() @IsDateString() expectedCloseDate?: string;
  @IsOptional() @IsString() @Length(0, 4000) notes?: string;
  @IsOptional() @IsString() @Length(0, 2000) lostReason?: string;
}

export const LEAD_ACTIVITY_KINDS = ['note', 'call', 'meeting', 'email', 'task'] as const;

export class AddActivityDto {
  @IsOptional() @IsIn(LEAD_ACTIVITY_KINDS) kind?: (typeof LEAD_ACTIVITY_KINDS)[number];

  @IsString()
  @Length(1, 4000)
  body!: string;

  @IsOptional() @IsDateString() occurredAt?: string;
}

export class ConvertLeadDto {
  /** Project name; defaults to the lead title. */
  @IsOptional() @IsString() @Length(2, 200) name?: string;
  @IsOptional() @IsString() @Length(2, 60) type?: string;
}

export class SetFollowUpDto {
  /** The next follow-up instant (ISO). Omit to clear the reminder. */
  @IsOptional() @IsDateString() nextFollowUpAt?: string;
}
