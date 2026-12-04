import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Length, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const EQUIP_CATEGORIES = ['excavator', 'crane', 'loader', 'vehicle', 'generator', 'pump', 'power_tool', 'other'] as const;
export const LOG_TYPES = ['usage', 'maintenance', 'breakdown', 'transfer'] as const;

export class CreateEquipmentDto {
  @IsString()
  @Length(2, 200)
  name!: string;

  @IsOptional()
  @IsIn(EQUIP_CATEGORIES)
  category?: (typeof EQUIP_CATEGORIES)[number];

  @IsOptional()
  @IsIn(['owned', 'hired'])
  ownership?: 'owned' | 'hired';

  @IsOptional()
  @IsUuid()
  hireVendorId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  dailyRate?: number;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;
}

export class UpdateEquipmentDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  name?: string;

  @IsOptional()
  @IsIn(EQUIP_CATEGORIES)
  category?: (typeof EQUIP_CATEGORIES)[number];

  @IsOptional()
  @IsNumber()
  @Min(0)
  dailyRate?: number;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;
}

export class AssignEquipmentDto {
  @IsUuid()
  projectId!: string;
}

export class AddEquipmentLogDto {
  @IsIn(LOG_TYPES)
  logType!: (typeof LOG_TYPES)[number];

  @IsOptional()
  @IsUuid()
  projectId?: string;

  @IsOptional()
  @IsDateString()
  logDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  hours?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  cost?: number;

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  note?: string;
}
