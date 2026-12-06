/**
 * Realtime sơ đồ ghế (SSE) theo từng chuyến: GET /api/trips/:id/events.
 * Sau mỗi giao dịch ghi thành công (đặt, bán, sửa, hủy, chuyển, giữ / nhả ghế, hủy phơi, kết phơi) backend phát `change` kèm danh sách
 * chuyến bị ảnh hưởng; máy nào đang mở chuyến đó nhận tín hiệu rồi tải lại sơ đồ ghế.
 * DB + khóa dòng ghế (B19) vẫn là nguồn sự thật — sự kiện chỉ là tín hiệu, mất tín hiệu thì không sai dữ liệu (409 SEAT_TAKEN / SEAT_HELD vẫn chặn).
 * Nhiều instance API: tín hiệu đi qua Postgres LISTEN/NOTIFY (kênh `seat_change`, payload = id chuyến cách nhau dấu phẩy, `*` = mọi chuyến)
 * nên instance nào nhận request ghi, MỌI instance đều đẩy sự kiện cho các máy nối SSE của mình. Mất kết nối LISTEN thì tự nối lại.
 */
import { CallHandler, Controller, ExecutionContext, Injectable, Logger, MessageEvent, NestInterceptor, OnModuleDestroy, OnModuleInit, Param, Req, Sse } from '@nestjs/common';
import type { Request } from 'express';
import { Client } from 'pg';
import { Observable, Subject, filter, finalize, interval, map, merge, of, tap } from 'rxjs';
import { ApiError } from '../common/api-error';
import { AnyStaff, Public } from '../common/auth';
import { IdPipe } from '../common/id.pipe';
import { HEARTBEAT_MS, RealtimeService, hello } from '../common/realtime';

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

const publicOpen = new Map<string, number>(); // số luồng SSE công khai đang mở theo IP
const MAX_PUBLIC_STREAMS = 5;

/**
 * GET /public/trips/:id/events — luồng SSE CÔNG KHAI cho trang chọn ghế của khách (không cần đăng nhập, C32/R2): chỉ báo "sơ đồ ghế chuyến này vừa đổi",
 * khách tự tải lại GET /public/trips/:id/seats. Không mang dữ liệu nào khác. Mỗi IP tối đa 5 luồng cùng lúc.
 */
@Controller('public/trips')
export class PublicEventsController {
  constructor(private readonly rt: RealtimeService) {}

  @Public() @Sse(':id/events')
  events(@Param('id', new IdPipe(Number.MAX_SAFE_INTEGER)) id: number, @Req() req: Request): Observable<MessageEvent> {
    const ip = req.ip ?? '?';
    if ((publicOpen.get(ip) ?? 0) >= MAX_PUBLIC_STREAMS) throw new ApiError(429, 'RATE_LIMITED', 'Quá nhiều kết nối theo dõi ghế từ địa chỉ của bạn.');
    publicOpen.set(ip, (publicOpen.get(ip) ?? 0) + 1);
    const changes = this.rt.changes.pipe(
      filter((c) => c.trips === null || c.trips.includes(id)),
      map((): MessageEvent => ({ type: 'change', data: { trip_id: id } })),
    );
    return merge(hello(), changes, interval(HEARTBEAT_MS).pipe(map((): MessageEvent => ({ type: 'ping', data: '' })))).pipe(
      finalize(() => {
        const n = (publicOpen.get(ip) ?? 1) - 1;
        if (n <= 0) publicOpen.delete(ip);
        else publicOpen.set(ip, n);
      }),
    );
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
