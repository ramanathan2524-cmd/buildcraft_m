import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsUuid } from '../../common/validation/is-uuid';
import { Trim } from '../../common/validation/text';
import { DIRECTIONS, ROOM_KEYS, type Direction } from './vastu.util';

export class FrameDto {
  @IsNumber() @Min(0) @Max(1) x!: number;
  @IsNumber() @Min(0) @Max(1) y!: number;
  @IsNumber() @Min(0.02) @Max(1) w!: number;
  @IsNumber() @Min(0.02) @Max(1) h!: number;
}
export class RoomDto {
  @IsIn(ROOM_KEYS) kind!: string;
  @IsNumber() @Min(0) @Max(1) x!: number;
  @IsNumber() @Min(0) @Max(1) y!: number;
  @IsOptional() @Trim() @IsString() @MaxLength(80) label?: string;
}
export class QuestionDto {
  @Trim() @IsString() @Length(1, 500) text!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(1000) answer?: string;
  @IsIn(['open', 'keep', 'change']) decision!: 'open' | 'keep' | 'change';
}
export class CheckVastuDto {
  @IsOptional() @IsIn(DIRECTIONS) topDirection?: Direction | null;
  @ValidateNested() @Type(() => FrameDto) frame!: FrameDto;
  @IsArray() @ArrayMaxSize(80) @ValidateNested({ each: true }) @Type(() => RoomDto) rooms!: RoomDto[];
}
export class SaveVastuDto extends CheckVastuDto {
  @Trim() @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsUuid() drawingId?: string | null;
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => QuestionDto) questions!: QuestionDto[];
}
export class CreateVastuDto extends SaveVastuDto {
  @IsUuid() projectId!: string;
}
