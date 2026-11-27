import { IsDateString, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class GenerateReportDto {
  @IsUuid()
  projectId!: string;

  @IsDateString()
  reportDate!: string; // YYYY-MM-DD
}

export class UpdateReportDto {
  @IsOptional()
  @IsString()
  @Length(0, 5000)
  summary?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  weather?: string;
}
