import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Length, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateInvoiceDto {
  @IsUuid()
  projectId!: string;

  @IsUuid()
  vendorId!: string;

  @IsOptional()
  @IsUuid()
  poId?: string;

  @IsString()
  @Length(2, 300)
  description!: string;

  @IsNumber()
  @Min(0)
  amount!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  taxAmount?: number;

  @IsOptional()
  @IsString()
  @Length(1, 120)
  vendorRef?: string;

  @IsOptional()
  @IsDateString()
  invoiceDate?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;
}

export class UpdateInvoiceDto {
  @IsOptional()
  @IsString()
  @Length(2, 300)
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  amount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  taxAmount?: number;

  @IsOptional()
  @IsString()
  @Length(1, 120)
  vendorRef?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;
}

export class CreatePaymentDto {
  @IsUuid()
  invoiceId!: string;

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
