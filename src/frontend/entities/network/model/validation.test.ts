import { describe, expect, it } from 'vitest';
import { copyLabel, groupByRegion } from './lib';
import type { Region, RouteInput } from './types';
import { validateDirection, validateRoute } from './validation';
import type { RouteContext } from './validation';

const region = (id: number, sortOrder: number): Region => ({
  id,
  code: `R${id}`,
  name: `Tỉnh ${id}`,
  active: true,
  sortOrder,
  createdAt: null,
  updatedAt: null,
  createdByName: '',
  updatedByName: '',
  updatedByCode: '',
});

describe('validateDirection', () => {
  const dir = { label: 'SG - AG', fromRegionId: 1, toRegionId: 4, viaRegionIds: [3], active: true };
  it('hợp lệ → không lỗi', () => expect(validateDirection(dir)).toEqual({}));
  it('thiếu tên / tỉnh đi / tỉnh đến', () => {
    const e = validateDirection({ ...dir, label: ' ', fromRegionId: null, toRegionId: null });
    expect(Object.keys(e).sort()).toEqual(['fromRegionId', 'label', 'toRegionId']);
  });
  it('CHECK tỉnh đến khác tỉnh đi; tỉnh giữa không trùng đầu/cuối/nhau', () => {
    expect(validateDirection({ ...dir, toRegionId: 1 }).toRegionId).toBeDefined();
    expect(validateDirection({ ...dir, viaRegionIds: [1] }).viaRegionIds).toBeDefined();
    expect(validateDirection({ ...dir, viaRegionIds: [3, 3] }).viaRegionIds).toBeDefined();
  });
});

describe('validateRoute', () => {
  const ctx: RouteContext = {
    direction: { fromRegionId: 1, viaRegionIds: [3], toRegionId: 4 },
    stations: [
      { id: 10, regionId: 1 },
      { id: 11, regionId: 3 },
      { id: 12, regionId: 4 },
      { id: 13, regionId: 2 },
      { id: 14, regionId: 1 },
    ],
  };
  const route: RouteInput = {
    directionId: 1,
    label: 'SG - LX',
    abbr: '',
    vehicleType: '',
    fromStationIds: [10],
    toStationIds: [12],
    pickupStationIds: [11],
    active: true,
  };
  it('hợp lệ → không lỗi', () => expect(validateRoute(route, ctx)).toEqual({}));
  it('thiếu trường bắt buộc', () => {
    const e = validateRoute({ ...route, label: '', fromStationIds: [], toStationIds: [], pickupStationIds: [] }, ctx);
    expect(Object.keys(e).sort()).toEqual(['fromStationIds', 'label', 'toStationIds']); // trạm nhận thêm khách không bắt buộc
  });
  it('trạm đi/đến và trạm nhận thêm khách phải đúng tỉnh của hướng', () => {
    expect(validateRoute({ ...route, fromStationIds: [12] }, ctx).fromStationIds).toBeDefined();
    expect(validateRoute({ ...route, toStationIds: [10] }, ctx).toStationIds).toBeDefined();
    // Trạm đi được nhiều; trạm đến chỉ được 1; trạm nhận thêm được nhiều.
    expect(validateRoute({ ...route, fromStationIds: [10, 14] }, ctx).fromStationIds).toBeUndefined();
    expect(validateRoute({ ...route, fromStationIds: [10, 12] }, ctx).fromStationIds).toBeDefined();
    expect(validateRoute({ ...route, toStationIds: [12, 12] }, ctx).toStationIds).toBe('Chỉ chọn 1 trạm đến.');
    expect(validateRoute({ ...route, pickupStationIds: [10, 11, 12] }, ctx).pickupStationIds).toBeUndefined();
    expect(validateRoute({ ...route, pickupStationIds: [13] }, ctx).pickupStationIds).toBeDefined();
  });
  it('mã tuyến: để trống được, không trùng tuyến khác (không phân biệt hoa thường, dấu)', () => {
    const others = { ...ctx, otherRoutes: [{ abbr: 'SG-LX' }, { abbr: '' }] };
    expect(validateRoute(route, others).abbr).toBeUndefined();
    expect(validateRoute({ ...route, abbr: 'SG-TC' }, others).abbr).toBeUndefined();
    expect(validateRoute({ ...route, abbr: 'sg-lx' }, others).abbr).toBe('Mã tuyến đã được dùng cho tuyến khác.');
  });
});

describe('lib', () => {
  it('groupByRegion: theo thứ tự tỉnh, mục mồ côi xuống cuối, bỏ nhóm rỗng', () => {
    const groups = groupByRegion([{ r: 2 }, { r: 1 }, { r: 99 }], [region(1, 1), region(2, 0), region(3, 2)], (x) => x.r);
    expect(groups.map((g) => g.region?.id ?? null)).toEqual([2, 1, null]);
  });
  it('copyLabel: tăng số khi trùng', () => {
    expect(copyLabel('A', [{ label: 'A' }])).toBe('A (Copy)');
    expect(copyLabel('A', [{ label: 'A (Copy)' }])).toBe('A (Copy 2)');
  });
});
