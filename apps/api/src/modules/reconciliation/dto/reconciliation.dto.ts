import { IsIn, IsNumber, IsOptional, IsString, Length, Min } from 'class-validator';

export class ReconcileInvoiceDto {
  // The reviewer's decision on the three-way match.
  @IsIn(['accepted', 'disputed'])
  decision!: 'accepted' | 'disputed';

  // Absolute money tolerance (base currency) within which a variance still counts
  // as matched. Defaults to 0.
  @IsOptional()
  @IsNumber()
  @Min(0)
  tolerance?: number;

  // Required when disputing (enforced by the service and the DB check).
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  note?: string;
}
