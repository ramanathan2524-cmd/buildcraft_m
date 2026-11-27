import { IsBoolean, IsString, Length } from 'class-validator';

export class AddChecklistItemDto {
  @IsString()
  @Length(1, 300)
  text!: string;
}

export class UpdateChecklistItemDto {
  @IsBoolean()
  done!: boolean;
}
