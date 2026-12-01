import { Link } from 'react-router-dom';
import { CATEGORIES, CATEGORY_LABEL } from '@/entities/recruitment';
import type { RecruitmentCategory } from '@/entities/recruitment';
import { ROUTES } from '@/shared/config';
import { cx } from '@/shared/ui';
import { CATEGORY_PARAM } from './params';
import s from './Recruitment.module.css';

/** Hai nút khối (Khối văn phòng / Lái xe tuyến): ở trang chi tiết cũng hiện, bấm về danh sách đúng khối. */
export function CategoryTabs({ active }: { active: RecruitmentCategory }) {
  return (
    <nav className={s.tabs} aria-label="Khối tuyển dụng">
      {CATEGORIES.map((c) => (
        <Link key={c} to={`${ROUTES.customerRecruitment}?${CATEGORY_PARAM}=${c}`} className={cx(s.tab, c === active && s.tabOn)} aria-current={c === active ? 'page' : undefined}>
          {CATEGORY_LABEL[c]}
        </Link>
      ))}
    </nav>
  );
}
