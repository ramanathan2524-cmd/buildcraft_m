import { IsBoolean, IsIn, IsISO8601, IsNumber, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateLeaveTypeDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_]*$/, { message: 'code must be lower_snake_case' })
  @Length(2, 40)
  code!: string;

  @IsString()
  @Length(2, 80)
  name!: string;

  @IsOptional()
  @IsBoolean()
  paid?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(365)
  annualQuotaDays?: number;

  @IsOptional()
  @IsIn(['annual', 'monthly'])
  accrual?: 'annual' | 'monthly';

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(365)
  carryForwardCap?: number;
}

export class UpdateLeaveTypeDto {
  @IsOptional()
  @IsString()
  @Length(2, 80)
  name?: string;

  @IsOptional()
  @IsBoolean()
  paid?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(365)
  annualQuotaDays?: number;

  @IsOptional()
  @IsIn(['annual', 'monthly'])
  accrual?: 'annual' | 'monthly';

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(365)
  carryForwardCap?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class CreateLeaveRequestDto {
  @IsUuid()
  leaveTypeId!: string;

  @IsISO8601()
  startDate!: string;

  @IsISO8601()
  endDate!: string;

  @IsOptional()
  @IsBoolean()
  halfDay?: boolean;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  reason?: string;
}

export class RejectLeaveDto {
  @IsString()
  @Length(1, 2000)
  note!: string;
}

export class CreateHolidayDto {
  @IsISO8601()
  date!: string;

  @IsString()
  @Length(2, 120)
  name!: string;
}
