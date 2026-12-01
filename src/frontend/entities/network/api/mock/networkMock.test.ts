import { describe, expect, it } from 'vitest';
import { handleNetworkMock as call } from './networkMock';

type Row = Record<string, unknown>;
const list = (res: string) => call(`/admin/${res}`, 'GET', undefined) as Row[];
const fails = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code === code;
  }
  return false;
};

describe('networkMock', () => {
  it('đường dẫn ngoài module → undefined (đi tiếp tới backend thật)', () => {
    expect(call('/admin/vehicles', 'GET', undefined)).toBeUndefined();
  });

  it('GET /stations: chỉ trạm active, kèm mã + tên tỉnh, theo thứ tự tỉnh', () => {
    call('/admin/stations/6', 'PATCH', { active: false });
    const rows = call('/stations', 'GET', undefined) as Row[];
    expect(rows.map((r) => r.id)).toEqual([1, 2, 3, 4, 5]);
    expect(rows[0]).toEqual({ id: 1, name: '508 Kinh Dương Vương', region: 'SG', region_name: 'Sài Gòn' });
    call('/admin/stations/6', 'PATCH', { active: true });
  });

  it('tạo trạm: mã tự sinh = mã tỉnh + số thứ tự; tên trùng bị chặn', () => {
    call('/admin/stations', 'POST', { name: 'Trạm thử', region_id: 1, active: true });
    expect(list('stations').find((s) => s.name === 'Trạm thử')?.code).toBe('SG03');
    expect(fails(() => call('/admin/stations', 'POST', { name: 'trạm thử', region_id: 1 }), 'NAME_EXISTS')).toBe(true);
  });

  it('xoá trạm đang được tuyến dùng → 409 IN_USE; trạm tự tạo xoá được', () => {
    expect(fails(() => call('/admin/stations/1', 'DELETE', undefined), 'IN_USE')).toBe(true);
    const id = list('stations').find((s) => s.name === 'Trạm thử')?.id;
    call(`/admin/stations/${id}`, 'DELETE', undefined);
    expect(list('stations').some((s) => s.id === id)).toBe(false);
  });

  it('tắt tỉnh còn trạm đang bật → 409; ▲▼ đổi chỗ sort_order trong cùng tỉnh', () => {
    expect(fails(() => call('/admin/regions/1', 'PATCH', { active: false }), 'IN_USE')).toBe(true);
    call('/admin/stations/2/move', 'POST', { delta: -1 });
    expect(
      list('stations')
        .filter((s) => s.region_id === 1)
        .map((s) => s.id),
    ).toEqual([2, 1]);
  });

  it('tuyến: trạm nhận thêm phải nằm trên lộ trình; chỉ 1 trạm đi; sao chép sinh tên "(Copy)"', () => {
    const base = { direction_id: 1, label: 'Tuyến thử', from_station_ids: [1], to_station_ids: [5], pickup_station_ids: [3] };
    expect(fails(() => call('/admin/routes', 'POST', base), 'VALIDATION_ERROR')).toBe(true); // trạm 3 ở Bình Dương, ngoài lộ trình SG → CT → AG
    expect(fails(() => call('/admin/routes', 'POST', { ...base, from_station_ids: [1, 2], pickup_station_ids: [4] }), 'VALIDATION_ERROR')).toBe(true);
    call('/admin/routes/1/duplicate', 'POST', undefined);
    expect(list('routes').some((r) => r.label === 'Sài Gòn - Long Xuyên (Copy)')).toBe(true);
  });

  it('C1: sửa tỉnh / trạm / điểm dừng / hướng với expected_updated_at lệch → 409 STALE; khớp → lưu', () => {
    for (const [res, id] of [['regions', 1], ['stations', 1], ['stop-stations', 1], ['directions', 1]] as const) {
      const row = list(res).find((r) => r.id === id) as Row;
      expect(row.updated_at, `${res} có updated_at`).toBeTruthy();
      expect(fails(() => call(`/admin/${res}/${id}`, 'PATCH', { expected_updated_at: '2000-01-01T00:00:00.000Z' }), 'STALE')).toBe(true);
      expect(fails(() => call(`/admin/${res}/${id}`, 'PATCH', { expected_updated_at: row.updated_at }), 'STALE')).toBe(false);
    }
  });
});
