import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class ProposalItemInput {
  @IsString()
  @Length(1, 300)
  description!: string;

  @IsOptional() @IsString() @Length(1, 24) unit?: string;

  @IsNumber() @Min(0) quantity!: number;
  @IsNumber() @Min(0) rate!: number;

  @IsOptional() @IsNumber() sortOrder?: number;
}

export class CreateProposalDto {
  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional() @IsUuid() leadId?: string;
  @IsOptional() @IsString() @Length(0, 200) clientName?: string;
  @IsOptional() @IsString() @Length(3, 3) currency?: string;

  @IsOptional() @IsNumber() @Min(0) taxPercent?: number;
  @IsOptional() @IsDateString() validUntil?: string;
  @IsOptional() @IsString() @Length(0, 4000) notes?: string;
  @IsOptional() @IsString() @Length(0, 8000) terms?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ProposalItemInput)
  items?: ProposalItemInput[];
}

export class UpdateProposalDto {
  @IsOptional() @IsString() @Length(2, 200) title?: string;
  @IsOptional() @IsString() @Length(0, 200) clientName?: string;
  @IsOptional() @IsString() @Length(3, 3) currency?: string;
  @IsOptional() @IsNumber() @Min(0) taxPercent?: number;
  @IsOptional() @IsDateString() validUntil?: string;
  @IsOptional() @IsString() @Length(0, 4000) notes?: string;
  @IsOptional() @IsString() @Length(0, 8000) terms?: string;
}

export class ReplaceItemsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ProposalItemInput)
  items!: ProposalItemInput[];
}

export const PROPOSAL_DECISIONS = ['accept', 'reject', 'withdraw'] as const;

export class DecideProposalDto {
  @IsIn(PROPOSAL_DECISIONS)
  decision!: (typeof PROPOSAL_DECISIONS)[number];

  @IsOptional() @IsString() @Length(0, 2000) note?: string;
}

export class ConvertProposalDto {
  @IsUuid()
  projectId!: string;

  /** Optional estimate title; defaults to the proposal's title. */
  @IsOptional() @IsString() @Length(1, 200) title?: string;
}

/** A client's online decision through the public share link (accept/reject only). */
export class PublicDecideProposalDto {
  @IsIn(['accept', 'reject'])
  decision!: 'accept' | 'reject';

  @IsString()
  @Length(1, 200)
  name!: string;

  @IsOptional() @IsString() @Length(0, 2000) note?: string;
}
