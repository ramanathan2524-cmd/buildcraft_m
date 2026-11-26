import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

/** Emits RFC-7807-style problem+json and redacts internal errors. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const isHttp = exception instanceof HttpException;
    const status = isHttp ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    let title = 'Internal Server Error';
    let detail: string | undefined;
    if (isHttp) {
      const body = exception.getResponse();
      title = exception.name;
      detail = typeof body === 'string' ? body : (body as { message?: string }).message;
    } else {
      // Never leak internals to the client; log server-side only.
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    res.status(status).type('application/problem+json').send({
      type: 'about:blank',
      title,
      status,
      detail: detail ?? title,
    });
  }
}
