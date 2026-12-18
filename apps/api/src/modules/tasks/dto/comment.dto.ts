import { IsString, Length } from 'class-validator';

export class AddTaskCommentDto {
  @IsString()
  @Length(1, 4000)
  body!: string;
}

export class EditTaskCommentDto {
  @IsString()
  @Length(1, 4000)
  body!: string;
}
