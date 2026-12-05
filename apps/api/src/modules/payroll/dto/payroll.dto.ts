import { IsISO8601, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class UpsertWageRateDto {
  @IsNumber()
  @Min(0)
  hourlyRate!: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(10)
  overtimeMultiplier?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.5)
  @Max(24)
  standardDailyHours?: number;

  @IsOptional()
  @IsString()
  @Length(1, 8)
  currency?: string;
}

export class CreatePayrollRunDto {
  /** Inclusive pay-period bounds (YYYY-MM-DD). */
  @IsISO8601()
  periodStart!: string;

  @IsISO8601()
  periodEnd!: string;
}
