import { IsEmail, IsIn, IsNumber, IsOptional, IsString, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { IsUuid } from '../../common/validation/is-uuid';
import { Day, Trim } from '../../common/validation/text';

export class SaveInvestorDto {
  @Trim() @IsString() @Length(1, 160) name!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(40) phone?: string | null;
  @Trim() @ValidateIf((o: SaveInvestorDto) => !!o.email) @IsEmail() @MaxLength(200) email?: string | null;
  @IsOptional() @Trim() @IsString() @MaxLength(2000) note?: string | null;
}
export class SaveInvestmentDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(1e13) committed!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(100) sharePct?: number | null;
}
export class CreateInvestmentDto extends SaveInvestmentDto {
  @IsUuid() projectId!: string;
}
export class CreateEntryDto {
  @IsIn(['paid_in', 'paid_out']) kind!: 'paid_in' | 'paid_out';
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(1e13) amount!: number;
  @Day() onDate!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) note?: string | null;
}
