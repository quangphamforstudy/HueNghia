import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookingTrip, Ticket } from '@/entities/ticket';
import { maskPhone, printRoadsideTickets, printTickets, printTransshipTickets, roadsideSheetOf } from './print';

describe('vé xe khách in ra', () => {
  afterEach(() => vi.unstubAllGlobals());

  const printed = (plate: string) => {
    let html = '';
    vi.stubGlobal('window', { open: () => ({ document: { write: (h: string) => (html += h), close: () => undefined } }) });
    const trip = { routeLabel: 'Sài Gòn - Long Xuyên', name: '', departTime: '07:30', plate } as unknown as BookingTrip;
    const ticket = {
      ticketNo: 'SGCD-0001',
      customerName: 'Khách A',
      phone: '0327234145',
      firstStop: 'BX Miền Đông',
      lastStop: 'BX Long Xuyên',
      unitPrice: 280000,
    } as unknown as Ticket;
    printTickets(trip, [{ seatCode: 'A1', ticket }]);
    return html;
  };

  it('biển số in trong ô nổi bật riêng (không còn là dòng nhỏ); phơi chưa chỉ định xe thì in "—"', () => {
    expect(printed('67B-012.34')).toMatch(/class="plate-box"><div class="plate-label">BIỂN SỐ XE<\/div><div class="plate-val">67B-012\.34</);
    expect(printed('')).toMatch(/class="plate-val">—</);
    expect(printed('67B-012.34')).not.toContain('Biển số xe:');
  });

  it('vé có nhiều SĐT: in đủ số chính + số phụ (che 4 số giữa), mỗi số một dòng, bỏ trùng', () => {
    let html = '';
    vi.stubGlobal('window', { open: () => ({ document: { write: (h: string) => (html += h), close: () => undefined } }) });
    const trip = { routeLabel: 'Sài Gòn - Long Xuyên', name: '', departTime: '07:30', plate: '67B-012.34' } as unknown as BookingTrip;
    const t = {
      ticketNo: 'SGCD-0001',
      customerName: 'Khách A',
      phone: '0327234145',
      phoneExtra: ['0911222333', '0327234145'],
      firstStop: 'BX Miền Đông',
      lastStop: 'BX Long Xuyên',
      unitPrice: 280000,
    } as unknown as Ticket;
    printTickets(trip, [{ seatCode: 'A1', ticket: t }]);
    expect(html.match(/032\*\*\*\*145/g)).toHaveLength(1);
    expect(html).toContain('<span class="kv-label">SĐT phụ:</span><span class="kv-val">091****333</span>');
    expect(html).not.toContain('0327234145');
  });

  it('vé trung chuyển chặng đón in đủ mọi SĐT không che', () => {
    let html = '';
    vi.stubGlobal('window', { open: () => ({ document: { write: (h: string) => (html += h), close: () => undefined } }) });
    printTransshipTickets([
      { leg: 'pickup', ticketNo: 'SGCD-1', customerName: 'A', phone: '0327234145', phoneExtra: ['0911222333'], route: 'R', time: '07:30', guestCount: 1, address: 'X' },
    ]);
    expect(html).toContain('0327234145');
    expect(html).toContain('0911222333');
  });

  it('in đủ 2 số tổng đài theo chiều đi, bỏ số cũ', () => {
    const html = printed('67B-012.34');
    expect(html).toContain('<div class="hotline-route">Tuyến Sài Gòn – Bình Dương đi An Giang</div><div class="hotline-phone">1900 636 497</div>');
    expect(html).toContain('<div class="hotline-route">Tuyến An Giang đi Sài Gòn – Bình Dương</div><div class="hotline-phone">1900 636 599</div>');
    expect(html).not.toContain('SG + BD');
    expect(html).not.toContain('1900 63 64 99');
  });
});

describe('vé xe khách: điểm trung chuyển + baga', () => {
  afterEach(() => vi.unstubAllGlobals());
  const printedWith = (extra: Record<string, unknown>) => {
    let html = '';
    vi.stubGlobal('window', { open: () => ({ document: { write: (h: string) => (html += h), close: () => undefined } }) });
    const trip = { routeLabel: 'SG - LX', name: '', departTime: '07:30', plate: '67B-012.34' } as unknown as BookingTrip;
    const ticket = {
      ticketNo: 'SGCD-0002',
      customerName: 'A',
      phone: '0327234145',
      firstStop: 'BX MĐ',
      lastStop: 'BX LX',
      unitPrice: 280000,
      guestType: 'Khách trạm',
      ...extra,
    } as unknown as Ticket;
    printTickets(trip, [{ seatCode: 'A1', ticket }]);
    return html;
  };
  it('khách Trung chuyển: in Trung chuyển đi / đến; khách trạm thì không', () => {
    const tc = printedWith({ guestType: 'Trung chuyển', pickupAddress: 'Ngã tư Thủ Đức', dropoffAddress: 'Chợ Long Xuyên' });
    expect(tc).toMatch(/Trung chuyển đi:<\/span><span class="kv-val">Ngã tư Thủ Đức</);
    expect(tc).toMatch(/Trung chuyển đến:<\/span><span class="kv-val">Chợ Long Xuyên</);
    expect(printedWith({ pickupAddress: 'Ngã tư Thủ Đức' })).not.toContain('Trung chuyển đi:');
  });
  it('có baga: in dòng Baga (kèm ghi chú nếu có); không baga thì không in', () => {
    expect(printedWith({ hasLuggage: true, luggageNote: '2 thùng' })).toMatch(/Baga:<\/span><span class="kv-val">2 thùng</);
    expect(printedWith({ hasLuggage: true, luggageNote: '' })).toMatch(/Baga:<\/span><span class="kv-val">Có</);
    expect(printedWith({ hasLuggage: false })).not.toContain('Baga:');
  });
});

