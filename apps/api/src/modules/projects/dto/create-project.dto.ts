import { IsIn, IsOptional, IsString, Length } from 'class-validator';

export const PROJECT_TYPES = [
  'residential',
  'commercial',
  'industrial',
  'infrastructure',
  'architectural',
  'interior',
  'renovation',
] as const;

export class CreateProjectDto {
  @IsString()
  @Length(2, 200)
  name!: string;

  @IsOptional()
  @IsIn(PROJECT_TYPES)
  type?: (typeof PROJECT_TYPES)[number];

  @IsOptional()
  @IsString()
  @Length(0, 500)
  address?: string;
}
