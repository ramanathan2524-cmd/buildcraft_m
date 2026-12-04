import { IsIn, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class CreateRaBillDto {
  @IsString()
  @Length(2, 300)
  description!: string;

  @IsOptional()
  @IsString()
  @Length(1, 60)
  periodLabel?: string;

  @IsNumber()
  @Min(0)
  grossAmount!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  retentionPct?: number;

  // Output GST charged to the client (percent of the gross work value).
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  gstRate?: number;

  @IsOptional()
  @IsIn(['none', 'intra', 'inter'])
  gstTreatment?: 'none' | 'intra' | 'inter';

  // TDS the client deducts at source from our payment.
  @IsOptional()
  @IsString()
  @Length(1, 16)
  tdsSection?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  tdsRate?: number;
}

export class UpdateRaBillDto {
  @IsOptional()
  @IsString()
  @Length(2, 300)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(1, 60)
  periodLabel?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  grossAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  retentionPct?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  gstRate?: number;

  @IsOptional()
  @IsIn(['none', 'intra', 'inter'])
  gstTreatment?: 'none' | 'intra' | 'inter';

  @IsOptional()
  @IsString()
  @Length(1, 16)
  tdsSection?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  tdsRate?: number;
}

export class DecideDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  rejectReason?: string;
}