describe('che số điện thoại khi in', () => {
  it('giữ 3 số đầu + 3 số cuối, che 4 số giữa; số ngắn giữ nguyên', () => {
    expect(maskPhone('0327234145')).toBe('032****145');
    expect(maskPhone(' 0327234145 ')).toBe('032****145');
    expect(maskPhone('12345')).toBe('12345');
    expect(maskPhone('')).toBe('');
  });
});

describe('vé trung chuyển in ra', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('vé chặng đón (Rước liền / Trung chuyển đón) in ĐỦ SĐT; vé chặng trả vẫn che 4 số giữa', () => {
    let html = '';
    vi.stubGlobal('window', { open: () => ({ document: { write: (h: string) => (html += h), close: () => undefined } }) });
    const base = {
      ticketNo: 'SGCD-0001',
      customerName: 'Khách A',
      phone: '0327234145',
      phoneExtra: [],
      route: 'Sài Gòn - Long Xuyên',
      time: '07:30',
      guestCount: 2,
      address: '12 Lê Lợi',
    };
    expect(
      printTransshipTickets([
        { ...base, leg: 'pickup' },
        { ...base, leg: 'dropoff' },
      ]),
    ).toBe(true);
    expect(html.match(/0327234145/g)).toHaveLength(1);
    expect(html.match(/032\*\*\*\*145/g)).toHaveLength(1);
    expect(html).toContain('ĐÓN KHÁCH');
    expect(html).toContain('TRẢ KHÁCH');
    expect(html.match(/1900 636 497/g)).toHaveLength(2); // mỗi tờ vé trung chuyển cũng in đủ 2 số tổng đài
    expect(html.match(/1900 636 599/g)).toHaveLength(2);
    expect(html.indexOf('0327234145')).toBeLessThan(html.indexOf('032****145')); // tờ đón in trước tờ trả
  });

  it('vé rước đường: y mẫu vé trung chuyển chặng đón, chỉ khác tên vé; mỗi vé một tờ; số khách = số ghế (ghế đôi ×2)', () => {
    let html = '';
    vi.stubGlobal('window', { open: () => ({ document: { write: (h: string) => (html += h), close: () => undefined } }) });
    const trip = { name: 'Bến xe Miền Đông - Bến xe Long Xuyên', departTime: '07:30' };
    const t = {
      ticketNo: 'SGCD-0005',
      customerName: 'Lê Thị Thu',
      phone: '0934567890',
      phoneExtra: ['0911222333'],
      pickupAddress: 'Ngã ba Lộ Tẻ',
      isDoubleSeat: false,
      seatCodes: ['B1', 'B2'],
    };
    const sheet = roadsideSheetOf(trip, t as never);
    expect(sheet).toEqual({
      ticketNo: 'SGCD-0005',
      customerName: 'Lê Thị Thu',
      phone: '0934567890',
      phoneExtra: ['0911222333'],
      route: 'Bến xe Miền Đông - Bến xe Long Xuyên',
      time: '07:30',
      guestCount: 2,
      address: 'Ngã ba Lộ Tẻ',
    });
    expect(roadsideSheetOf(trip, { ...t, isDoubleSeat: true } as never, 1).guestCount).toBe(2);
    expect(printRoadsideTickets([])).toBe(false);
    expect(printRoadsideTickets([sheet, { ...sheet, ticketNo: 'SGCD-0006' }])).toBe(true);
    expect(html.match(/VÉ RƯỚC ĐƯỜNG/g)).toHaveLength(2);
    expect(html).not.toContain('VÉ TRUNG CHUYỂN');
    expect(html).toContain('ĐÓN KHÁCH');
    expect(html).toContain('0934567890'); // SĐT in đủ như chặng đón
    expect(html).toContain('Ngã ba Lộ Tẻ');
    expect(html).toContain('2 khách');
    expect(html.match(/1900 636 497/g)).toHaveLength(2);
  });
});

describe('vé xe khách: mã QR lên xe', () => {
  afterEach(() => vi.unstubAllGlobals());
  const printedQr = (qrText: string | null | undefined) => {
    let html = '';
    vi.stubGlobal('window', { open: () => ({ document: { write: (h: string) => (html += h), close: () => undefined } }) });
    const trip = { routeLabel: 'Sài Gòn - Long Xuyên', name: '', departTime: '07:30', plate: '' } as unknown as BookingTrip;
    const ticket = { ticketNo: 'SGCD-0001', customerName: 'Khách A', phone: '', firstStop: '', lastStop: '', unitPrice: 1 } as unknown as Ticket;
    printTickets(trip, [{ seatCode: 'A1', ticket, qrText }]);
    return html;
  };
  it('có qr_text → vẽ mã QR thật (svg) thay ô giữ chỗ', () => {
    const html = printedQr('HN1|{"t":"SGCD-0001","s":"A1","n":"Khách A"}|0123456789abcdef');
    expect(html).toContain('class="qr-img qr-real"><svg');
    expect(html).not.toContain('<div class="qr-img">QR</div>');
  });
  it('chưa có qr_text → ô giữ chỗ như cũ', () => {
    expect(printedQr(null)).toContain('<div class="qr-img">QR</div>');
    expect(printedQr(undefined)).not.toContain('<svg');
  });
});
