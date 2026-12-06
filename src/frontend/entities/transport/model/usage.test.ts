import { describe, expect, it } from 'vitest';
import type { VehicleType } from './types';
import { inUseMessage } from '@/shared/lib';
import { layoutDeleteBlock, vehicleTypeDeleteBlock } from './usage';

const type = (id: number, name: string, defaultLayoutId: number | null, over: Partial<VehicleType> = {}): VehicleType => ({
  id,
  name,
  description: '',
  scope: 'line',
  isPassenger: true,
  isCargo: false,
  seatCount: 0,
  defaultLayoutId,
  amenities: [],
  isActive: true,
  deletedAt: null,
  ...over,
});

describe('quy tắc xóa: chặn cứng khi còn được tham chiếu', () => {
  it('câu thông báo nêu ai đang dùng, rút gọn khi quá 3', () => {
    expect(inUseMessage('xe "X"', 'đang có 2 xe', ['a', 'b'])).toBe('Không thể xóa xe "X": đang có 2 xe (a, b).');
    expect(inUseMessage('xe "X"', 'đang có 5 xe', ['a', 'b', 'c', 'd', 'e'])).toBe('Không thể xóa xe "X": đang có 5 xe (a, b, c, …).');
  });

  it('sơ đồ: là mặc định của loại xe chưa xóa → chặn; loại xe đã xóa hoặc dùng sơ đồ khác → cho xóa', () => {
    const types = [type(1, 'Loại 1', 7), type(2, 'Loại 2', 7, { deletedAt: 1 }), type(3, 'Loại 3', 8)];
    expect(layoutDeleteBlock({ id: 7, name: 'S7' }, types)).toBe('Không thể xóa sơ đồ "S7": đang là sơ đồ mặc định của 1 loại xe (Loại 1).');
    expect(layoutDeleteBlock({ id: 9, name: 'S9' }, types)).toBeNull();
    expect(layoutDeleteBlock({ id: 7, name: 'S7' }, [type(2, 'Loại 2', 7, { deletedAt: 1 })])).toBeNull();
  });

  it('loại xe: còn xe thuộc về → chặn (kể cả xe đang tắt); hết xe → cho xóa', () => {
    const vehicles = [
      { vehicleTypeId: 1, plate: '51B-1' },
      { vehicleTypeId: 1, plate: '51B-2' },
      { vehicleTypeId: 2, plate: '51B-3' },
    ];
    expect(vehicleTypeDeleteBlock({ id: 1, name: 'L1' }, vehicles)).toBe('Không thể xóa loại xe "L1": đang có 2 xe thuộc loại này (51B-1, 51B-2).');
    expect(vehicleTypeDeleteBlock({ id: 9, name: 'L9' }, vehicles)).toBeNull();
  });
});
