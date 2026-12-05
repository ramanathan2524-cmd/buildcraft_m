import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ProposalsController } from './proposals.controller';
import { ProposalsService } from './proposals.service';
import { PublicProposalController } from './public-proposal.controller';

@Module({
  imports: [AuthModule],
  controllers: [ProposalsController, PublicProposalController],
  providers: [ProposalsService],
})
export class ProposalsModule {}
