import type { AgentSummary, AgentTripStat } from './types';

/** Gộp các dòng (đại lý × phơi) thành tổng hợp theo đại lý (v_agent_stats). */
export function summarizeByAgent(rows: readonly AgentTripStat[]): AgentSummary[] {
  const map = new Map<number, AgentSummary>();
  for (const r of rows) {
    const g = map.get(r.agentId) ?? { agentId: r.agentId, agentName: r.agentName, tripCount: 0, seatCount: 0, revenueAmount: 0, commissionAmount: 0 };
    g.tripCount += 1;
    g.seatCount += r.seatCount;
    g.revenueAmount += r.revenueAmount;
    g.commissionAmount += r.commissionAmount;
    map.set(r.agentId, g);
  }
  return [...map.values()].sort((a, b) => a.agentName.localeCompare(b.agentName, 'vi'));
}

/** Số đại lý phải nộp = doanh thu − hoa hồng (C2). */
export const amountOwed = (s: Pick<AgentSummary, 'revenueAmount' | 'commissionAmount'>) => s.revenueAmount - s.commissionAmount;

export function sumStats<T extends { seatCount: number; revenueAmount: number; commissionAmount: number }>(rows: readonly T[]) {
  return rows.reduce(
    (t, r) => ({
      seatCount: t.seatCount + r.seatCount,
      revenueAmount: t.revenueAmount + r.revenueAmount,
      commissionAmount: t.commissionAmount + r.commissionAmount,
    }),
    { seatCount: 0, revenueAmount: 0, commissionAmount: 0 },
  );
}

/** Hôm nay theo giờ Việt Nam (YYYY-MM-DD) — mốc "chỉ chốt kỳ đã qua". */
export const todayVN = (): string => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
