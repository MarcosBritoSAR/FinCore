import { ConsoleLogger } from '@nestjs/common';

export class JsonLogger extends ConsoleLogger {
  override log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }

  override error(message: unknown, stack?: string, context?: string): void {
    this.write('error', message, context, stack);
  }

  override warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  override debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  override verbose(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  private write(level: string, message: unknown, context?: string, stack?: string): void {
    const logEntry = {
      timestamp: new Date().toISOString(),
      level,
      context,
      message: typeof message === 'string' ? message : JSON.stringify(message),
      ...(stack ? { stack } : {}),
    };

    console.log(JSON.stringify(logEntry));
  }
}
