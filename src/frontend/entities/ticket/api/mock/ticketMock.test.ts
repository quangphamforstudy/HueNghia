import { describe, expect, it } from 'vitest';
import { mockTripCrew } from '@/shared/api';
import { handleTicketMock } from './ticketMock';

type Row = Record<string, unknown>;
const call = (path: string, method = 'GET', body?: unknown) => handleTicketMock(path, method, body) as Row;
const map = (tripId: number) => call(`/booking/trips/${tripId}/seat-map`) as { seats: Row[]; tickets: Row[]; cancellations: Row[] };
const info = {
  customer_name: 'Khách test',
  phone: '0900000001',
  phone_extra: [],
  guest_type: 'Khách trạm',
  from_station_id: 2,
  to_station_id: 5,
  first_stop: 'Bến xe Miền Đông',
  last_stop: 'Bến xe Long Xuyên',
  pickup_address: null,
  dropoff_address: null,
  has_luggage: false,
  luggage_note: null,
  note: null,
  agent_id: null,
};

describe('kho giả đặt vé (luồng chính ERD_DatVe)', () => {
  it('đặt vé 2 ghế có cọc → mỗi ghế một vé cùng nhóm, cọc chia đều; bán 1 vé không phải tách', () => {
    const r = call('/booking/tickets', 'POST', {
      trip_id: 1,
      seat_codes: ['A10', 'A11'],
      ...info,
      unit_price: 270000,
      is_double_seat: false,
      zero_price_reason: null,
      deposit: { amount: 100000, method: 'Tiền mặt' },
    });
    const id = Number(r.ticket_id);
    const made = r.tickets as Array<{ ticket_id: number; ticket_no: string; seat_codes: string[] }>;
    expect(made.map((x) => x.seat_codes)).toEqual([['A10'], ['A11']]);
    const second = made[1];
    const sold = call(`/booking/tickets/${second.ticket_id}/sell`, 'POST', { seat_codes: ['A11'], payment_method: 'Chuyển khoản', edit: null });
    expect(sold.ticket_no).toBe(second.ticket_no);
    const m = map(1);
    const src = m.tickets.find((t) => t.ticket_id === id) as Row;
    const other = m.tickets.find((t) => t.ticket_id === second.ticket_id) as Row;
    expect(src).toMatchObject({ status: 'hold', seat_codes: ['A10'], paid_amount: 50000, group_ticket_id: id, deposit_method: 'Tiền mặt' });
    expect(other).toMatchObject({ status: 'sold', seat_codes: ['A11'], paid_amount: 270000, group_ticket_id: id });
  });

  it('dữ liệu mẫu: vé nhóm A2, A3, A6 là ba vé riêng cùng nhóm', () => {
    const t = (code: string) => map(1).tickets.find((x) => (x.seat_codes as string[]).includes(code)) as Row;
    const [a2, a3, a6] = [t('A2'), t('A3'), t('A6')];
    expect(new Set([a2.ticket_id, a3.ticket_id, a6.ticket_id]).size).toBe(3);
    expect(a2.seat_codes).toEqual(['A2']);
    expect(a3.seat_codes).toEqual(['A3']);
    expect([a3.group_ticket_id, a6.group_ticket_id]).toEqual([a2.ticket_id, a2.ticket_id]);
  });

  it('ghế vừa có người đặt → 409 SEAT_TAKEN (B19); vé sold không sửa được (quyết định 20)', () => {
    expect(() => call('/booking/tickets', 'POST', { trip_id: 1, seat_codes: ['A1'], ...info, unit_price: 1, deposit: null })).toThrow(/vừa có người đặt/);
    const soldId = (map(1).tickets.find((t) => t.status === 'sold') as Row).ticket_id;
    expect(() => call(`/booking/tickets/${soldId}`, 'PATCH', { ...info, unit_price: 1, deposit_amount: 0 })).toThrow(/chỉ xem/);
  });

  it('phơi đã khởi hành chưa Re-open → khoá ghi vé (B12)', () => {
    expect(() => call('/booking/tickets', 'POST', { trip_id: 3, seat_codes: ['A5'], ...info, unit_price: 1, deposit: null })).toThrow(/khởi hành/);
  });

  it('hủy hẳn vé có cọc + hoàn tiền, rồi đặt lại vé hủy (mã mới); đặt lại rồi thì rời danh sách, lần 2 bị chặn', () => {
    const r = call('/booking/tickets', 'POST', {
      trip_id: 1,
      seat_codes: ['B10'],
      ...info,
      unit_price: 270000,
      deposit: { amount: 50000, method: 'Tiền mặt' },
    });
    call('/booking/trips/1/cancel-seats', 'POST', { seat_codes: ['B10'], reason: 'Khách báo hủy', refund: { amount: 50000, method: 'Tiền mặt' } });
    const m = map(1);
    expect(m.tickets.some((t) => t.ticket_id === r.ticket_id)).toBe(false);
    const c = m.cancellations.find((x) => x.seat_code === 'B10') as Row;
    expect(c).toMatchObject({ prev_status: 'hold', refund_amount: 50000 });
    const a = call(`/booking/cancellations/${c.cancellation_id}/restore`, 'POST', { to_trip_id: 1, to_seat_code: 'B11' });
    expect(a.ticket_no).not.toBe(r.ticket_no);
    expect(map(1).cancellations.find((x) => x.cancellation_id === c.cancellation_id)).toMatchObject({ restored_ticket_no: a.ticket_no });
    expect(() => call(`/booking/cancellations/${c.cancellation_id}/restore`, 'POST', { to_trip_id: 2, to_seat_code: 'A1' })).toThrow(/đã đặt lại/);
  });

  it('lịch sử: mỗi vé còn hiệu lực 1 dòng, tìm tên bỏ dấu, vé hold không có người bán; vé hủy chỉ ở Ghế hủy (B33, B34, C22)', () => {
    const page = (q: string) => call(`/booking/history?${q}`) as { items: Row[]; total: number };
    const long = page('q=nguyen van long&page=1&page_size=50');
    expect(long.total).toBe(2);
    expect(new Set(long.items.map((r) => r.ticket_id)).size).toBe(2);
    const hold = page('q=0987654321&page=1&page_size=50').items[0];
    expect(hold).toMatchObject({ status: 'hold', sold_by_name: null, seat_codes: ['A5'] });
    expect(page('q=Lý Gia Hân&page=1&page_size=50').total).toBe(0);
    const gone = call('/booking/history/cancellations?q=ly gia han&page=1&page_size=50') as { items: Row[] };
    expect(gone.items[0]).toMatchObject({ seat_code: 'A9', reason: 'Khách đổi ngày đi', trip_id: 1 });
    expect(page('hour=evening&page=1&page_size=50').items.every((r) => String(r.depart_time) >= '18:00')).toBe(true);
    expect(page('page=1&page_size=2').items).toHaveLength(2);
  });

  it('chuyển vé sold sang phơi khác không cần lý do (C7 sửa); vé mới mang đủ tiền đã thu', () => {
    const r = call('/booking/tickets/sell', 'POST', { trip_id: 1, seat_codes: ['B12'], ...info, unit_price: 270000, payment_method: 'Tiền mặt' });
    call('/booking/trips/1/transfer', 'POST', { seat_codes: ['B12'], to_trip_id: 2, to_seat_codes: ['A2'] });
    const moved = map(2).tickets.find((t) => (t.seat_codes as string[]).includes('A2')) as Row;
    expect(moved).toMatchObject({ status: 'sold', paid_amount: 270000 });
    expect(moved.ticket_no).not.toBe(r.ticket_no);
  });

  it('lịch sử vé (v_ticket_timeline, B33): Đặt → Hủy ghế → Đặt lại vé hủy nối thành một chuỗi, version_no tăng theo từng vé', () => {
    const r = call('/booking/tickets', 'POST', {
      trip_id: 6,
      seat_codes: ['A1'],
      ...info,
      unit_price: 270000,
      is_double_seat: false,
      zero_price_reason: null,
      deposit: null,
    });
    const id = Number(r.ticket_id);
    call(`/booking/tickets/${id}`, 'PATCH', {
      ...info,
      note: 'Gọi trước 30 phút',
      unit_price: 270000,
      is_double_seat: false,
      zero_price_reason: null,
      deposit_amount: 0,
      deposit_method: 'Tiền mặt',
    });
    call('/booking/trips/6/cancel-seats', 'POST', { seat_codes: ['A1'], reason: 'Khách bận', refund: null });
    const c = map(6).cancellations.find((x) => x.ticket_id === id) as Row;
    const again = call(`/booking/cancellations/${c.cancellation_id}/restore`, 'POST', { to_trip_id: 6, to_seat_code: 'A2' });
    const tl = handleTicketMock(`/booking/tickets/${again.ticket_id}/timeline`, 'GET', undefined) as Row[];
    expect(tl.map((x) => [x.ticket_id, x.event_type, x.version_no, x.status])).toEqual([
      [id, 'book', 1, 'hold'],
      [id, 'edit', 2, 'hold'],
      [id, 'cancel_seat', 3, 'cancelled'],
      [again.ticket_id, 'restore', 1, 'hold'],
    ]);
    expect(tl[1].changed_fields).toBe('note');
    expect(tl[2]).toMatchObject({ reason: 'Khách bận', seat_codes: [] });
  });
});

