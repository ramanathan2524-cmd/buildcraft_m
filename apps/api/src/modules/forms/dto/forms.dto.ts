import { IsArray, IsObject, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';
import type { FieldDef } from '../forms.util';

export class CreateTemplateDto {
  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 4000)
  description?: string;

  /** Field schema; deep-validated in the service via validateFieldDefs. */
  @IsOptional()
  @IsArray()
  fields?: FieldDef[];
}

export class UpdateTemplateDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 4000)
  description?: string;

  @IsOptional()
  @IsArray()
  fields?: FieldDef[];
}

export class CreateSubmissionDto {
  /** Answers keyed by field key; validated against the template schema. */
  @IsObject()
  data!: Record<string, unknown>;

  @IsOptional()
  @IsUuid()
  projectId?: string;
}
