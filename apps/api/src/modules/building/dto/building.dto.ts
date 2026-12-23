import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested,
} from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';
import { CITIES } from '../cities';
import type { FloorUse, PlanInput } from '../plan-rules.util';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const CITY_KEYS = CITIES.map((c) => c.key);

export class FloorDto {
  @Trim() @IsString() @Length(1, 60)
  name!: string;
  @IsIn(['homes', 'shops', 'parking', 'basement'])
  use!: FloorUse;
  @IsNumber() @Min(0.1) @Max(1e6)
  areaSqm!: number;
}

export class PlanInputDto implements PlanInput {
  @IsIn(CITY_KEYS)
  city!: string;
  @IsIn(['other', 'continuous', 'ews'])
  areaType!: 'other' | 'continuous' | 'ews';
  @IsNumber() @Min(1) @Max(1e7)
  plotAreaSqm!: number;
  @IsOptional() @IsNumber() @Min(1) @Max(10000)
  plotWidthM?: number;
  @IsOptional() @IsNumber() @Min(1) @Max(10000)
  plotDepthM?: number;
  @IsNumber() @Min(0.5) @Max(200)
  roadWidthM!: number;
  @IsNumber() @Min(2) @Max(400)
  heightM!: number;
  @IsInt() @Min(0) @Max(5000)
  homes!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(80) @ValidateNested({ each: true }) @Type(() => FloorDto)
  floors!: FloorDto[];
  @IsOptional() @IsNumber() @Min(0) @Max(1000)
  frontM?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000)
  rearM?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000)
  leftM?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000)
  rightM?: number;
  @IsInt() @Min(0) @Max(20000)
  cars!: number;
  @IsInt() @Min(0) @Max(20000)
  twoWheelers!: number;
  @IsBoolean()
  hasSewer!: boolean;
  @IsOptional() @IsNumber() @Min(0.01) @Max(1e8)
  guidelinePerSqm?: number;
  @IsIn(['basic', 'standard', 'premium'])
  quality!: 'basic' | 'standard' | 'premium';
  @IsInt() @Min(0) @Max(100)
  lifts!: number;
  @IsBoolean()
  compoundWall!: boolean;
  @IsOptional() @Matches(/^20\d\d-(0[1-9]|1[0-2])$/, { message: 'startMonth must look like 2027-01' })
  startMonth?: string;
  @IsOptional() @IsInt() @Min(1) @Max(120)
  months?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1e12)
  ownMoney?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(40)
  loanRatePct?: number;
  @IsOptional() @IsInt() @Min(1) @Max(40)
  loanYears?: number;
}

export class SavePlanDto {
  @Trim() @IsString() @Length(2, 160)
  name!: string;
  @IsOptional() @IsUuid()
  drawingId?: string | null;
  @ValidateNested() @Type(() => PlanInputDto) @IsObject()
  input!: PlanInputDto;
}
export class CreatePlanDto extends SavePlanDto {
  @IsUuid()
  projectId!: string;
}

export class SaveRatesDto {
  @IsIn(CITY_KEYS)
  city!: string;
  /** Rate key to value. Leaving a key out returns it to the starting value. */
  @IsObject()
  rates!: Record<string, number>;
}
