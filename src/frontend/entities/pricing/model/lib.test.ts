import { describe, expect, it } from 'vitest';
import { framePairs, pairClash, validateFare } from './lib';
import type { PriceFrame } from './types';

const frame = (routeId: number, frameId: string, from: number[], to: number[], vts: string[]): PriceFrame => ({
  routeId,
  frameId,
  fromStationIds: from,
  toStationIds: to,
  vehicles: vts.map((vehicleType) => ({ vehicleType, price: 100, doubleSeatPrice: 0, pending: false })),
  updatedAt: null,
  updatedByCode: '',
  updatedByName: '',
});

describe('framePairs', () => {
  it('tập đi × tập đến × loại xe, bỏ cặp đi = đến', () => {
    expect(framePairs([1, 2], [2, 3], ['A'])).toEqual([
      { from: 1, to: 2, vehicleType: 'A' },
      { from: 1, to: 3, vehicleType: 'A' },
      { from: 2, to: 3, vehicleType: 'A' },
    ]);
    expect(framePairs([1], [], ['A'])).toEqual([]);
  });
});

describe('pairClash', () => {
  const frames = [frame(1, 'pf1', [1], [5], ['A']), frame(2, 'pf2', [2], [5], ['A', 'B'])];

  it('cặp + loại xe đã thuộc khung khác (kể cả tuyến khác) → báo khung giữ cặp', () => {
    expect(pairClash(frames, [1, 2], [5], ['B'], { routeId: 1, frameId: 'pf1' })?.frame.frameId).toBe('pf2');
  });

  it('cùng cặp nhưng khác loại xe → không trùng; bỏ qua chính khung đang sửa', () => {
    expect(pairClash(frames, [1], [5], ['B'])).toBeNull();
    expect(pairClash(frames, [1], [5], ['A'], { routeId: 1, frameId: 'pf1' })).toBeNull();
  });
});

describe('validateFare', () => {
  it('giá đơn nguyên > 0, giá đôi nguyên ≥ 0', () => {
    expect(validateFare(0, 0)).toBe('Nhập giá ghế đơn.');
    expect(validateFare(100.5, 0)).toContain('số nguyên');
    expect(validateFare(100, -1)).toContain('không âm');
    expect(validateFare(100, 0)).toBe('');
  });
});
