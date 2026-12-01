/**
 * Realtime sơ đồ ghế (SSE) theo từng chuyến: GET /api/trips/:id/events.
 * Sau mỗi giao dịch ghi thành công (đặt, bán, sửa, hủy, chuyển, giữ / nhả ghế, hủy phơi, kết phơi) backend phát `change` kèm danh sách
 * chuyến bị ảnh hưởng; máy nào đang mở chuyến đó nhận tín hiệu rồi tải lại sơ đồ ghế.
 * DB + khóa dòng ghế (B19) vẫn là nguồn sự thật — sự kiện chỉ là tín hiệu, mất tín hiệu thì không sai dữ liệu (409 SEAT_TAKEN / SEAT_HELD vẫn chặn).
 * Nhiều instance API: tín hiệu đi qua Postgres LISTEN/NOTIFY (kênh `seat_change`, payload = id chuyến cách nhau dấu phẩy, `*` = mọi chuyến)
 * nên instance nào nhận request ghi, MỌI instance đều đẩy sự kiện cho các máy nối SSE của mình. Mất kết nối LISTEN thì tự nối lại.
 */
import { CallHandler, Controller, ExecutionContext, Injectable, Logger, MessageEvent, NestInterceptor, OnModuleDestroy, OnModuleInit, Param, Sse } from '@nestjs/common';
import { Client } from 'pg';
import { Observable, Subject, filter, interval, map, merge, of, tap } from 'rxjs';
import { AnyStaff } from '../common/auth';
import { IdPipe } from '../common/id.pipe';
import { PrismaService } from '../prisma.service';

const CHANNEL = 'seat_change';
const HEARTBEAT_MS = 15_000; // giữ kết nối qua nginx / proxy (mặc định ngắt sau 60 giây im lặng)
// Gửi ngay một `ping` khi nối: proxy / CDN thường giữ header đến khi có byte đầu tiên, nên không có thì máy khách chỉ nhận `open` sau một nhịp heartbeat.
const hello = (): Observable<MessageEvent> => of({ type: 'ping', data: '' });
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

@Controller('trips')
@AnyStaff()
export class RealtimeController {
  constructor(private readonly rt: RealtimeService) {}

  // GET /trips/:id/events — luồng SSE của một chuyến (cookie phiên như mọi API). Sự kiện `change` = sơ đồ ghế chuyến này vừa đổi; `ping` giữ kết nối.
  @Sse(':id/events')
  events(@Param('id', new IdPipe(Number.MAX_SAFE_INTEGER)) id: number): Observable<MessageEvent> {
    const changes = this.rt.changes.pipe(
      filter((c) => c.trips === null || c.trips.includes(id)),
      map((c): MessageEvent => ({ type: 'change', data: { trip_id: id, trip_ids: c.trips } })),
    );
    return merge(hello(), changes, interval(HEARTBEAT_MS).pipe(map((): MessageEvent => ({ type: 'ping', data: '' }))));
  }
}

/**
 * GET /events — MỘT luồng SSE cho cả trang (thay vì mở một luồng mỗi phơi: trình duyệt chỉ cho ~6 kết nối HTTP/1.1 mỗi origin).
 * Sự kiện `change` mang `trip_ids` (mảng id phơi bị ảnh hưởng, null = không rõ / mọi phơi): máy nào cũng tải lại dữ liệu đang mở
 * (danh sách phơi, sơ đồ ghế, trung chuyển, kết phơi...). Phơi mới tạo / hủy / khởi hành cũng phát tại đây.
 */
@Controller()
@AnyStaff()
export class EventsController {
  constructor(private readonly rt: RealtimeService) {}

  @Sse('events')
  events(): Observable<MessageEvent> {
    const changes = this.rt.changes.pipe(map((c): MessageEvent => ({ type: 'change', data: { trip_ids: c.trips } })));
    return merge(hello(), changes, interval(HEARTBEAT_MS).pipe(map((): MessageEvent => ({ type: 'ping', data: '' }))));
  }
}
