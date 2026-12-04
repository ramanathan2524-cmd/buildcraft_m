import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateContractorBillDto {
  @IsUuid()
  vendorId!: string;

  // Optional link to the subcontract (a contract record). When set, the
  // cumulative certified gross is capped at the contract's revised value.
  @IsOptional()
  @IsUuid()
  contractId?: string;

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

  // Input GST the subcontractor charges us (percent of the gross).
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  gstRate?: number;

  @IsOptional()
  @IsIn(['none', 'intra', 'inter'])
  gstTreatment?: 'none' | 'intra' | 'inter';

  // TDS we deduct at source from the subcontractor.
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

export class UpdateContractorBillDto {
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

export class CreateContractorBillPaymentDto {
  @IsNumber()
  @Min(0.0001)
  amount!: number;

  @IsOptional()
  @IsIn(['bank', 'cash', 'cheque', 'upi', 'card'])
  method?: string;

  @IsOptional()
  @IsString()
  @Length(1, 160)
  reference?: string;

  @IsOptional()
  @IsDateString()
  paidOn?: string;
}

export class DecideDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  rejectReason?: string;
}
