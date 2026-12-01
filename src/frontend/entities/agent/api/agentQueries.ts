import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import type { AgentFilters } from '../model/types';
import { getDebt, listAgents, listCreatable, listDebts, listPeriods, listPeriodSummary, listPeriodTrips, listStats } from './agentApi';

/** Truy vấn của Đại lý (thiết lập, thống kê, công nợ). Số liệu có tham số: staleTime 0 — mỗi lần mở đều tải lại (vẫn hiện ngay bản cũ). */
export const agentQueries = {
  stats: (f: AgentFilters) => defineQuery({ queryKey: ['agent', 'stats', f], queryFn: ({ signal }) => listStats(f, signal), staleTime: 0 }),
  periodSummary: (periodId: number) =>
    defineQuery({ queryKey: ['agent', 'periodSummary', periodId], queryFn: ({ signal }) => listPeriodSummary(periodId, signal), staleTime: 0 }),
  periodTrips: (periodId: number) =>
    defineQuery({ queryKey: ['agent', 'periodTrips', periodId], queryFn: ({ signal }) => listPeriodTrips(periodId, signal), staleTime: 0 }),
  debts: (agentId: string, status: string) =>
    defineQuery({ queryKey: ['agent', 'debts', agentId, status], queryFn: ({ signal }) => listDebts(agentId, status, signal), staleTime: 0 }),
  debt: (id: number) => defineQuery({ queryKey: ['agent', 'debt', id], queryFn: ({ signal }) => getDebt(id, signal), staleTime: 0 }),

  /** Danh mục đại lý (tên, hoa hồng) — Admin khai báo, không đổi khi bán vé (keepOnWrite). */
  agents: () => defineQuery({ queryKey: ['agent', 'agents'], queryFn: ({ signal }) => listAgents(signal), keepOnWrite: OPERATION_WRITES }),
  /** Kỳ đối soát / kỳ tạo được công nợ — đổi theo vé bán: mọi lần ghi đều đánh dấu cũ. */
  periods: () => defineQuery({ queryKey: ['agent', 'periods'], queryFn: ({ signal }) => listPeriods(signal) }),
  creatable: () => defineQuery({ queryKey: ['agent', 'creatable'], queryFn: ({ signal }) => listCreatable(signal) }),
};
