// Quy tắc THUẦN của module Phơi xe (không phụ thuộc Nest/Prisma), bám Plan/ERD_Phoi và
// src/frontend/entities/trip/{api/tripApi,model/lib}.ts — hai bên phải cùng câu chữ / cùng ánh xạ.
import { parseDate } from './rules';

/** Mã phơi / phơi mẫu suy từ id (không lưu DB): PX00012, PM012. */
export const tripCode = (id: number) => `PX${String(id).padStart(5, '0')}`;
export const templateCode = (id: number) => `PM${String(id).padStart(3, '0')}`;

/**
 * Lý do hủy phơi. ERD chỉ lưu văn bản (trips.cancel_reason) nên danh mục này nằm ở code; id là khoá cố định của frontend.
 * ponytail: muốn admin sửa được danh mục thì thêm bảng cancel_reasons rồi đổi chỗ này.
 */
export const CANCEL_REASONS = [
  { id: 1, code: 'XE_HONG', label: 'Xe hỏng, không thay được' },
  { id: 2, code: 'IT_KHACH', label: 'Ít khách, gộp chuyến' },
  { id: 3, code: 'THOI_TIET', label: 'Thời tiết / đường cấm' },
  { id: 4, code: 'KHAC', label: 'Lý do khác' },
] as const;

/** trips.cancel_reason = "<nhãn lý do>" hoặc "<nhãn lý do>: <ghi chú>". */
export const packCancelReason = (label: string, note: string | null) => (note ? `${label}: ${note}` : label);

// Tách lý do hủy phơi lưu dạng chữ ("Nhãn: ghi chú") thành mã lý do + ghi chú.
export function unpackCancelReason(text: string | null): { reasonId: number | null; note: string | null } {
  if (!text) return { reasonId: null, note: null };
  for (const r of CANCEL_REASONS) {
    if (text === r.label) return { reasonId: r.id, note: null };
    if (text.startsWith(`${r.label}: `)) return { reasonId: r.id, note: text.slice(r.label.length + 2) };
  }
  return { reasonId: null, note: text };
}

/** Trạng thái frontend (open | departed | reopened | cancelled) suy từ trips.status + trip_manifests.status (ERD quy tắc 2). */
export type TripStatus = 'open' | 'departed' | 'reopened' | 'cancelled';
export function tripStatus(status: string, manifestStatus: string | null): TripStatus {
  if (status === 'cancelled') return 'cancelled';
  if (!manifestStatus) return 'open';
  return manifestStatus === 'REOPEN' ? 'reopened' : 'departed';
}

/** 'HH:MM' → Date cho cột TIME (UTC 1970-01-01); sai định dạng → null. */
export function parseTime(s: string): Date | null {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? new Date(`1970-01-01T${s}:00Z`) : null;
}
/** Cột TIME → 'HH:MM:SS' (giống Postgres, frontend tự cắt còn HH:MM). */
export const fmtTime = (d: Date) => d.toISOString().slice(11, 19);

