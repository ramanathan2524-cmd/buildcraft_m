import { IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class AddProjectMemberDto {
  @IsUuid()
  userId!: string;

  @IsOptional()
  @IsString()
  @Length(1, 60)
  projectRole?: string;
}
