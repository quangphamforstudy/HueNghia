import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

// Client Prisma dùng chung (một pool kết nối cho cả app); kết nối khi module khởi động, ngắt khi tắt.
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  // Kết nối DB khi ứng dụng khởi động.
  onModuleInit() {
    return this.$connect();
  }
  // Ngắt kết nối DB khi ứng dụng tắt.
  onModuleDestroy() {
    return this.$disconnect();
  }
}

/** Client thường hoặc client trong giao dịch. */
export type Db = PrismaClient | Prisma.TransactionClient;

export const isUniqueViolation = (e: unknown): e is Prisma.PrismaClientKnownRequestError =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
