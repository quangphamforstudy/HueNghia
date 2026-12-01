import { describe, expect, it } from 'vitest';
import { mockTripCrew } from '@/shared/api';
import { handleTripMock } from './tripMock';

type Row = Record<string, unknown>;
const trips = () => handleTripMock('/admin/trips', 'GET', undefined) as Row[];
const byId = (id: number) => trips().find((t) => t.id === id) as Row;

describe('kho giả Phơi xe', () => {
  it('hủy: phơi còn vé bị chặn, phơi trống + có lý do thì hủy được', () => {
    expect(() => handleTripMock('/admin/trips/1/cancel', 'POST', { cancel_reason_id: 1 })).toThrow(/vé/);
    handleTripMock('/admin/trips/2/cancel', 'POST', { cancel_reason_id: 1, cancel_note: 'x' });
    expect(byId(2)).toMatchObject({ status: 'cancelled', cancel_reason_id: 1 });
  });

  it('re-open: không sửa phơi, chỉ đổi xe / tài xế', () => {
    expect(() => handleTripMock('/admin/trips/4', 'PATCH', { name: 'Y' })).toThrow(/không sửa/);
    handleTripMock('/admin/trips/4/crew', 'PATCH', { vehicle_id: 2, driver_id: 102, helper_id: null });
    expect(byId(4)).toMatchObject({ vehicle_id: 2, driver_id: 102 });
    expect(mockTripCrew.get(4)).toEqual({ vehicle_id: 2, driver_id: 102, helper_id: null }); // kho giả Đặt vé đọc lại
  });

  it('tạo hàng loạt từ phơi mẫu: bỏ qua mẫu + ngày đã có', () => {
    const r = handleTripMock('/admin/trip-templates/generate', 'POST', { template_ids: [1, 3], from_date: '2030-01-01', to_date: '2030-01-02' });
    expect(r).toEqual({ created: 4, skipped: 0 });
    expect(handleTripMock('/admin/trip-templates/generate', 'POST', { template_ids: [1], from_date: '2030-01-02', to_date: '2030-01-03' })).toEqual({
      created: 1,
      skipped: 1,
    });
    expect(trips().filter((t) => t.template_id === 1 && String(t.depart_date).startsWith('2030'))).toHaveLength(3);
  });

  it('GET có limit: trả { items, total }, lọc theo status / q, cắt trang theo offset; status sai → lỗi', () => {
    type Page = { items: Row[]; total: number };
    const get = (q: string) => handleTripMock(`/admin/trips?${q}`, 'GET', undefined) as Page;
    const all = get('limit=500');
    expect(all.total).toBe(trips().length);
    const p2 = get('limit=2&offset=2');
    expect(p2.items.map((t) => t.id)).toEqual(all.items.slice(2, 4).map((t) => t.id));
    expect(p2.total).toBe(all.total);
    expect(get('limit=50&status=departed').items.every((t) => t.status === 'departed')).toBe(true);
    expect(get('limit=50&q=t%C3%A2n%20ch%C3%A2u').items.every((t) => String(t.name).includes('Tân Châu'))).toBe(true);
    expect(() => get('limit=50&status=xyz')).toThrow();
  });

  it('lý do hủy nhận query applies_to', () => {
    expect((handleTripMock('/admin/cancel-reasons?applies_to=trip', 'GET', undefined) as Row[]).length).toBeGreaterThan(0);
  });
});