describe('kho giả Đặt vé: xe / tài xế của phơi (Chỉ định xe)', () => {
  const tripsOf = (date: string) => handleTicketMock(`/booking/trips?date=${date}`, 'GET', undefined) as Row[];
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  it('phơi trả vehicle_id / driver_id / helper_id kèm biển số, tên (để form Chỉ định xe điền sẵn và nút Bán vé không khóa nhầm)', () => {
    expect(tripsOf(today()).find((t) => t.id === 1)).toMatchObject({
      vehicle_id: 1,
      driver_id: 101,
      helper_id: 201,
      plate: '67B-012.34',
      driver_name: 'Lê Văn Cường',
      helper_name: 'Đặng Quốc Em',
    });
    expect(tripsOf(today()).find((t) => t.id === 2)).toMatchObject({ vehicle_id: null, driver_id: null, plate: null });
  });

  it('kho giả Phơi xe lưu Chỉ định xe (mockTripCrew) → phơi ở Đặt vé đổi theo', () => {
    mockTripCrew.set(2, { vehicle_id: 4, driver_id: 104, helper_id: null });
    expect(tripsOf(today()).find((t) => t.id === 2)).toMatchObject({
      vehicle_id: 4,
      driver_id: 104,
      helper_id: null,
      plate: '67B-111.22',
      driver_name: 'Đỗ Quang Huy',
      helper_name: null,
    });
    mockTripCrew.delete(2);
  });
});

