import type { RecruitmentCategory, RecruitmentFilters, RecruitmentPost } from './types';

export const CATEGORY_LABEL: Record<RecruitmentCategory, string> = { office: 'Khối văn phòng', driver: 'Lái xe tuyến' };
export const CATEGORIES: RecruitmentCategory[] = ['office', 'driver'];

/** Mã bài mới `rc_xxxx` (ERD: sinh ở client). Gồm thời gian + số ngẫu nhiên để không trùng giữa các máy. */
export function newPostId(now = Date.now(), random = Math.random()): string {
  return `rc_${now.toString(36)}${random.toString(36).slice(2, 6)}`;
}

/** Đọc khối từ URL / giá trị lạ: chỉ nhận office | driver, còn lại → null. */
export const parseCategory = (v: string | null | undefined): RecruitmentCategory | null => (v === 'office' || v === 'driver' ? v : null);

/** Mới nhất trước; cùng ngày thì id lớn hơn (tạo sau) trước — kết quả ổn định. */
export function sortNewest<T extends Pick<RecruitmentPost, 'id' | 'date'>>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** Lọc trang Admin: tìm theo tiêu đề / mô tả ngắn, khối, trạng thái. Kết quả đã sắp mới nhất trước. */
export function filterPosts(posts: readonly RecruitmentPost[], f: RecruitmentFilters): RecruitmentPost[] {
  const kw = f.search.trim().toLowerCase();
  return sortNewest(
    posts.filter((p) => {
      if (kw && !`${p.title} ${p.excerpt}`.toLowerCase().includes(kw)) return false;
      if (f.category && p.category !== f.category) return false;
      if (f.status && p.status !== f.status) return false;
      return true;
    }),
  );
}

/** Số liệu tóm tắt trên đầu bảng Admin. */
export function countPosts(posts: readonly RecruitmentPost[]) {
  return {
    total: posts.length,
    office: posts.filter((p) => p.category === 'office').length,
    driver: posts.filter((p) => p.category === 'driver').length,
    active: posts.filter((p) => p.status === 'active').length,
  };
}

/**
 * Trang khách: "Tin nổi bật" = bài tick featured; "Tất cả" = MỌI bài đang hiện của khối (kể cả bài nổi bật, giống báo thật).
 * Chỉ nhận bài active — bài ẩn không bao giờ lên trang khách dù backend lỡ trả về.
 */
export function splitPublic(posts: readonly RecruitmentPost[]): { featured: RecruitmentPost[]; all: RecruitmentPost[] } {
  const all = sortNewest(posts.filter((p) => p.status === 'active'));
  return { featured: all.filter((p) => p.featured), all };
}

/** Ảnh bài chỉ được đưa vào <img> khi là data:image/… hoặc https/http (chặn giá trị lạ như javascript:). Rỗng / sai → không hiện ảnh. */
export const isSafeImage = (src: string): boolean => /^(data:image\/(png|jpe?g|gif|webp);base64,|https?:\/\/)/i.test(src.trim());
