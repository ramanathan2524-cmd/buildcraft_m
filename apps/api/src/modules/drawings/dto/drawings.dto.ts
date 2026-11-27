import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const DISCIPLINES = ['architectural', 'structural', 'mep', 'civil', 'other'] as const;

export class CreateDrawingDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(1, 60)
  number!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsIn(DISCIPLINES)
  discipline?: (typeof DISCIPLINES)[number];
}

export class CreateRevisionDto {
  @IsString()
  @Length(1, 20)
  revision!: string;

  @IsOptional()
  @IsUuid()
  mediaAssetId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  notes?: string;
}
