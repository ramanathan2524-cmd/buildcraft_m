import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { DbModule } from './db/db.module';
import { SupabaseAuthGuard } from './common/guards/supabase-auth.guard';
import { TenantContextInterceptor } from './common/tenant/tenant-context.interceptor';
import { HealthModule } from './modules/health/health.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';

@Module({
  imports: [DbModule, HealthModule, OrganizationsModule],
  providers: [
    // Global auth: every route requires a verified token unless @Public().
    { provide: APP_GUARD, useClass: SupabaseAuthGuard },
    // Global tenant resolution + context (runs after the guard).
    { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor },
  ],
})
export class AppModule {}
