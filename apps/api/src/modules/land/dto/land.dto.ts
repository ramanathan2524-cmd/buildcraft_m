import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsObject, IsOptional,
  IsString, Length, Matches, Max, Min, ValidateNested,
} from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';
import { AREA_UNITS, type AreaUnit } from '../land.util';

export const OWNER_TYPES = ['private', 'government', 'temple_trust', 'company', 'unknown'] as const;
export const LAND_USES = ['residential', 'commercial', 'industrial', 'agricultural', 'institutional', 'other'] as const;
const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** @IsOptional is inherited, so fields that creation requires must not live here. */
class ParcelFields {
  @IsOptional() @IsUuid()
  projectId?: string | null;
  @IsOptional() @Trim() @IsString() @Length(0, 120)
  label?: string;
  @IsOptional() @Trim() @IsString() @Length(0, 80)
  taluk?: string;
  @IsOptional() @Trim() @IsString() @Length(0, 160)
  street?: string;
  @IsOptional() @Trim() @IsString() @Length(0, 40)
  subdivisionNo?: string;
  @IsOptional() @Trim() @IsString() @Length(0, 40)
  pattaNo?: string;
  @IsOptional() @Trim() @IsString() @Length(0, 200)
  ownerName?: string;
  @IsOptional() @IsIn(OWNER_TYPES)
  ownerType?: (typeof OWNER_TYPES)[number];
  @IsOptional() @IsIn(LAND_USES)
  landUse?: (typeof LAND_USES)[number];
  @IsOptional() @IsNumber() @Min(0.0001) @Max(1e9)
  extent?: number;
  @IsOptional() @IsIn(AREA_UNITS)
  extentUnit?: AreaUnit;
  /** GeoJSON Polygon or MultiPolygon, [lng, lat]. */
  @IsOptional() @IsObject()
  geometry?: Record<string, unknown>;
  @IsOptional() @IsNumber() @Min(-90) @Max(90)
  lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180)
  lng?: number;
  @IsOptional() @Trim() @IsString() @Length(0, 2000)
  notes?: string;
}

export class UpdateParcelDto extends ParcelFields {
  @IsOptional() @Trim() @IsString() @Length(1, 80)
  district?: string;
  @IsOptional() @Trim() @IsString() @Length(1, 120)
  village?: string;
  @IsOptional() @Trim() @IsString() @Length(1, 40)
  surveyNo?: string;
  /** Reject the edit if someone else changed the plot since it was loaded. */
  @IsOptional() @IsInt() @Min(1)
  version?: number;
}

export class CreateParcelDto extends ParcelFields {
  @Trim() @IsString() @Length(1, 80)
  district!: string;
  @Trim() @IsString() @Length(1, 120)
  village!: string;
  @Trim() @IsString() @Length(1, 40)
  surveyNo!: string;
}

export class ImportParcelsDto {
  /** Rows are validated one by one so a bad row does not block the others. */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsObject({ each: true })
  parcels!: Record<string, unknown>[];
}

export class VerifyParcelDto {
  @IsIn(['unverified', 'verified', 'disputed'])
  status!: 'unverified' | 'verified' | 'disputed';
  @IsOptional() @Trim() @IsString() @Length(0, 300)
  reference?: string;
}

export class RateDto {
  @Trim() @IsString() @Length(1, 80)
  district!: string;
  @Trim() @IsString() @Length(1, 120)
  village!: string;
  @IsOptional() @Trim() @IsString() @Length(0, 160)
  street?: string;
  @IsOptional() @Trim() @IsString() @Length(0, 40)
  surveyNo?: string;
  @IsOptional() @Trim() @IsString() @Length(0, 40)
  subdivisionNo?: string;
  @IsOptional() @IsIn(LAND_USES)
  landUse?: (typeof LAND_USES)[number];
  @IsNumber() @Min(0.0001) @Max(1e12)
  rate!: number;
  @IsIn(AREA_UNITS)
  unit!: AreaUnit;
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'effectiveFrom must be YYYY-MM-DD' })
  effectiveFrom!: string;
  /** Where the figure came from, e.g. "TNREGINET, looked up 22 Dec 2026". */
  @Trim() @IsString() @Length(1, 300)
  sourceRef!: string;
}

export class AddRatesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true }) @Type(() => RateDto)
  rates!: RateDto[];
}

export class FeasibilityQueryDto {
  @Type(() => Number) @IsNumber() @Min(0.5) @Max(200)
  roadWidthM!: number;
  @Type(() => Number) @IsNumber() @Min(2) @Max(200)
  buildingHeightM!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(10000)
  dwellings!: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(1e7)
  commercialSqm?: number;
  @IsOptional() @IsIn(['other', 'continuous', 'ews'])
  area?: 'other' | 'continuous' | 'ews';
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(10000)
  plotWidthM?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(10000)
  plotDepthM?: number;
}

export class SiteLocationDto {
  @IsUuid()
  projectId!: string;
  @IsNumber() @Min(-90) @Max(90)
  lat!: number;
  @IsNumber() @Min(-180) @Max(180)
  lng!: number;
}
