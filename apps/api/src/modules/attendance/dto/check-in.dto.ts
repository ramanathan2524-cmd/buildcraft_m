import { IsBoolean, IsNumber, IsOptional, IsString, Max, Min, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CheckInDto {
  @IsUuid()
  projectId!: string;

  @IsOptional()
  @IsUuid()
  siteId?: string;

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

  @IsOptional()
  @IsBoolean()
  gpsException?: boolean;

  @IsOptional()
  @IsString()
  @Length(3, 300)
  exceptionReason?: string;
}
