import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateSubmittalDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(1, 60)
  specSection?: string;

  @IsOptional()
  @IsIn(['shop_drawing', 'product_data', 'samples', 'mockup', 'other'])
  submittalType?: 'shop_drawing' | 'product_data' | 'samples' | 'mockup' | 'other';

  @IsOptional()
  @IsUuid()
  ballInCourt?: string;

  @IsOptional()
  @IsDateString()
  requiredBy?: string;
}

export class UpdateSubmittalDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(1, 60)
  specSection?: string;

  @IsOptional()
  @IsUuid()
  ballInCourt?: string;

  @IsOptional()
  @IsDateString()
  requiredBy?: string;
}

export class AddRevisionDto {
  @IsOptional()
  @IsUuid()
  mediaAssetId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 4000)
  notes?: string;
}

export class ReviewRevisionDto {
  @IsIn(['approved', 'approved_as_noted', 'revise_and_resubmit', 'rejected'])
  disposition!: 'approved' | 'approved_as_noted' | 'revise_and_resubmit' | 'rejected';

  @IsOptional()
  @IsString()
  @Length(0, 4000)
  reviewNotes?: string;
}
