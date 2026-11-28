import { IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';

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
}

export class DecideDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  rejectReason?: string;
}
