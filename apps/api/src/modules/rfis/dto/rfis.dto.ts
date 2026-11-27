import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class CreateRfiDto {
  @IsUuid()
  projectId!: string;

  @IsString()
  @Length(2, 200)
  subject!: string;

  @IsString()
  @Length(2, 4000)
  question!: string;

  @IsOptional()
  @IsUuid()
  drawingId?: string;

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsIn(['low', 'medium', 'high'])
  priority?: 'low' | 'medium' | 'high';

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsUuid()
  mediaAssetId?: string;
}

export class AnswerRfiDto {
  @IsString()
  @Length(2, 4000)
  answer!: string;
}

export class UpdateRfiDto {
  @IsOptional()
  @IsIn(['open', 'closed'])
  status?: 'open' | 'closed';

  @IsOptional()
  @IsUuid()
  assigneeId?: string;

  @IsOptional()
  @IsIn(['low', 'medium', 'high'])
  priority?: 'low' | 'medium' | 'high';
}
