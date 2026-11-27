import { IsOptional, Matches } from 'class-validator';

export class FinalizeMediaDto {
  @IsOptional()
  @Matches(/^[0-9a-f]{64}$/i, { message: 'checksum must be a hex sha-256' })
  checksum?: string;
}
