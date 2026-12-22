import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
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
  /** May be omitted/empty when the message carries attachments. */
  @IsOptional()
  @IsString()
  @Length(0, 4000)
  body?: string;

  @IsOptional()
  @IsUuid()
  replyTo?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUuid({ each: true })
  mentions?: string[];

  /** Tag everyone in the channel. */
  @IsOptional()
  @IsBoolean()
  mentionAll?: boolean;

  /** Also add tagged people who are not in the channel yet, so they can read it. */
  @IsOptional()
  @IsBoolean()
  addMentioned?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUuid({ each: true })
  attachmentIds?: string[];
}

export class ReserveAttachmentDto {
  @IsString()
  @Length(3, 128)
  contentType!: string;

  @IsInt()
  @Min(1)
  byteSize!: number;

  @IsString()
  @Length(1, 255)
  filename!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3_600_000)
  durationMs?: number;
}
