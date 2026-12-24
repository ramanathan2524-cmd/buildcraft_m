import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUrl, Length, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Day, Trim } from '../../common/validation/text';

export class PaperDto {
  @Trim() @IsString() @Length(1, 160) name!: string;
  @IsBoolean() done!: boolean;
}
export class SavePropertyDto {
  @Trim() @IsString() @Length(1, 160) title!: string;
  @IsIn(['plot', 'house', 'flat', 'building', 'shop', 'farm_land']) kind!: string;
  @IsIn(['new', 'visited', 'papers', 'negotiating', 'bought', 'dropped']) stage!: string;
  @Trim() @IsString() @Length(1, 80) district!: string;
  @Trim() @IsString() @Length(1, 120) village!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(60) surveyNo?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(1e13) askingPrice?: number | null;
  @IsOptional() @IsNumber() @Min(0.1) @Max(1e9) extentSqm?: number | null;
  @IsOptional() @IsNumber() @Min(7.9) @Max(13.7) lat?: number | null;
  @IsOptional() @IsNumber() @Min(76) @Max(80.6) lng?: number | null;
  @IsOptional() @Trim() @IsString() @MaxLength(160) contactName?: string | null;
  @IsOptional() @Trim() @IsString() @MaxLength(40) contactPhone?: string | null;
  @Trim() @ValidateIf((o: SavePropertyDto) => !!o.link) @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @MaxLength(500) link?: string | null;
  @IsOptional() @Trim() @IsString() @MaxLength(300) nextStep?: string | null;
  @IsOptional() @Day() nextOn?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => PaperDto) papers?: PaperDto[];
  @IsOptional() @Trim() @IsString() @MaxLength(2000) note?: string | null;
}
