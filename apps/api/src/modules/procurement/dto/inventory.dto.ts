import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class PoItemDto {
  @IsString()
  @Length(1, 300)
  description!: string;

  @IsNumber()
  @Min(0.0001)
  quantity!: number;

  @IsOptional()
  @IsString()
  @Length(1, 20)
  unit?: string;

  @IsNumber()
  @Min(0)
  unitPrice!: number;
}

export class CreatePoDto {
  @IsUuid()
  projectId!: string;

  @IsUuid()
  vendorId!: string;

  @IsOptional()
  @IsUuid()
  mrId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PoItemDto)
  items!: PoItemDto[];
}

export class GrnLineDto {
  @IsUuid()
  poItemId!: string;

  @IsNumber()
  @Min(0.0001)
  quantityReceived!: number;
}

export class CreateGrnDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GrnLineDto)
  lines!: GrnLineDto[];
}

export class ConsumeDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(1, 300)
  itemKey!: string;

  @IsNumber()
  @Min(0.0001)
  quantity!: number;

  @IsOptional()
  @IsString()
  @Length(1, 20)
  unit?: string;
}
