import { isSafeImage } from '@/entities/recruitment';
import { MEGAPHONE } from '@/shared/ui/icons';
import s from './Recruitment.module.css';

/** Ảnh bài đăng; chưa có ảnh (hoặc ảnh không hợp lệ) thì hiện khung gradient + biểu tượng loa, tránh nhìn như ảnh hỏng. Khung do nơi dùng quyết định kích thước. */
export function PostImage({ src }: { src: string }) {
  return isSafeImage(src) ? <img className={s.img} src={src} alt="" loading="lazy" /> : <span className={s.placeholder}>{MEGAPHONE}</span>;
}
