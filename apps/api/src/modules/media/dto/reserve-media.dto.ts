import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  IsDateString,
} from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export const MEDIA_KINDS = ['image', 'video', 'document'] as const;

export class ReserveMediaDto {
  @IsUuid()
  projectId!: string;

  @IsIn(MEDIA_KINDS)
  kind!: (typeof MEDIA_KINDS)[number];

  @IsString()
  @Length(3, 128)
  contentType!: string;

  @IsInt()
  @Min(1)
  byteSize!: number;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  filename?: string;

  @IsOptional()
  @Matches(/^[0-9a-f]{64}$/i, { message: 'checksum must be a hex sha-256' })
  checksum?: string;

  @IsOptional()
  @IsDateString()
  capturedAt?: string;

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
