import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Length, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateContractDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsString()
  @Length(2, 200)
  counterparty!: string;

  @IsOptional()
  @IsIn(['client', 'subcontract'])
  kind?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  originalValue?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class UpdateContractDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(2, 200)
  counterparty?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  originalValue?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class CreateChangeOrderDto {
  @IsString()
  @Length(2, 300)
  description!: string;

  @IsNumber()
  amount!: number; // may be negative (a deduction)
}

export class UpdateChangeOrderDto {
  @IsOptional()
  @IsString()
  @Length(2, 300)
  description?: string;

  @IsOptional()
  @IsNumber()
  amount?: number;
}

export class DecideDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  rejectReason?: string;
}
