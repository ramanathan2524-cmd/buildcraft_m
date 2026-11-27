import { IsIn, IsString, Length } from 'class-validator';

export class RegisterDeviceTokenDto {
  @IsIn(['android', 'ios', 'web'])
  platform!: 'android' | 'ios' | 'web';

  @IsString()
  @Length(8, 512)
  token!: string;
}

export class RevokeDeviceTokenDto {
  @IsString()
  @Length(8, 512)
  token!: string;
}
