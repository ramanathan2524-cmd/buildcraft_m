import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEmail,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateVendorDto {
  @IsString()
  @Length(2, 160)
  name!: string;

  @IsOptional()
  @IsEmail()
  contactEmail?: string;

  @IsOptional()
  @IsString()
  @Length(3, 40)
  phone?: string;
}

export class MrItemDto {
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
}

export class CreateMrDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsDateString()
  neededBy?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => MrItemDto)
  items!: MrItemDto[];
}

export class DecideMrDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  rejectReason?: string;
}
