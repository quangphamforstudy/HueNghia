// Luật thuần của module Kế toán (Plan/ERD_KeToan) — dùng ở modules/accounting.ts, có test ở accounting-rules.test.ts.

const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);

export const REPORT_PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** Khoảng ngày của kỳ báo cáo lãi / lỗ quanh `date` (YYYY-MM-DD); tuần = thứ Hai → Chủ nhật. */
export function periodRange(period: ReportPeriod, date: string): { from: string; to: string } {
  const d = utc(date);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (period === 'day') return { from: date, to: date };
  if (period === 'week') {
    const off = (d.getUTCDay() + 6) % 7;
    return { from: ymd(new Date(d.getTime() - off * DAY)), to: ymd(new Date(d.getTime() + (6 - off) * DAY)) };
  }
  if (period === 'month') return { from: ymd(new Date(Date.UTC(y, m, 1))), to: ymd(new Date(Date.UTC(y, m + 1, 0))) };
  if (period === 'quarter') {
    const q = Math.floor(m / 3) * 3;
    return { from: ymd(new Date(Date.UTC(y, q, 1))), to: ymd(new Date(Date.UTC(y, q + 3, 0))) };
  }
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

/** Khấu hao đường thẳng (K12): tháng đã dùng tính theo tháng tròn kể từ ngày đưa vào dùng, tối đa bằng thời gian khấu hao. */
export function depreciation(original: number, usefulMonths: number, inService: string, today: string) {
  const a = utc(inService);
  const b = utc(today);
  const whole = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth()) - (b.getUTCDate() < a.getUTCDate() ? 1 : 0);
  const monthsUsed = Math.max(0, Math.min(usefulMonths, whole));
  const monthly = Math.round(original / usefulMonths);
  const accumulated = monthsUsed >= usefulMonths ? original : Math.min(original, monthly * monthsUsed);
  return { monthly_dep: monthly, months_used: monthsUsed, accumulated_dep: accumulated, remaining_value: original - accumulated };
}

/** Trạng thái hạn đăng kiểm / bảo hiểm / phù hiệu (K12): quá hạn gần nhất → Expired; còn ≤ warnDays ngày → Warning; còn lại (hoặc chưa nhập hạn nào) → Safe. */
export function complianceStatus(dates: (string | null)[], today: string, warnDays: number): 'Safe' | 'Warning' | 'Expired' {
  const set = dates.filter((x): x is string => !!x).sort();
  if (!set.length) return 'Safe';
  if (set[0] < today) return 'Expired';
  return (utc(set[0]).getTime() - utc(today).getTime()) / DAY <= warnDays ? 'Warning' : 'Safe';
}

/** Mức tiêu hao thực tế (lít / 100 km), làm tròn 2 số lẻ. */
export const actualPer100 = (liters: number, km: number) => Math.round((liters / km) * 10_000) / 100;
