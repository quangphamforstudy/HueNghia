import { Link, useSearchParams } from 'react-router-dom';
import { parseCategory, recruitmentQueries, splitPublic } from '@/entities/recruitment';
import type { RecruitmentPost } from '@/entities/recruitment';
import { useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate } from '@/shared/lib';
import { CALENDAR } from '@/shared/ui/icons';
import { CategoryTabs } from './CategoryTabs';
import { PostImage } from './PostImage';
import { CATEGORY_PARAM } from './params';
import s from './Recruitment.module.css';

const postPath = (p: RecruitmentPost) => `${ROUTES.customerRecruitment}/${encodeURIComponent(p.id)}`;

const DateLine = ({ date }: { date: string }) => (
  <span className={s.date}>
    {CALENDAR}
    {formatDate(date)}
  </span>
);

function SectionTitle({ children }: { children: string }) {
  return (
    <div className={s.sectionTitle}>
      <span className={s.diamond} aria-hidden="true" />
      <h2>{children}</h2>
      <span className={s.bar} aria-hidden="true" />
    </div>
  );
}

/** Trang Tuyển dụng của khách: chọn khối, "Tin nổi bật" (thẻ có ảnh) và "Tất cả" (danh sách). Chỉ đọc bài đang hiển thị. */
export function CustomerRecruitmentPage() {
  const [params] = useSearchParams();
  const category = parseCategory(params.get(CATEGORY_PARAM)) ?? 'office';
  const res = useQuery(recruitmentQueries.publicPosts(category));
  const { featured, all } = res.status === 'success' ? splitPublic(res.data) : { featured: [], all: [] };

  return (
    <div className={s.page}>
      <div className={s.container}>
        <header className={s.head}>
          <h1>Tuyển dụng</h1>
          <p>Cùng Nhà xe Huệ Nghĩa xây dựng đội ngũ — xem các vị trí đang tuyển theo từng khối.</p>
        </header>
        <CategoryTabs active={category} />

        {res.status === 'loading' && (
          <div className={s.state} role="status">
            Đang tải tin tuyển dụng…
          </div>
        )}
        {res.status === 'error' && (
          <div className={s.state} role="alert">
            {res.message}{' '}
            <button type="button" className={s.linkBtn} onClick={res.reload}>
              Thử lại
            </button>
          </div>
        )}
        {res.status === 'success' && all.length === 0 && <div className={s.state}>Hiện chưa có thông báo tuyển dụng nào ở mục này. Vui lòng quay lại sau.</div>}

        {featured.length > 0 && (
          <section aria-label="Tin nổi bật">
            <SectionTitle>Tin nổi bật</SectionTitle>
            <ul className={s.featured}>
              {featured.map((p) => (
                <li key={p.id}>
                  <Link to={postPath(p)} className={s.card}>
                    <span className={s.cardImg}>
                      <PostImage src={p.image} />
                    </span>
                    <span className={s.cardBody}>
                      <h3>{p.title}</h3>
                      {p.excerpt && <p>{p.excerpt}</p>}
                      <DateLine date={p.date} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {all.length > 0 && (
          <section aria-label="Tất cả tin tuyển dụng">
            <SectionTitle>Tất cả</SectionTitle>
            <ul className={s.list}>
              {all.map((p) => (
                <li key={p.id}>
                  <Link to={postPath(p)} className={s.row}>
                    <span className={s.thumb}>
                      <PostImage src={p.image} />
                    </span>
                    <span className={s.rowBody}>
                      <h3>{p.title}</h3>
                      <DateLine date={p.date} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
