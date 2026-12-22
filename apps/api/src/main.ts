import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

// Local development: read apps/api/.env. Real environment variables win over it.
if (existsSync('.env')) process.loadEnvFile('.env');

async function bootstrap(): Promise<void> {
  // rawBody: capture the exact request bytes so the payments webhook can verify
  // the provider's HMAC signature over the body it actually received.
  const app = await NestFactory.create(AppModule, { bufferLogs: false, rawBody: true });

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  const origins = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins.length ? origins : false, credentials: true });

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, process.env.API_HOST ?? '0.0.0.0');
  new Logger('Bootstrap').log(`BuildCraft API listening on :${port} (/api/v1)`);
}

void bootstrap();
