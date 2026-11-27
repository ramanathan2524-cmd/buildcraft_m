import { IsEmail, IsOptional, IsString, IsUUID, Length } from 'class-validator';

export class CreateInvitationDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(2, 64)
  roleKey!: string; // e.g. 'SiteEngineer', 'Client', 'OrganizationOwner'

  @IsOptional()
  @IsUUID()
  projectId?: string;
}
