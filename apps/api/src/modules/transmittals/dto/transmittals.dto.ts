import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const TRN_PURPOSES = ['for_construction', 'for_approval', 'for_review', 'for_information', 'for_record'] as const;
export const TRN_METHODS = ['email', 'portal', 'hand', 'courier', 'post'] as const;
export const TRN_ITEM_TYPES = ['drawing', 'submittal', 'ncr', 'other'] as const;

export class CreateTransmittalDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  subject!: string;

  @IsString()
  @Length(1, 200)
  toParty!: string;

  @IsOptional()
  @IsString()
  @Length(1, 120)
  attention?: string;

  @IsOptional()
  @IsIn(TRN_PURPOSES)
  purpose?: (typeof TRN_PURPOSES)[number];

  @IsOptional()
  @IsIn(TRN_METHODS)
  method?: (typeof TRN_METHODS)[number];

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;
}

export class UpdateTransmittalDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  subject?: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  toParty?: string;

  @IsOptional()
  @IsString()
  @Length(1, 120)
  attention?: string;

  @IsOptional()
  @IsIn(TRN_PURPOSES)
  purpose?: (typeof TRN_PURPOSES)[number];

  @IsOptional()
  @IsIn(TRN_METHODS)
  method?: (typeof TRN_METHODS)[number];

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;
}

export class AddTransmittalItemDto {
  @IsIn(TRN_ITEM_TYPES)
  itemType!: (typeof TRN_ITEM_TYPES)[number];

  @IsOptional()
  @IsUuid()
  itemId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 400)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  copies?: number;

  @IsOptional()
  @IsUuid()
  mediaAssetId?: string;
}
