import { IsEmail, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const HANDOVER_ITEM_TYPES = ['asset', 'drawing', 'submittal', 'document', 'note'] as const;

export class CreatePackageDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;
}

export class UpdatePackageDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;
}

export class AddItemDto {
  @IsIn(HANDOVER_ITEM_TYPES)
  itemType!: (typeof HANDOVER_ITEM_TYPES)[number];

  @IsOptional()
  @IsUuid()
  refId?: string;

  @IsString()
  @Length(1, 300)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;
}

export class RejectPackageDto {
  @IsString()
  @Length(2, 2000)
  reason!: string;
}

/** External sign-off (accept or reject) via a share link — no logged-in user. */
export class PublicSignoffDto {
  @IsString()
  @Length(2, 200)
  name!: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @Length(2, 2000)
  reason?: string;
}
