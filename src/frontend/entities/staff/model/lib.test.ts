import { describe, expect, it } from 'vitest';
import { canAssignRegion, canHaveAccount, stationLockReason, storedStationIds, visibleStationIds, worksAtStation } from './lib';
import type { EmploymentStatus, Station } from './types';

const st = (id: number, region: string): Station => ({ id, name: `T${id}`, region, regionName: region });
const stations = [st(1, 'SG'), st(2, 'SG'), st(3, 'BD'), st(4, 'CT')];

describe('trạm theo khu vực', () => {
  it('hiển thị = trạm lẻ HỢP mọi trạm của khu vực đang gán (trạm mới của khu vực tự hiện)', () => {
    expect(visibleStationIds([3], ['SG'], stations).sort()).toEqual([1, 2, 3]);
    expect(visibleStationIds([], ['SG'], [...stations, st(9, 'SG')]).sort()).toEqual([1, 2, 9]);
  });

  it('bộ lọc Trạm: khớp trạm gán lẻ hoặc trạm thuộc khu vực đang gán — cùng tập với visibleStationIds', () => {
    expect(worksAtStation([3], ['SG'], 2, stations)).toBe(true); // trạm 2 suy ra từ khu vực SG
    expect(worksAtStation([3], ['SG'], 3, stations)).toBe(true); // trạm gán lẻ
    expect(worksAtStation([3], ['SG'], 4, stations)).toBe(false);
    expect(worksAtStation([], [], 1, stations)).toBe(false);
    expect(worksAtStation([], ['SG'], 99, stations)).toBe(false); // trạm không còn active
    for (const s of stations) expect(worksAtStation([3], ['SG'], s.id, stations)).toBe(visibleStationIds([3], ['SG'], stations).includes(s.id));
  });

  it('lưu: bỏ trạm đã nằm trong khu vực, trừ trạm chính', () => {
    expect(storedStationIds([1, 2, 3], 3, ['SG'], stations)).toEqual([3]);
    expect(storedStationIds([1, 2, 3], 1, ['SG'], stations)).toEqual([1, 3]);
    expect(storedStationIds([1, 2], null, ['SG'], stations)).toEqual([]);
  });

  it('mở form rồi lưu không đổi gì → dữ liệu lưu giữ nguyên (không bắt nhập lý do)', () => {
    const saved = { stationIds: [1], primary: 1, regions: ['SG'] };
    const shown = visibleStationIds(saved.stationIds, saved.regions, [...stations, st(9, 'SG')]);
    expect(storedStationIds(shown, saved.primary, saved.regions, [...stations, st(9, 'SG')])).toEqual(saved.stationIds);
  });
});

describe('phạm vi gán trạm / khu vực (ERD g)', () => {
  const scope = new Set([1, 2, 3]); // người thao tác xem được SG (1, 2) + trạm 3 (BD)
  const none = { stationIds: [], regionKeys: [] };

  it('không giới hạn (admin gốc) → không khoá gì, khu vực nào cũng gán được', () => {
    for (const s of stations) expect(stationLockReason(s.id, null, none, stations)).toBeNull();
    expect(canAssignRegion('CT', null, [], stations)).toBe(true);
  });

  it('trạm ngoài phạm vi khoá khi thêm; trạm hồ sơ đã gán lẻ thì vẫn đổi được', () => {
    expect(stationLockReason(1, scope, none, stations)).toBeNull();
    expect(stationLockReason(4, scope, none, stations)).toBe('Ngoài phạm vi xem của bạn');
    expect(stationLockReason(4, scope, { stationIds: [4], regionKeys: [] }, stations)).toBeNull();
  });

  it('khu vực hồ sơ đang gán có trạm ngoài phạm vi → khoá mọi trạm của khu vực đó', () => {
    const narrow = new Set([1]); // chỉ thấy trạm 1 của SG
    const orig = { stationIds: [], regionKeys: ['SG'] };
    expect(stationLockReason(1, narrow, orig, stations)).toBe('Khu vực này có trạm ngoài phạm vi xem của bạn');
    expect(stationLockReason(2, narrow, orig, stations)).toBe('Khu vực này có trạm ngoài phạm vi xem của bạn');
    expect(stationLockReason(1, scope, orig, stations)).toBeNull(); // thấy đủ SG → đổi được
  });

  it('gán khu vực mới: mọi trạm của khu vực phải nằm trong phạm vi; khu vực hồ sơ đã có thì giữ được', () => {
    expect(canAssignRegion('SG', scope, [], stations)).toBe(true);
    expect(canAssignRegion('CT', scope, [], stations)).toBe(false);
    expect(canAssignRegion('SG', new Set([1]), [], stations)).toBe(false);
    expect(canAssignRegion('SG', new Set([1]), ['SG'], stations)).toBe(true);
  });
});

describe('canHaveAccount (ERD quy tắc p)', () => {
  const status = (code: string, locksAccount: boolean): EmploymentStatus => ({ code, name: code, locksAccount, isSystem: false, sortOrder: 0 });
  const statuses = [status('working', false), status('suspended', true), status('left', true), status('probation', false)];
  it('trạng thái không khoá đăng nhập → được tạo', () => {
    expect(canHaveAccount({ statusCode: 'working' }, statuses)).toBe(true);
    expect(canHaveAccount({ statusCode: 'probation' }, statuses)).toBe(true);
  });
  it('trạng thái khoá đăng nhập → không tạo', () => {
    expect(canHaveAccount({ statusCode: 'suspended' }, statuses)).toBe(false);
    expect(canHaveAccount({ statusCode: 'left' }, statuses)).toBe(false);
  });
  it('chưa tải danh mục trạng thái → chỉ working', () => {
    expect(canHaveAccount({ statusCode: 'working' }, null)).toBe(true);
    expect(canHaveAccount({ statusCode: 'probation' }, null)).toBe(false);
  });
});
