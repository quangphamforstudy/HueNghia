import { describe, expect, it } from 'vitest';
import { guestsOfSeats, legDay, phoneExtraError, settleLeg } from './transship-rules';
import type { LegRow, LegStatus } from './transship-rules';

const at = (s: string) => new Date(s);
const none: LegRow = { status: 'waiting', driver_id: null, started_at: null, completed_at: null };
const driven: LegRow = { ...none, driver_id: 1n };
const now = at('2026-10-30T01:00:00Z');

describe('settleLeg (TC-11, TC-19, TC-21)', () => {
  it('chặng đón: chưa tài xế → waiting; có tài xế chưa bán → enroute; đã bán → done', () => {
    expect(settleLeg('pickup', none, true, now).status).toBe('waiting');
    expect(settleLeg('pickup', driven, false, now).status).toBe('enroute');
    expect(settleLeg('pickup', driven, true, now).status).toBe('done');
  });
  it('chặng trả done ngay khi có tài xế, không có started_at', () => {
    const r = settleLeg('dropoff', driven, false, now);
    expect(r.status).toBe('done');
    expect(r.started_at).toBeNull();
  });
  it('giữ nguyên completed_at khi đã có', () => {
    const keep = at('2026-10-29T01:00:00Z');
    expect(settleLeg('pickup', { ...driven, completed_at: keep }, true, now).completed_at).toBe(keep);
  });
});

describe('legDay (TC-13)', () => {
  const base = { ticketId: 1n as bigint | null, pickupDate: '', tripDate: '2026-10-30', departHHMM: '07:30', hasDropoffAddress: true, status: 'waiting' as LegStatus, completedAt: null as Date | null };
  it('ngày chặng đón = ngày phơi, phơi 00:30 lùi 1 ngày, chặng trả luôn theo ngày phơi', () => {
    expect(legDay('pickup', base)).toBe('2026-10-30');
    expect(legDay('pickup', { ...base, departHHMM: '00:30' })).toBe('2026-10-29');
    expect(legDay('dropoff', { ...base, departHHMM: '00:30' })).toBe('2026-10-30');
    expect(legDay('dropoff', { ...base, hasDropoffAddress: false })).toBe('');
  });
  it('khách chờ theo pickup_date; chặng đón done theo ngày completed_at giờ VN', () => {
    expect(legDay('pickup', { ...base, ticketId: null, pickupDate: '2026-10-31' })).toBe('2026-10-31');
    expect(legDay('pickup', { ...base, status: 'done', completedAt: at('2026-10-30T18:00:00Z') })).toBe('2026-10-31');
  });
});

describe('khác', () => {
  it('số khách: ghế đôi ×2', () => expect(guestsOfSeats(2, true)).toBe(4));
  it('SĐT phụ chỉ thêm', () => {
    expect(phoneExtraError(['1'], ['1', '2'])).toBeNull();
    expect(phoneExtraError(['1'], ['2'])).not.toBeNull();
  });
});
