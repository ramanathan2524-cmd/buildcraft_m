import { IsDateString, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateScheduleDto {
  @IsUuid()
  assetId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  instructions?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  frequencyDays!: number;

  @IsDateString()
  firstDue!: string;
}

export class UpdateScheduleDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  instructions?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  frequencyDays?: number;

  @IsOptional()
  @IsDateString()
  nextDue?: string;
}

/** Ad-hoc (unscheduled) work order raised directly against an asset. */
export class CreateWorkOrderDto {
  @IsUuid()
  assetId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsDateString()
  dueDate!: string;
}

export class CompleteWorkOrderDto {
  @IsString()
  @Length(2, 2000)
  notes!: string;
}
