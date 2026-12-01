// C5: GET /api/health — máy chủ còn sống + kiểm DB (SELECT 1). Công khai, không lộ gì ngoài trạng thái; DB hỏng → 503.
import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma.service';
import { Public } from '../common/auth';

@Controller('health')
export class HealthController {
  constructor(private readonly db: PrismaService) {}

  @Public() @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    const db = await this.db.$queryRaw`SELECT 1`.then(() => 'ok' as const, () => 'down' as const);
    if (db === 'down') res.status(503);
    return { status: db === 'ok' ? 'ok' : 'degraded', server: 'ok', db };
  }
}
