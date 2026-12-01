import { asRow, asRows, bulkCall, optStr, reqEnum, reqStr, reqBool, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type { RecruitmentCategory, RecruitmentInput, RecruitmentPost, RecruitmentStatus } from '../model/types';

/**
 * API Thông báo tuyển dụng (Plan/ERD_TuyenDung) — HỢP ĐỒNG ĐỀ XUẤT cho backend, JSON snake_case bám cột `recruitment_posts`.
 *   Admin (cần đăng nhập + quyền):
 *     GET    /admin/recruitment-posts                 → [bài đầy đủ] (mọi trạng thái, mới nhất trước)
 *     POST   /admin/recruitment-posts                 → tạo; body có `id` (rc_xxxx do frontend sinh), trùng id → 409
 *     PATCH  /admin/recruitment-posts/:id             → sửa đủ trường của form, hoặc riêng { status } / { featured } khi ẩn-hiện / đánh dấu nổi bật
 *     DELETE /admin/recruitment-posts/:id             → xoá thật
 *     POST   /admin/recruitment-posts/delete-many     { ids } → { results: [{ id, ok, error? }] } (A3, tối đa 200)
 *     Mỗi thao tác tạo / sửa / xoá ghi activity_logs (entity = 'recruitment_post', entity_id = id) — backend ghi, frontend không gửi.
 *   Công khai (KHÔNG cần đăng nhập, chỉ bài status = 'active'):
 *     GET    /public/recruitment-posts[?category=office|driver] → [bài, KHÔNG kèm content] (mới nhất trước)
 *     GET    /public/recruitment-posts/:id            → bài đầy đủ; bài ẩn / không có → 404 NOT_FOUND
 *   Bài: { id, title, category, excerpt, content (HTML), image (data URL | ''), date (YYYY-MM-DD), status, featured }.
 */

const CATEGORIES = ['office', 'driver'] as const satisfies readonly RecruitmentCategory[];
const STATUSES = ['active', 'hidden'] as const satisfies readonly RecruitmentStatus[];

const toPost = (r: Row): RecruitmentPost => ({
  id: reqStr(r, 'id'),
  title: reqStr(r, 'title'),
  category: reqEnum(r, 'category', CATEGORIES),
  excerpt: optStr(r, 'excerpt'),
  content: optStr(r, 'content'),
  image: optStr(r, 'image'),
  date: reqStr(r, 'date').slice(0, 10),
  status: reqEnum(r, 'status', STATUSES),
  featured: reqBool(r, 'featured'),
});

const body = (i: RecruitmentInput) => ({
  title: i.title.trim(),
  category: i.category,
  excerpt: i.excerpt.trim(),
  content: i.content,
  image: i.image,
  date: i.date,
  status: i.status,
  featured: i.featured,
});

/* ---------- Admin ---------- */

export const listPosts = async (signal?: AbortSignal): Promise<RecruitmentPost[]> => asRows(await request('/admin/recruitment-posts', { signal })).map(toPost);

export const createPost = async (id: string, i: RecruitmentInput): Promise<void> => void (await request('/admin/recruitment-posts', { method: 'POST', body: { id, ...body(i) } }));

export const updatePost = async (id: string, i: RecruitmentInput): Promise<void> =>
  void (await request(`/admin/recruitment-posts/${encodeURIComponent(id)}`, { method: 'PATCH', body: body(i) }));

export const setStatus = async (id: string, status: RecruitmentStatus): Promise<void> =>
  void (await request(`/admin/recruitment-posts/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } }));

export const setFeatured = async (id: string, featured: boolean): Promise<void> =>
  void (await request(`/admin/recruitment-posts/${encodeURIComponent(id)}`, { method: 'PATCH', body: { featured } }));

export const deletePost = async (id: string): Promise<void> => void (await request(`/admin/recruitment-posts/${encodeURIComponent(id)}`, { method: 'DELETE' }));

/** A3: xoá nhiều trong MỘT request → kết quả từng id (`settleBulk` ở shared/api đọc theo thứ tự đã chọn). */
export const deletePosts = (ids: string[]) => bulkCall('/admin/recruitment-posts/delete-many', { ids });

/* ---------- Công khai (trang khách) ---------- */

export async function listPublicPosts(category: RecruitmentCategory | null, signal?: AbortSignal): Promise<RecruitmentPost[]> {
  const qs = category ? `?category=${category}` : '';
  return asRows(await request(`/public/recruitment-posts${qs}`, { signal })).map(toPost);
}

export const getPublicPost = async (id: string, signal?: AbortSignal): Promise<RecruitmentPost> =>
  toPost(asRow(await request(`/public/recruitment-posts/${encodeURIComponent(id)}`, { signal })));
