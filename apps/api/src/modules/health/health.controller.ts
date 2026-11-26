import { Controller, Get } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { DbService } from '../../db/db.service';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DbService) {}

  @Public()
  @Get()
  liveness(): { status: string; service: string; time: string } {
    return { status: 'ok', service: 'buildcraft-api', time: new Date().toISOString() };
  }

  @Public()
  @Get('ready')
  async readiness(): Promise<{ status: string; db: 'up' | 'down' }> {
    try {
      await this.db.query('select 1');
      return { status: 'ok', db: 'up' };
    } catch {
      return { status: 'degraded', db: 'down' };
    }
  }
}
