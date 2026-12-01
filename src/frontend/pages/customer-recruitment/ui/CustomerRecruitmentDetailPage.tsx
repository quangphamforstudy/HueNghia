import { Link, useParams } from 'react-router-dom';
import { CATEGORY_LABEL, isSafeImage, recruitmentQueries, sortNewest } from '@/entities/recruitment';
import { storefrontQueries } from '@/entities/storefront';
import { useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate } from '@/shared/lib';
import { RichContent } from '@/shared/ui';
import { CALENDAR, PHONE } from '@/shared/ui/icons';
import { CategoryTabs } from './CategoryTabs';
import { PostImage } from './PostImage';
import s from './Recruitment.module.css';

const ASIDE_LIMIT = 6;

/** Bài tuyển dụng dạng bài báo: nội dung đầy đủ bên trái, "Tin tuyển dụng khác" bên phải. Bài ẩn / đã xoá → thông báo không tìm thấy. */
export function CustomerRecruitmentDetailPage() {
  const { postId = '' } = useParams();
  const post = useQuery(recruitmentQueries.publicPost(postId));
  const others = useQuery(recruitmentQueries.publicPosts(null));
  const site = useQuery(storefrontQueries.site());
  const hotline = site.status === 'success' ? site.data.hotline : '';

  if (post.status === 'loading')
    return (
      <div className={s.page}>
        <div className={s.container}>
          <div className={s.state} role="status">
            Đang tải bài tuyển dụng…
          </div>
        </div>
      </div>
    );
  if (post.status === 'error')
    return (
      <div className={s.page}>
        <div className={s.container}>
          <div className={s.state} role="alert">
            Không tìm thấy bài tuyển dụng này, có thể bài đã bị gỡ. <Link to={ROUTES.customerRecruitment}>Quay lại danh sách tuyển dụng</Link>
            {' · '}
            <button type="button" className={s.linkBtn} onClick={post.reload}>
              Thử lại
            </button>
          </div>
        </div>
      </div>
    );

  const p = post.data;
  const aside = others.status === 'success' ? sortNewest(others.data.filter((x) => x.id !== p.id)).slice(0, ASIDE_LIMIT) : [];

  return (
    <div className={s.page}>
      <div className={s.container}>
        <CategoryTabs active={p.category} />
        <div className={s.articleGrid}>
          <article className={s.article}>
            <span className={s.tag}>{CATEGORY_LABEL[p.category]}</span>
            <h1>{p.title}</h1>
            <p className={s.meta}>
              {CALENDAR}
              Đăng ngày {formatDate(p.date)}
            </p>
            {p.excerpt && <p className={s.lede}>{p.excerpt}</p>}
            {isSafeImage(p.image) && (
              <div className={s.articleImg}>
                <PostImage src={p.image} />
              </div>
            )}
            <RichContent html={p.content} />
            {hotline && (
              <a className={s.cta} href={`tel:${hotline.replace(/\s/g, '')}`}>
                {PHONE}
                Liên hệ ứng tuyển: {hotline}
              </a>
            )}
          </article>
          <aside className={s.aside} aria-label="Tin tuyển dụng khác">
            <h2>Tin tuyển dụng khác</h2>
            {aside.length ? (
              <ul>
                {aside.map((x) => (
                  <li key={x.id}>
                    <Link to={`${ROUTES.customerRecruitment}/${encodeURIComponent(x.id)}`} className={s.asideItem}>
                      <span className={s.asideThumb}>
                        <PostImage src={x.image} />
                      </span>
                      <span className={s.asideTitle}>{x.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.asideEmpty}>Chưa có bài tuyển dụng khác.</p>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
