import { IsEmail, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateInvitationDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(2, 64)
  roleKey!: string; // e.g. 'SiteEngineer', 'Client', 'OrganizationOwner'

  @IsOptional()
  @IsUuid()
  projectId?: string;
}
