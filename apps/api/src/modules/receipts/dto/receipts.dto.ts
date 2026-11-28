import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Length, Min } from 'class-validator';

export class CreateReceiptDto {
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
  receivedOn?: string;
}

export class DecideDto {
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  rejectReason?: string;
}
