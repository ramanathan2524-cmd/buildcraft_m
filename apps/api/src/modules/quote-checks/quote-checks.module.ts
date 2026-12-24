import { Module } from '@nestjs/common';
import { QuoteChecksController } from './quote-checks.controller';
import { QuoteChecksService } from './quote-checks.service';

@Module({ controllers: [QuoteChecksController], providers: [QuoteChecksService] })
export class QuoteChecksModule {}
