import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';

interface ErrorPayload {
  code?: string;
  message?: string | string[];
  details?: unknown;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const responsePayload =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const payload =
      typeof responsePayload === 'object' && responsePayload !== null
        ? (responsePayload as ErrorPayload)
        : undefined;
    const code = payload?.code ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
    const message =
      payload?.message ??
      (status >= 500 ? 'Ocorreu um erro interno.' : exception instanceof Error ? exception.message : 'Requisição inválida.');
    const error = {
      code,
      message,
      ...(payload?.details === undefined ? {} : { details: payload.details }),
    };

    if (status >= 500) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          requestId: request.requestId,
          method: request.method,
          path: request.originalUrl,
          status,
          error: exception instanceof Error ? exception.message : 'Unknown exception',
        }),
      );
    }

    response.status(status).json({ error, requestId: request.requestId });
  }
}
