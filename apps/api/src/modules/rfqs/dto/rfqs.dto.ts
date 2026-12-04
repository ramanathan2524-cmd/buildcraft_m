import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class RfqItemDto {
  @IsString()
  @Length(1, 300)
  description!: string;

  @IsNumber()
  @Min(0.0001)
  quantity!: number;

  @IsOptional()
  @IsString()
  @Length(1, 24)
  unit?: string;
}

export class CreateRfqDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsUuid()
  mrId?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RfqItemDto)
  items!: RfqItemDto[];

  // Vendors to invite (may also be added later while the RFQ is still a draft).
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUuid({ each: true })
  vendorIds?: string[];
}

export class AddRfqItemDto extends RfqItemDto {}

export class AddRfqVendorDto {
  @IsUuid()
  vendorId!: string;
}

export class QuotationLineDto {
  @IsUuid()
  rfqItemId!: string;

  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  note?: string;
}

export class RecordQuotationDto {
  @IsUuid()
  vendorId!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  leadTimeDays?: number;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => QuotationLineDto)
  lines!: QuotationLineDto[];
}

export class AwardRfqDto {
  @IsUuid()
  quotationId!: string;
}
