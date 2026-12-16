import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class ChangePlanDto {
  @IsString()
  @Length(2, 40)
  planCode!: string;
}

export class SetSeatsDto {
  @IsInt()
  @Min(0)
  @Max(100000)
  seats!: number;
}

export class SuspendDto {
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}

export class StartTrialDto {
  @IsString()
  @Length(2, 40)
  planCode!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}
