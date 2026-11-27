import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateTemplateDto {
  @IsString()
  @Length(2, 200)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  description?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @Length(1, 300, { each: true })
  items!: string[];
}

export class CreateInspectionDto {
  @IsUuid()
  projectId!: string;

  @IsUuid()
  templateId!: string;

  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;
}

export const ITEM_RESPONSES = ['pass', 'fail', 'na'] as const;

export class RespondItemDto {
  @IsIn(ITEM_RESPONSES)
  response!: (typeof ITEM_RESPONSES)[number];

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  comment?: string;

  @IsOptional()
  @IsUuid()
  mediaAssetId?: string;
}

export class ApproveInspectionDto {
  @IsIn(['passed', 'failed'])
  result!: 'passed' | 'failed';

  @IsString()
  @Length(2, 120)
  signature!: string; // printed name of the signer
}
