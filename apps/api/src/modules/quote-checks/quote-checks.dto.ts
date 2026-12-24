import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNumber, IsOptional, IsString, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsUuid } from '../../common/validation/is-uuid';
import { Trim } from '../../common/validation/text';

export class QuoteLineDto {
  @Trim() @IsString() @Length(1, 300) description!: string;
  @Trim() @IsString() @Length(1, 30) unit!: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(1e9) quantity!: number;
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(1e10) rate!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1e12) amount?: number | null;
}
export class SaveQuoteCheckDto {
  @Trim() @IsString() @Length(1, 160) title!: string;
  @Trim() @IsString() @Length(1, 160) vendorName!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => QuoteLineDto) lines!: QuoteLineDto[];
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) taxPct?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1e13) statedTotal?: number | null;
  @IsIn(['open', 'accepted', 'rejected']) decision!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(2000) note?: string | null;
}
export class CreateQuoteCheckDto extends SaveQuoteCheckDto {
  @IsUuid() projectId!: string;
}
