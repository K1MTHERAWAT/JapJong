import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SystemMonitorService } from './system-monitor.service';

/**
 * Global Exception Filter สำหรับจับ Error ระดับ 5xx และส่งเข้า SystemMonitorService
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly monitor: SystemMonitorService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { user?: { id?: string } }>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const errMessage =
      exception instanceof HttpException
        ? exception.message
        : exception instanceof Error
          ? exception.message
          : 'Internal server error';

    const stack = exception instanceof Error ? exception.stack : undefined;

    if (status >= 500) {
      void this.monitor.reportCrash({
        level: status >= 500 ? 'error' : 'fatal',
        source: 'http_5xx',
        message: errMessage,
        stack,
        method: request?.method,
        path: request?.originalUrl || request?.url,
        statusCode: status,
        userId: request?.user?.id,
        ip: request?.ip,
      });
    }

    if (exception instanceof HttpException) {
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        response.status(status).json(exceptionResponse);
      } else {
        response.status(status).json({
          statusCode: status,
          message: exceptionResponse,
        });
      }
      return;
    }

    response.status(status).json({
      statusCode: status,
      message: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง',
      timestamp: new Date().toISOString(),
      path: request?.originalUrl || request?.url,
    });
  }
}
