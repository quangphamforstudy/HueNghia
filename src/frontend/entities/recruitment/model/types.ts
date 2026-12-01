/**
 * Thông báo tuyển dụng — model frontend ánh xạ Plan/ERD_TuyenDung: bảng `recruitment_posts`. Admin (Nhân sự › Thông báo tuyển dụng)
 * thêm / sửa / ẩn / xoá; trang khách hàng chỉ ĐỌC bài `active`. `id` dạng `rc_xxxx` do FRONTEND sinh khi tạo (ERD: "sinh ở client").
 */

/** recruitment_posts.category: Khối văn phòng / Lái xe tuyến. */
export type RecruitmentCategory = 'office' | 'driver';

/** recruitment_posts.status: active = hiện trên trang khách, hidden = ẩn (thay cho cờ active cũ). */
export type RecruitmentStatus = 'active' | 'hidden';

export interface RecruitmentPost {
  id: string;
  title: string;
  category: RecruitmentCategory;
  /** Mô tả ngắn hiện trên thẻ bài đăng. */
  excerpt: string;
  /** Nội dung chi tiết — HTML do trình soạn thảo tạo (luôn lọc bằng sanitizeHtml trước khi hiển thị). Danh sách công khai có thể để rỗng. */
  content: string;
  /** Ảnh bài đăng: data URL hoặc rỗng (chưa có ảnh). */
  image: string;
  /** YYYY-MM-DD */
  date: string;
  status: RecruitmentStatus;
  /** Tin nổi bật. */
  featured: boolean;
}

/** Dữ liệu form thêm / sửa bài. */
export type RecruitmentInput = Omit<RecruitmentPost, 'id'>;

/** Bộ lọc trang Admin (lọc ở trình duyệt trên danh sách đã tải). '' = không lọc. */
export interface RecruitmentFilters {
  search: string;
  category: '' | RecruitmentCategory;
  status: '' | RecruitmentStatus;
}
