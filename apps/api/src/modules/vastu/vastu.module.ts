import { Module } from '@nestjs/common';
import { VastuController } from './vastu.controller';
import { VastuService } from './vastu.service';

@Module({ controllers: [VastuController], providers: [VastuService] })
export class VastuModule {}
