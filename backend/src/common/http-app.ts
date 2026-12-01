import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';

import { ApiExceptionFilter } from './filters/api-exception.filter';
import { ApiResponseInterceptor } from './interceptors/api-response.interceptor';
import { ZodValidationPipe } from './pipes/zod-validation.pipe';

export function configureHttpApp(
  app: INestApplication,
  allowedOrigins: string[],
): void {
  app.use(helmet());
  // OFX statements are uploaded as JSON text; 5 MB covers several years of daily transactions.
  app.use(json({ limit: '5mb' }));
  app.use(urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());
  app.use((request: Request, response: Response, next: NextFunction) => {
    const suppliedId = request.header('x-request-id');
    const requestId =
      suppliedId && /^[a-zA-Z0-9._-]{1,80}$/.test(suppliedId) ? suppliedId : randomUUID();

    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    next();
  });

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Company-Id', 'X-Request-Id'],
    maxAge: 600,
  });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ZodValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalInterceptors(new ApiResponseInterceptor());
}
