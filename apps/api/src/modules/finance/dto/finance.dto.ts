import { IsDateString, IsNumber, IsOptional, IsString, Length, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateCostCodeDto {
  @IsString()
  @Length(1, 40)
  code!: string;

  @IsString()
  @Length(2, 160)
  name!: string;
}

export class SetBudgetLineDto {
  @IsUuid()
  projectId!: string;

  @IsUuid()
  costCodeId!: string;

  @IsNumber()
  @Min(0)
  amount!: number;
}

export class CreateExpenseDto {
  @IsUuid()
  projectId!: string;

  @IsUuid()
  costCodeId!: string;

  @IsString()
  @Length(2, 300)
  description!: string;

  @IsNumber()
  @Min(0.0001)
  amount!: number;

  @IsOptional()
  @IsDateString()
  incurredOn?: string;
}

export class UpdateExpenseDto {
  @IsOptional()
  @IsString()
  @Length(2, 300)
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.0001)
  amount?: number;
}

export class DecideExpenseDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  rejectReason?: string;
}
