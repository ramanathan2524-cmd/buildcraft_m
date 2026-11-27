import { IsNumber, IsOptional, Max, Min } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CheckOutDto {
  @IsUuid()
  projectId!: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;
}
