import type { ComplianceStatus, RevenueTrip } from './types';

export interface DirectionRow {
  directionName: string;
  tripCount: number;
  ticketCount: number;
  cashAmount: number;
  transferAmount: number;
  totalAmount: number;
}

/** Tab "Theo hướng": nhóm theo hướng đi, không có cột hoa hồng (K1). */
export function groupByDirection(trips: readonly RevenueTrip[]): DirectionRow[] {
  const map = new Map<string, DirectionRow>();
  for (const t of trips) {
    const key = t.directionName || '—';
    const r = map.get(key) ?? { directionName: key, tripCount: 0, ticketCount: 0, cashAmount: 0, transferAmount: 0, totalAmount: 0 };
    r.tripCount += 1;
    r.ticketCount += t.ticketCount;
    r.cashAmount += t.cashAmount;
    r.transferAmount += t.transferAmount;
    r.totalAmount += t.totalAmount;
    map.set(key, r);
  }
  return [...map.values()].sort((a, b) => a.directionName.localeCompare(b.directionName, 'vi'));
}

/** Tiền thực thu của phơi = tiền mặt + chuyển khoản (K1, K13). */
export const realIncome = (t: Pick<RevenueTrip, 'cashAmount' | 'transferAmount'>) => t.cashAmount + t.transferAmount;

export function sumRevenue(trips: readonly RevenueTrip[]) {
  return trips.reduce(
    (s, t) => ({
      totalAmount: s.totalAmount + t.totalAmount,
      cashAmount: s.cashAmount + t.cashAmount,
      transferAmount: s.transferAmount + t.transferAmount,
      unpaidAmount: s.unpaidAmount + t.unpaidAmount,
      ticketCount: s.ticketCount + t.ticketCount,
    }),
    { totalAmount: 0, cashAmount: 0, transferAmount: 0, unpaidAmount: 0, ticketCount: 0 },
  );
}

export const COMPLIANCE_LABEL: Record<ComplianceStatus, string> = { Safe: 'An toàn', Warning: 'Sắp hết hạn', Expired: 'Đã hết hạn' };

/** Số ngày đến hạn từ ngày `today` (YYYY-MM-DD); rỗng → null. Chỉ để tô màu ô hạn, trạng thái chính thức do backend trả. */
export function daysUntil(due: string, today: string): number | null {
  if (!due) return null;
  return Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
}

/** Ngày đầu / cuối kỳ báo cáo chứa `date` — chỉ để hiển thị nhãn; backend tính số liệu theo kỳ. */
export function periodRange(period: 'day' | 'week' | 'month' | 'quarter' | 'year', date: string): { from: string; to: string } {
  const d = new Date(`${date}T00:00:00Z`);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (period === 'day') return { from: date, to: date };
  if (period === 'week') {
    const dow = (d.getUTCDay() + 6) % 7; // thứ Hai = 0
    const from = new Date(d.getTime() - dow * 86_400_000);
    return { from: iso(from), to: iso(new Date(from.getTime() + 6 * 86_400_000)) };
  }
  if (period === 'month') return { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(new Date(Date.UTC(y, m + 1, 0))) };
  if (period === 'quarter') {
    const q = Math.floor(m / 3) * 3;
    return { from: iso(new Date(Date.UTC(y, q, 1))), to: iso(new Date(Date.UTC(y, q + 3, 0))) };
  }
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}
