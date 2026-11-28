import { ArrayMaxSize, IsArray, IsNumber, IsOptional, IsString, Length, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { IsUuid } from '../../../common/validation/is-uuid';

export class EstimateItemInput {
  @IsString()
  @Length(1, 300)
  description!: string;

  @IsOptional()
  @IsString()
  @Length(1, 24)
  unit?: string;

  @IsNumber()
  @Min(0)
  quantity!: number;

  @IsNumber()
  @Min(0)
  rate!: number;
}

export class CreateEstimateDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => EstimateItemInput)
  items?: EstimateItemInput[];
}

export class UpdateEstimateDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;
}

export class UpdateItemDto {
  @IsOptional()
  @IsString()
  @Length(1, 300)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(1, 24)
  unit?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  quantity?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rate?: number;
}

export class DecideDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  rejectReason?: string;
}