/** Mọi ngày từ `from` đến `to` (gồm hai đầu); null nếu sai định dạng, sai thứ tự hoặc quá `max` ngày. */
export function dateList(from: string, to: string, max: number): string[] | null {
  const a = parseDate(from);
  const b = parseDate(to);
  if (!a || !b || b < a || (b.getTime() - a.getTime()) / 86_400_000 + 1 > max) return null;
  const out: string[] = [];
  for (let t = a.getTime(); t <= b.getTime(); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export const LIST_PAST_DAYS = 30;
export const LIST_AHEAD_DAYS = 90;

/**
 * Khoảng ngày của danh sách phơi (GET /admin/trips?from&to). Không truyền gì: từ 30 ngày trước đến 90 ngày sau `today`;
 * chỉ có `from`: `max` ngày kể từ `from`; chỉ có `to`: `max` ngày tính lùi từ `to`. Sai định dạng / từ > đến / quá `max` ngày → null.
 */
export function tripWindow(from: string | undefined, to: string | undefined, today: string, max: number): { from: string; to: string } | null {
  const shift = (d: string, n: number) => {
    const t = parseDate(d);
    return t ? new Date(t.getTime() + n * 86_400_000).toISOString().slice(0, 10) : ''; // '' = sai định dạng → dateList trả null
  };
  const f = from ?? (to ? shift(to, 1 - max) : shift(today, -LIST_PAST_DAYS));
  const t = to ?? (from ? shift(from, max - 1) : shift(today, LIST_AHEAD_DAYS));
  return dateList(f, t, max) ? { from: f, to: t } : null;
}

export interface StationRegions {
  dirFrom: number;
  dirTo: number;
  from: number;
  to: number;
  pickups: number[];
  /** Các tỉnh trên lộ trình của hướng (đi, các tỉnh qua, đến); bỏ trống = chỉ tỉnh đi + tỉnh đến. */
  path?: number[];
}
/** Lỗi trạm không thuộc tỉnh của hướng (ERD quy tắc 8), hoặc null. Trạm nhận thêm: một tỉnh trên lộ trình của hướng (tuyến tự chọn trạm nhận). */
export function stationRegionError(r: StationRegions): string | null {
  if (r.from !== r.dirFrom) return 'Trạm đi phải thuộc tỉnh đi của hướng.';
  if (r.to !== r.dirTo) return 'Trạm đến phải thuộc tỉnh đến của hướng.';
  const path = r.path ?? [r.dirFrom, r.dirTo];
  if (r.pickups.some((p) => !path.includes(p))) return 'Trạm có thể nhận thêm khách phải thuộc lộ trình của hướng.';
  return null;
}

/** `old` là dãy con (đúng thứ tự) của `next`. */
export const containsPath = (old: number[], next: number[]) => {
  let i = 0;
  for (const r of next) if (r === old[i]) i++;
  return i === old.length;
};

/**
 * Đổi hướng của phơi chỉ được CHÈN thêm tỉnh: hướng mới phải CHỨA nguyên lộ trình hướng cũ (giữ đủ và đúng thứ tự mọi tỉnh đi / qua / đến của hướng cũ;
 * được thêm tỉnh ở đầu, ở giữa hoặc nối dài cuối). Ví dụ SG-AG → BD-SG-AG hoặc SG-CT-AG hoặc SG-AG-CM được; BD-AG, AG-SG thì không.
 * path = [tỉnh đi, các tỉnh qua, tỉnh đến]. Trả lỗi hoặc null.
 */
export function directionChangeError(oldPath: number[], newPath: number[]): string | null {
  return containsPath(oldPath, newPath) ? null : 'Hướng mới phải chứa hướng cũ (chỉ được chèn thêm tỉnh, không đổi hay bỏ tỉnh của hướng cũ).';
}

/** Quá giờ chạy bao lâu mà chưa khởi hành thì coi như đã qua (cùng mốc frontend entities/trip/model/lib.ts TRIP_OVERDUE_MS). */
export const TRIP_OVERDUE_MS = 2 * 60 * 60 * 1000;

export interface TripSortKey {
  id: number;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM hoặc HH:MM:SS */
  time: string;
  status: TripStatus;
}

/** Phơi xếp cuối NGÀY của nó: đã khởi hành, đã hủy, hoặc quá giờ chạy 2 tiếng mà chưa khởi hành (giờ VN, UTC+7). Re-open vẫn ở trên. */
export function tripSinks(t: TripSortKey, now: number): boolean {
  if (t.status === 'departed' || t.status === 'cancelled') return true;
  return t.status === 'open' && now - new Date(`${t.date}T${t.time.slice(0, 5)}:00+07:00`).getTime() > TRIP_OVERDUE_MS;
}

/**
 * Thứ tự trang Phơi xe, GIỐNG frontend sortTripsByDay: ngày chạy MỚI NHẤT trước; trong ngày, phơi còn bán theo giờ chạy sớm trước, rồi tới phơi đã
 * khởi hành / đã hủy / quá giờ 2 tiếng (cũng theo giờ chạy); cùng giờ thì id nhỏ trước. Dùng cho phân trang phía server để trang N khớp thứ tự hiển thị.
 */
export function sortTripKeys<T extends TripSortKey>(rows: readonly T[], now: number): T[] {
  return [...rows].sort((a, b) => b.date.localeCompare(a.date) || Number(tripSinks(a, now)) - Number(tripSinks(b, now)) || a.time.slice(0, 5).localeCompare(b.time.slice(0, 5)) || a.id - b.id);
}
