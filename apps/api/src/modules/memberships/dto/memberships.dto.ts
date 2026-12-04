import { IsString, Length } from 'class-validator';

export class SetMemberRoleDto {
  // The role key to assign (e.g. 'SiteEngineer'); must resolve to a system role
  // or a role defined for this organization.
  @IsString()
  @Length(2, 60)
  roleKey!: string;
}
