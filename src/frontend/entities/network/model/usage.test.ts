import { describe, expect, it } from 'vitest';
import { directionDeleteBlock, regionDeactivateBlock, regionDeleteBlock, stationDeleteBlock } from './usage';

const route = { label: 'SG - LX', directionId: 1, fromStationIds: [1], toStationIds: [2], pickupStationIds: [3] };

describe('quy tắc chặn xóa', () => {
  it('trạm dùng làm trạm đi/đến/nhận thêm khách → chặn', () => {
    for (const id of [1, 2, 3]) expect(stationDeleteBlock({ id, name: 'T' }, [route])).toContain('SG - LX');
    expect(stationDeleteBlock({ id: 7, name: 'T' }, [route])).toBeNull();
  });
  it('hướng còn tuyến → chặn', () => {
    expect(directionDeleteBlock({ id: 1, label: 'H' }, [route])).toContain('SG - LX');
    expect(directionDeleteBlock({ id: 2, label: 'H' }, [route])).toBeNull();
  });
  it('tỉnh còn trạm hoặc nằm trong hướng → chặn xóa; còn trạm đang bật → chặn tắt', () => {
    const dir = { label: 'H', fromRegionId: 1, toRegionId: 4, viaRegionIds: [3] };
    expect(regionDeleteBlock({ id: 1, name: 'A' }, [{ regionId: 1, name: 'T1' }], [])).toContain('T1');
    expect(regionDeleteBlock({ id: 3, name: 'C' }, [], [dir])).toContain('1 hướng');
    expect(regionDeleteBlock({ id: 2, name: 'B' }, [], [dir])).toBeNull();
    expect(regionDeactivateBlock({ id: 1, name: 'A' }, [{ regionId: 1, name: 'T1', active: true }])).toContain('T1');
    expect(regionDeactivateBlock({ id: 1, name: 'A' }, [{ regionId: 1, name: 'T1', active: false }])).toBeNull();
  });
});
