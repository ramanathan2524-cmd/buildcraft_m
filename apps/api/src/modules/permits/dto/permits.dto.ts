import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';
import type { PermitStage, PermitStatus } from '../permits.util';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const Day = () => Matches(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, { message: '$property must be a date like 2026-12-31' });

export class PermitDocumentDto {
  @Trim() @IsString() @Length(1, 160)
  name!: string;
  @IsBoolean()
  done!: boolean;
}

export class StartPermitsDto {
  @IsUuid()
  projectId!: string;
  @IsOptional() @IsUuid()
  planId?: string | null;
}

export class CreatePermitDto {
  @IsUuid()
  projectId!: string;
  @Trim() @IsString() @Length(2, 160)
  title!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(160)
  authority?: string;
  @IsIn(['before', 'during', 'finish'])
  stage!: PermitStage;
}

/** Everything a person can change. Empty optional fields clear the stored value. */
export class SavePermitDto {
  @IsIn(['todo', 'applied', 'granted', 'rejected', 'not_needed'])
  status!: PermitStatus;
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => PermitDocumentDto)
  documents!: PermitDocumentDto[];
  @IsOptional() @Trim() @IsString() @MaxLength(100)
  referenceNo?: string | null;
  @IsOptional() @Day()
  dueOn?: string | null;
  @IsOptional() @Day()
  appliedOn?: string | null;
  @IsOptional() @Day()
  grantedOn?: string | null;
  @IsOptional() @Day()
  expiresOn?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1e11)
  fee?: number | null;
  @IsOptional() @Trim() @IsString() @MaxLength(2000)
  note?: string | null;
}
