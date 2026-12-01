import { describe, expect, it } from 'vitest';
import { buildQr, parseQr, QR_PREFIX } from './ticket-qr';

const t = { ticketNo: 'SGCD-0012', seat: 'A5', name: 'Nguyễn Văn A', phone: '0901234567', route: 'Sài Gòn - Long Xuyên', date: '2026-11-12', time: '05:30', plate: '51B-123.45',
  firstStop: 'Bến xe Miền Đông', lastStop: 'Bến xe Long Xuyên', guestType: 'Khách trạm', pickupAddress: 'x', dropoffAddress: 'y', luggage: null, unitPrice: 280000 };

describe('ticket-qr', () => {
  it('build → parse khớp thông tin in trên vé, SĐT được che', () => {
    const q = buildQr(t);
    expect(q.startsWith(`${QR_PREFIX}|`)).toBe(true);
    expect(parseQr(q)).toEqual({ ticketNo: 'SGCD-0012', seat: 'A5', name: 'Nguyễn Văn A', phone: '090****567', route: 'Sài Gòn - Long Xuyên', date: '2026-11-12', time: '05:30', plate: '51B-123.45',
      firstStop: 'Bến xe Miền Đông', lastStop: 'Bến xe Long Xuyên', guestType: 'Khách trạm', unitPrice: 280000 });
  });
  it('khách Trung chuyển mới có địa chỉ đón / trả; baga có khi có ghi chú', () => {
    const p = parseQr(buildQr({ ...t, guestType: 'Trung chuyển', pickupAddress: '12 Lê Lợi', dropoffAddress: '5 Hai Bà Trưng', luggage: 'Có' }))!;
    expect([p.pickupAddress, p.dropoffAddress, p.luggage]).toEqual(['12 Lê Lợi', '5 Hai Bà Trưng', 'Có']);
  });
  it('sửa chữ hay chữ ký → null; tên có dấu | vẫn đúng', () => {
    const q = buildQr(t);
    expect(parseQr(q.replace('A5', 'A6'))).toBeNull();
    expect(parseQr(q.slice(0, -1) + (q.endsWith('0') ? '1' : '0'))).toBeNull();
    expect(parseQr('rác')).toBeNull();
    expect(parseQr(buildQr({ ...t, name: 'a|b' }))?.name).toBe('a|b');
  });
  it('khác secret → null', () => {
    const q = buildQr(t);
    process.env.QR_SECRET = 'khac';
    expect(parseQr(q)).toBeNull();
    delete process.env.QR_SECRET;
  });
});
