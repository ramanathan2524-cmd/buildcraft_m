import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Trim } from '../../../common/validation/text';

export class UpdateProgressDto {
  @IsInt() @Min(0) @Max(100) percent!: number;
  @IsIn(['design', 'approvals', 'construction', 'finishing', 'handover']) phase!: string;
  @IsIn(['on_track', 'at_risk', 'delayed', 'on_hold']) status!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(1000) note?: string | null;
}
