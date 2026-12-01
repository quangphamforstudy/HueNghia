import 'reflect-metadata';
import { Logger, ValidationError, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ApiError, ApiErrorFilter } from './common/api-error';

try {
  process.loadEnvFile(); // đọc .env (PORT, SESSION_TTL_HOURS...) khi chạy local
} catch {
  /* production: biến môi trường do Docker/hệ thống cấp */
}

const firstField = (errs: ValidationError[]): string => {
  const e = errs[0];
  return e.children?.length ? `${e.property}.${firstField(e.children)}` : e.property;
};

// Khởi động server: prefix /api, bộ lọc lỗi toàn cục, ValidationPipe (bỏ trường lạ, ép kiểu, lỗi 422 tiếng Việt), tắt khi nhận tín hiệu dừng, nghe cổng PORT.
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set('trust proxy', 'loopback'); // Nginx cùng máy → req.ip là IP thật của client
  app.setGlobalPrefix('api');
  app.useBodyParser('json', { limit: '4mb' }); // bài tuyển dụng có ảnh data URL (≤ ~3 triệu ký tự); mặc định 100kb quá nhỏ
  // A2: thời gian xử lý của từng request → header Server-Timing (xem ở tab Network) + log cảnh báo khi quá 300 ms (SSE /events bỏ qua: sống lâu theo thiết kế).
  const slow = new Logger('Slow');
  app.use((req: Request, res: Response, next: NextFunction) => {
    const t0 = process.hrtime.bigint();
    const ms = () => Number(process.hrtime.bigint() - t0) / 1e6;
    const writeHead = res.writeHead.bind(res) as (...a: unknown[]) => Response;
    res.writeHead = ((...a: unknown[]) => {
      if (!res.headersSent) res.setHeader('Server-Timing', `app;dur=${ms().toFixed(1)}`);
      return writeHead(...a);
    }) as typeof res.writeHead;
    res.on('finish', () => {
      if (ms() > 300 && !req.originalUrl.includes('/events')) slow.warn(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms().toFixed(0)}ms`);
    });
    next();
  });
  app.useGlobalFilters(new ApiErrorFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // bỏ trường lạ (vd user_id gửi lên employees)
      transform: true,
      exceptionFactory: (errs) => new ApiError(422, 'VALIDATION_ERROR', `Dữ liệu không hợp lệ (trường ${firstField(errs)}).`),
    }),
  );
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 8080);
  await app.listen(port);
  new Logger('Bootstrap').log(`API chạy tại http://localhost:${port}/api`);
}

void bootstrap();
