// Public API của entity "recruitment" (thông báo tuyển dụng: Admin quản lý, trang khách hàng chỉ đọc) — các layer trên chỉ import từ đây.
export type { RecruitmentCategory, RecruitmentFilters, RecruitmentInput, RecruitmentPost, RecruitmentStatus } from './model/types';
export { CATEGORIES, CATEGORY_LABEL, countPosts, filterPosts, isSafeImage, newPostId, parseCategory, sortNewest, splitPublic } from './model/lib';
export { EXCERPT_MAX, TITLE_MAX, validateRecruitment } from './model/validation';
export type { Errors, RecruitmentField } from './model/validation';
export * as recruitmentApi from './api/recruitmentApi';
export { recruitmentQueries } from './api/recruitmentQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadRecruitmentMock = () => import('./api/mock/recruitmentMock');
