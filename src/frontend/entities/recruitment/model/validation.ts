import type { RecruitmentInput } from './types';

export type RecruitmentField = 'title' | 'date' | 'excerpt' | 'image';
export type Errors<F extends string> = Partial<Record<F, string>>;

export const TITLE_MAX = 200;
export const EXCERPT_MAX = 300;
/** Ảnh data URL tối đa ~2 MB ký tự (sau khi đã thu nhỏ ở trình duyệt thường chỉ vài trăm KB). */
export const IMAGE_MAX_CHARS = 2_800_000;

/** Kiểm sớm ở giao diện; backend lặp lại đúng bộ này. */
export function validateRecruitment(f: RecruitmentInput): Errors<RecruitmentField> {
  const e: Errors<RecruitmentField> = {};
  if (!f.title.trim()) e.title = 'Vui lòng nhập tiêu đề bài tuyển dụng.';
  else if (f.title.trim().length > TITLE_MAX) e.title = `Tiêu đề tối đa ${TITLE_MAX} ký tự.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date) || Number.isNaN(Date.parse(`${f.date}T00:00:00`))) e.date = 'Vui lòng chọn ngày đăng hợp lệ.';
  if (f.excerpt.trim().length > EXCERPT_MAX) e.excerpt = `Mô tả ngắn tối đa ${EXCERPT_MAX} ký tự.`;
  if (f.image.length > IMAGE_MAX_CHARS) e.image = 'Ảnh quá lớn, vui lòng chọn ảnh nhỏ hơn.';
  return e;
}
