/** Phát tín hiệu realtime sơ đồ ghế (LISTEN/NOTIFY). Đặt ở common để mọi module ghi dùng được mà không import chéo. Xem modules/realtime.ts cho phần SSE. */
import { CallHandler, ExecutionContext, Injectable, Logger, MessageEvent, NestInterceptor, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Client } from 'pg';
import { Observable, Subject, of, tap } from 'rxjs';
import { PrismaService } from '../prisma.service';

const CHANNEL = 'seat_change';
export const HEARTBEAT_MS = 15_000; // giữ kết nối qua nginx / proxy (mặc định ngắt sau 60 giây im lặng)
// Gửi ngay một `ping` khi nối: proxy / CDN thường giữ header đến khi có byte đầu tiên, nên không có thì máy khách chỉ nhận `open` sau một nhịp heartbeat.
export const hello = (): Observable<MessageEvent> => of({ type: 'ping', data: '' });
const RECONNECT_MS = 2_000;

/** null = mọi chuyến (không xác định được chuyến nào bị ảnh hưởng). */
type Change = { trips: number[] | null };
type Req = { method: string; params?: Record<string, string>; body?: Record<string, unknown>; route?: { path?: string } };

@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Realtime');
  readonly changes = new Subject<Change>();
  private client: Client | null = null;
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(private readonly db: PrismaService) {}

  onModuleInit() {
    void this.listen();
  }
  async onModuleDestroy() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    await this.client?.end().catch(() => undefined);
  }

  private emit(payload: string) {
    this.changes.next({ trips: payload === '*' || !payload ? null : payload.split(',').map(Number).filter(Number.isInteger) });
  }

  /** Các chuyến bị một request ghi ảnh hưởng: id trên đường dẫn `trips/:id`, `trip_id` / `to_trip_id` trong body, chuyến của vé / ghế hủy. Không rõ → null (mọi chuyến). */
  private async tripsOf(req: Req): Promise<number[] | null> {
    const path = req.route?.path ?? '';
    const pid = Number(req.params?.id);
    const ids = new Set<number>();
    if (/(^|\/)trips\/:id/.test(path) && Number.isInteger(pid)) ids.add(pid);
    for (const k of ['trip_id', 'to_trip_id'] as const) {
      const v = req.body?.[k];
      if (typeof v === 'number' && Number.isInteger(v)) ids.add(v);
    }
    if (Number.isInteger(pid)) {
      if (/(^|\/)tickets\/:id/.test(path)) {
        const t = await this.db.ticket.findUnique({ where: { id: BigInt(pid) }, select: { trip_id: true } });
        if (t) ids.add(Number(t.trip_id));
      } else if (/(^|\/)cancellations\/:id/.test(path)) {
        const c = await this.db.seatCancellation.findUnique({ where: { id: BigInt(pid) }, select: { trip_id: true } });
        if (c) ids.add(Number(c.trip_id));
      } else if (/(^|\/)pickups\/:id/.test(path)) {
        return null; // gán lại khách Rước liền có thể dọn ghế ở chuyến cũ không nằm trong request
      }
    }
    return ids.size ? [...ids] : null;
  }

  /** Báo mọi instance (kể cả chính mình, qua LISTEN). NOTIFY lỗi thì phát cục bộ để máy nối vào instance này vẫn nhận được. */
  async notifyFor(req: Req) {
    let payload = '*';
    try {
      payload = (await this.tripsOf(req))?.join(',') || '*';
      await this.db.$executeRaw`SELECT pg_notify(${CHANNEL}, ${payload})`;
    } catch {
      this.emit(payload);
    }
  }

  private async listen() {
    if (this.closed) return;
    const url = new URL(process.env.DATABASE_URL ?? '');
    url.searchParams.delete('schema'); // tham số của Prisma, pg không hiểu
    const client = new Client({ connectionString: url.toString() });
    const retry = () => {
      if (this.closed || this.timer) return;
      this.client = null;
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.listen();
      }, RECONNECT_MS);
    };
    client.on('notification', (m) => this.emit(m.payload ?? '*'));
    client.on('error', (e) => {
      this.log.warn(`LISTEN lỗi: ${e.message}`);
      void client.end().catch(() => undefined);
      retry();
    });
    client.on('end', retry);
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
      this.client = client;
      this.emit('*'); // vừa nối lại: các máy tải bù phần đã lỡ
    } catch (e) {
      this.log.warn(`Không nối được LISTEN: ${(e as Error).message}`);
      void client.end().catch(() => undefined);
      retry();
    }
  }
}

/** Gắn vào controller có request ghi đổi ghế / phơi: GET bỏ qua, ghi thành công thì NOTIFY. */
@Injectable()
export class NotifyChangeInterceptor implements NestInterceptor {
  constructor(private readonly rt: RealtimeService) {}
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Req>();
    return next.handle().pipe(tap(() => req.method !== 'GET' && void this.rt.notifyFor(req)));
  }
}