describe('kho giả: chuyển vé vào chặng trống của ghế đã có vé (nối tuyến)', () => {
  it('ghế đích có vé chặng khác → nhận được; ghế đích có vé trùng chặng → 409 SEAT_TAKEN', () => {
    const stops = (call('/booking/trips/1/seat-map') as unknown as { route_stops: Row[] }).route_stops.map((r) => Number(r.station_id));
    const at = (name: string, code: string, from: number, to: number) =>
      call('/booking/tickets', 'POST', { trip_id: 1, seat_codes: [code], ...info, customer_name: name, from_station_id: stops[from], to_station_id: stops[to], unit_price: 100000, deposit: null });
    const mover = at('Khách chuyển', 'B6', 0, 1); // chặng 0 → 1
    at('Khách đích', 'B7', 1, 3); // ghế B7 đã có vé chặng 1 → 3: chặng 0 → 1 còn trống
    at('Khách trùng', 'B8', 0, 2); // ghế B8 có vé chặng 0 → 2: trùng chặng của vé chuyển
    expect(() => call('/booking/trips/1/transfer', 'POST', { seat_codes: ['B6'], to_trip_id: 1, to_seat_codes: ['B8'], scope: 'ticket' })).toThrow(/vừa có người đặt/);
    call('/booking/trips/1/transfer', 'POST', { seat_codes: ['B6'], to_trip_id: 1, to_seat_codes: ['B7'], scope: 'ticket' });
    const c2 = (map(1).seats.find((s) => s.seat_code === 'B7') as Row).tickets as Array<{ ticket_id: number }>;
    expect(c2).toHaveLength(2);
    const names = map(1).tickets.filter((t) => (t.seat_codes as string[]).includes('B7')).map((t) => t.customer_name);
    expect(names.sort()).toEqual(['Khách chuyển', 'Khách đích']);
    expect((map(1).seats.find((s) => s.seat_code === 'B6') as Row).ticket_id).toBeNull();
    expect(Number(mover.ticket_id)).toBeGreaterThan(0);
  });
});
