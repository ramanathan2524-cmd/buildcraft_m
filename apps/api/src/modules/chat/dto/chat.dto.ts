import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateChannelDto {
  @IsOptional()
  @IsUuid()
  projectId?: string;

  @IsOptional()
  @IsIn(['project', 'group', 'direct'])
  type?: 'project' | 'group' | 'direct';

  @IsOptional()
  @IsString()
  @Length(1, 120)
  name?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUuid({ each: true })
  memberIds?: string[];
}

export class AddMemberDto {
  @IsUuid()
  userId!: string;
}

export class PostMessageDto {
  @IsString()
  @Length(1, 4000)
  body!: string;

  @IsOptional()
  @IsUuid()
  replyTo?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUuid({ each: true })
  mentions?: string[];
}
