// Khóa tài khoản lâu không đăng nhập: quá DORMANT_LOCK_DAYS ngày (mặc định 30; 0 = tắt) kể từ lần đăng nhập thành công gần nhất thì bị khóa.
// Mốc tính = mới nhất của (last_login_at, reactivated_at, created_at): tài khoản mới tạo chưa đăng nhập lần nào và tài khoản vừa được mở khóa đều được tính đủ hạn từ đầu.
// Admin gốc không bị khóa kiểu này (tránh tự khóa mất lối vào duy nhất).
export const dormantDays = () => Math.max(0, Math.floor(Number(process.env.DORMANT_LOCK_DAYS ?? 30)) || 0);

export interface DormantInput { is_root: boolean; last_login_at: Date | null; reactivated_at: Date | null; created_at: Date }

/** Mốc bắt đầu tính thời gian không đăng nhập. */
export const dormantSince = (u: DormantInput): Date => new Date(Math.max(u.last_login_at?.getTime() ?? 0, u.reactivated_at?.getTime() ?? 0, u.created_at.getTime()));

export function isDormant(u: DormantInput, days: number, now = Date.now()): boolean {
  return days > 0 && !u.is_root && now - dormantSince(u).getTime() > days * 86_400_000;
}

export const dormantReason = (days: number) => `Không đăng nhập quá ${days} ngày, tài khoản tự động bị khóa.`;
