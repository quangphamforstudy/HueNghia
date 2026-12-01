import { describe, expect, it } from 'vitest';
import { handlePricingMock } from './pricingMock';

type Frame = {
  route_id: number;
  frame_id: string;
  from_station_ids: number[];
  to_station_ids: number[];
  vehicles: { vehicle_type: string; price: number | null; pending: boolean }[];
};
const list = () => handlePricingMock('/admin/price-frames', 'GET', undefined) as Frame[];
const find = (id: string) => list().find((f) => f.frame_id === id) as Frame;

describe('kho giả Quản lý giá', () => {
  it('khung rỗng giữ giá chờ, có cặp thì giá áp vào cặp', () => {
    expect(find('pf3').vehicles[0]).toMatchObject({ price: 280000, pending: true });
    handlePricingMock('/admin/price-frames/2/pf3', 'PATCH', {
      from_station_ids: [2],
      to_station_ids: [6],
      vehicles: [{ vehicle_type: 'Giường nằm 34', price: 280000, double_seat_price: 0 }],
    });
    expect(find('pf3').vehicles[0]).toMatchObject({ price: 280000, pending: false });
  });

  it('cặp + loại xe đã thuộc khung khác → 409 PAIR_CLASH', () => {
    expect(() =>
      handlePricingMock('/admin/price-frames/2/pf3', 'PATCH', {
        from_station_ids: [2],
        to_station_ids: [5, 6],
        vehicles: [{ vehicle_type: 'Giường nằm 34', price: 1, double_seat_price: 0 }],
      }),
    ).toThrow(/khung giá/);
  });

  it('xoá khung thì cặp mất giá: đưa cặp vào khung khác chưa có giá → không còn giá cũ', () => {
    handlePricingMock('/admin/price-frames/1/pf2', 'DELETE', undefined);
    handlePricingMock('/admin/price-frames', 'POST', { route_id: 3, vehicles: [{ vehicle_type: 'Giường nằm 34', price: 99000, double_seat_price: 0 }] });
    const added = list().find((f) => f.route_id === 3) as Frame;
    handlePricingMock(`/admin/price-frames/3/${added.frame_id}`, 'PATCH', {
      from_station_ids: [2],
      to_station_ids: [4],
      vehicles: [{ vehicle_type: 'Giường nằm 34', price: null, double_seat_price: 0 }],
    });
    expect((list().find((f) => f.route_id === 3) as Frame).vehicles[0].price).toBeNull();
  });

  it('C1: sửa khung với expected_updated_at lệch → 409 STALE, không ghi', () => {
    const before = JSON.stringify(find('pf3'));
    expect(() =>
      handlePricingMock('/admin/price-frames/2/pf3', 'PATCH', {
        from_station_ids: [2],
        to_station_ids: [6],
        vehicles: [{ vehicle_type: 'Giường nằm 34', price: 1, double_seat_price: 0 }],
        expected_updated_at: '2000-01-01T00:00:00.000Z',
      }),
    ).toThrow(expect.objectContaining({ status: 409, code: 'STALE' }));
    expect(JSON.stringify(find('pf3'))).toBe(before);
  });
});
