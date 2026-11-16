import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';

import { AppModule } from './app.module';
import { configureHttpApp } from './common/http-app';
import { JsonLogger } from './common/json-logger';
import type { AppEnvironment } from './config/environment';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.useLogger(new JsonLogger());
  configureHttpApp(app, app.get(ConfigService<AppEnvironment, true>).getOrThrow('CORS_ORIGINS'));

  const port = app.get(ConfigService<AppEnvironment, true>).getOrThrow('PORT');
  const host = app.get(ConfigService<AppEnvironment, true>).getOrThrow('HOST');
  await app.listen(port, host);
}

void bootstrap().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'fatal',
      context: 'Bootstrap',
      message: error instanceof Error ? error.message : 'Backend startup failed.',
    }),
  );
  process.exitCode = 1;
});
