import { defineQuery } from '@/shared/api';
import type { ReportPeriod, RequestFilters, RevenueFilters, VoucherFilters } from '../model/types';
import {
  getDebt,
  getOptions,
  getProfitLoss,
  getRevenue,
  listAssets,
  listCompliance,
  listDebts,
  listFuel,
  listGroups,
  listRequests,
  listVouchers,
} from './accountingApi';

/** Danh mục kế toán (loại chi, nhóm chi...) chỉ đổi khi ghi vào Kế toán / Admin — bán vé, trung chuyển, kết phơi / kết ca không đổi. */
const CATALOG_KEEP = ['/booking/', '/transship/', '/closing/'];

/** Truy vấn của Kế toán. Số liệu tiền có tham số: staleTime 0 — mỗi lần mở đều tải lại (vẫn hiện ngay bản đã có trong lúc chờ). */
export const accountingQueries = {
  profitLoss: (period: ReportPeriod, date: string, stationId: string) =>
    defineQuery({
      queryKey: ['accounting', 'profitLoss', period, date, stationId],
      queryFn: ({ signal }) => getProfitLoss(period, date, stationId, signal),
      staleTime: 0,
    }),
  requests: (scope: 'mine' | 'all', f: RequestFilters) =>
    defineQuery({ queryKey: ['accounting', 'requests', scope, f], queryFn: ({ signal }) => listRequests(scope, f, signal), staleTime: 0 }),
  vouchers: (f: VoucherFilters) => defineQuery({ queryKey: ['accounting', 'vouchers', f], queryFn: ({ signal }) => listVouchers(f, signal), staleTime: 0 }),
  revenue: (f: RevenueFilters) => defineQuery({ queryKey: ['accounting', 'revenue', f], queryFn: ({ signal }) => getRevenue(f, signal), staleTime: 0 }),
  /** Công nợ đối tác (Sổ quỹ / công nợ). */
  debts: (f: { direction: string; from: string; to: string }) =>
    defineQuery({ queryKey: ['accounting', 'debts', f], queryFn: ({ signal }) => listDebts(f, signal), staleTime: 0 }),
  debt: (id: number) => defineQuery({ queryKey: ['accounting', 'debt', id], queryFn: ({ signal }) => getDebt(id, signal), staleTime: 0 }),

  options: () => defineQuery({ queryKey: ['accounting', 'options'], queryFn: ({ signal }) => getOptions(signal), keepOnWrite: CATALOG_KEEP }),
  groups: () => defineQuery({ queryKey: ['accounting', 'groups'], queryFn: ({ signal }) => listGroups(signal), keepOnWrite: CATALOG_KEEP }),
  /** Sổ nhiên liệu / tài sản / hồ sơ xe — dữ liệu nghiệp vụ: mọi lần ghi đều đánh dấu cũ. */
  fuel: () => defineQuery({ queryKey: ['accounting', 'fuel'], queryFn: ({ signal }) => listFuel(signal) }),
  assets: () => defineQuery({ queryKey: ['accounting', 'assets'], queryFn: ({ signal }) => listAssets(signal) }),
  compliance: () => defineQuery({ queryKey: ['accounting', 'compliance'], queryFn: ({ signal }) => listCompliance(signal) }),
};
