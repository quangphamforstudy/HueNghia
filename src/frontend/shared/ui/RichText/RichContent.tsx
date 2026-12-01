import { contentToHtml } from '@/shared/lib/sanitizeHtml';
import s from './richText.module.css';

/**
 * Hiển thị nội dung HTML do nhân sự soạn (bài tuyển dụng…). HTML luôn được lọc theo danh sách cho phép (sanitizeHtml) ngay trước khi
 * đưa vào trang — kể cả khi backend lỡ lưu HTML bẩn. Bài cũ chỉ là văn bản thường thì tách đoạn như trước.
 */
export function RichContent({ html, className, emptyText = 'Chưa có nội dung chi tiết.' }: { html: string; className?: string; emptyText?: string }) {
  const safe = contentToHtml(html);
  if (!safe) return <p className={s.empty}>{emptyText}</p>;
  return <div className={`${s.prose} ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: safe }} />;
}
