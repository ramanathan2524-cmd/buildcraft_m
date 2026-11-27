import { IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateEmergencyContactDto {
  @IsOptional()
  @IsUuid()
  projectId?: string;

  @IsString()
  @Length(2, 120)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  role?: string;

  @IsString()
  @Length(3, 40)
  phone!: string;
}
