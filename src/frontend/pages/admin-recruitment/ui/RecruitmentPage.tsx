import { useMemo, useState } from 'react';
import { CATEGORY_LABEL, countPosts, filterPosts, isSafeImage, recruitmentApi, recruitmentQueries } from '@/entities/recruitment';
import type { RecruitmentCategory, RecruitmentPost, RecruitmentStatus } from '@/entities/recruitment';
import { dataOr, settleBulk, useQuery } from '@/shared/api';
import { BULK_CONCURRENCY, formatDate, usePaged, useSelection } from '@/shared/lib';
import {
  ak,
  BulkBar,
  bulkDeleteRequest,
  ConfirmModal,
  cx,
  FilterField,
  RowMenu,
  runWithToast,
  SearchSelect,
  SectionBlock,
  StateRows,
  StatusBadge,
  TableFooter,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import { MEGAPHONE } from '@/shared/ui/icons';
import { PostModal } from './PostModal';
import s from './RecruitmentPage.module.css';

type CategoryFilter = '' | RecruitmentCategory;
type StatusFilter = '' | RecruitmentStatus;

const CATEGORY_OPTIONS = [
  { value: '' as CategoryFilter, label: 'Khối — Tất cả' },
  { value: 'office' as CategoryFilter, label: CATEGORY_LABEL.office },
  { value: 'driver' as CategoryFilter, label: CATEGORY_LABEL.driver },
];
const STATUS_OPTIONS = [
  { value: '' as StatusFilter, label: 'Trạng thái — Tất cả' },
  { value: 'active' as StatusFilter, label: 'Đang hiển thị' },
  { value: 'hidden' as StatusFilter, label: 'Đang ẩn' },
];

function Thumb({ post }: { post: RecruitmentPost }) {
  return isSafeImage(post.image) ? <img className={s.thumb} src={post.image} alt="" loading="lazy" /> : <span className={cx(s.thumb, s.thumbEmpty)}>{MEGAPHONE}</span>;
}

/** Nhân sự › Thông báo tuyển dụng: danh sách bài hiển thị ở trang khách hàng (Khối văn phòng / Lái xe tuyến) — thêm, sửa, ẩn / hiện, nổi bật, xoá. */
export function RecruitmentPage() {
  const posts = useQuery(recruitmentQueries.posts());
  const all = dataOr(posts, []);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('');
  const [status, setStatus] = useState<StatusFilter>('');
  const sel = useSelection<string>();
  const [editing, setEditing] = useState<RecruitmentPost | null | undefined>(undefined);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const filtered = useMemo(() => filterPosts(all, { search, category, status }), [all, search, category, status]);
  const counts = useMemo(() => countPosts(all), [all]);
  const paged = usePaged(filtered, JSON.stringify([search, category, status]));
  const picked = filtered.filter((p) => sel.selected.has(p.id));
  const allChecked = paged.pageItems.length > 0 && paged.pageItems.every((p) => sel.selected.has(p.id));

  const remove = (list: RecruitmentPost[]) =>
    setConfirm(
      bulkDeleteRequest({
        title: 'Xoá bài tuyển dụng',
        noun: 'bài tuyển dụng',
        items: list,
        name: (p) => p.title,
        concurrency: BULK_CONCURRENCY,
        removeMany: (ps) =>
          settleBulk(
            ps,
            (p) => p.id,
            (c) => recruitmentApi.deletePosts(c.map((p) => p.id)),
          ),
        onDone: () => {
          sel.clear();
          posts.reload();
        },
      }),
    );

  const toggleStatus = async (p: RecruitmentPost) => {
    const hide = p.status === 'active';
    if (await runWithToast(() => recruitmentApi.setStatus(p.id, hide ? 'hidden' : 'active'), hide ? 'Đã ẩn bài khỏi trang khách hàng.' : 'Đã hiện bài trên trang khách hàng.')) posts.reload();
  };
  const toggleFeatured = async (p: RecruitmentPost) => {
    if (await runWithToast(() => recruitmentApi.setFeatured(p.id, !p.featured), p.featured ? 'Đã bỏ khỏi Tin nổi bật.' : 'Đã đánh dấu Tin nổi bật.')) posts.reload();
  };

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm" size="searchSm">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tiêu đề, mô tả ngắn…" />
        </FilterField>
        <FilterField label="Khối" size="grow">
          <SearchSelect value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />
        </FilterField>
        <FilterField label="Trạng thái" size="grow">
          <SearchSelect value={status} onChange={setStatus} options={STATUS_OPTIONS} />
        </FilterField>
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={() => {
              setSearch('');
              setCategory('');
              setStatus('');
            }}
          >
            Đặt lại
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => setEditing(null)}>
            + Thêm bài tuyển dụng
          </button>
        </ToolbarActions>
      </Toolbar>

      <SectionBlock
        title="Danh sách bài tuyển dụng"
        count={`Hiển thị ${filtered.length} / ${counts.total} bài · ${counts.office} văn phòng · ${counts.driver} lái xe · ${counts.active} đang hiển thị`}
      >
        <table className={cx(ak.table, s.table)}>
          <thead>
            <tr>
              <th className={ak.colStt} style={{ width: 56 }}>
                STT
              </th>
              <th style={{ width: 92 }}>Ảnh</th>
              <th>Tiêu đề &amp; mô tả ngắn</th>
              <th style={{ width: 140 }}>Khối</th>
              <th className={ak.colDate} style={{ width: 120 }}>
                Ngày đăng
              </th>
              <th className={ak.colStatus} style={{ width: 130 }}>
                Trạng thái
              </th>
              <th className={ak.rowActions} style={{ width: 120 }}>
                Thao tác
              </th>
              <th className={ak.colCheck}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả trong trang"
                  checked={allChecked}
                  disabled={!paged.pageItems.length}
                  onChange={(e) => (e.target.checked ? sel.addMany : sel.removeMany)(paged.pageItems.map((p) => p.id))}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={posts} onRetry={posts.reload} colSpan={8} count={filtered.length} empty={search || category || status ? 'Không tìm thấy bài tuyển dụng nào phù hợp.' : 'Chưa có bài tuyển dụng nào.'}>
              {paged.pageItems.map((p, i) => {
                const checked = sel.selected.has(p.id);
                return (
                  <tr key={p.id} className={checked ? ak.selectedRow : undefined}>
                    <td className={ak.colStt} style={{ fontWeight: 700 }}>
                      {paged.start + i + 1}
                    </td>
                    <td>
                      <Thumb post={p} />
                    </td>
                    <td>
                      <div className={s.title}>
                        <span>{p.title}</span>
                        {p.featured && <span className={s.featured}>★ Nổi bật</span>}
                      </div>
                      <div className={s.excerpt}>{p.excerpt || 'Chưa có mô tả ngắn'}</div>
                    </td>
                    <td>
                      <span className={cx(s.cat, p.category === 'driver' && s.catDriver)}>{CATEGORY_LABEL[p.category]}</span>
                    </td>
                    <td className={ak.colDate}>{formatDate(p.date)}</td>
                    <td className={ak.colStatus}>
                      <StatusBadge tone={p.status === 'active' ? 'on' : 'off'}>{p.status === 'active' ? 'Đang hiển thị' : 'Đang ẩn'}</StatusBadge>
                    </td>
                    <td className={ak.rowActions}>
                      <RowMenu
                        items={[
                          { label: 'Sửa', onClick: () => setEditing(p) },
                          { label: p.featured ? 'Bỏ khỏi Tin nổi bật' : 'Đánh dấu Tin nổi bật', onClick: () => void toggleFeatured(p) },
                          { label: p.status === 'active' ? 'Ẩn khỏi trang khách hàng' : 'Hiện lên trang khách hàng', onClick: () => void toggleStatus(p) },
                          { label: 'Xoá', danger: true, onClick: () => remove([p]) },
                        ]}
                      />
                    </td>
                    <td className={ak.colCheck}>
                      <input type="checkbox" aria-label={`Chọn ${p.title}`} checked={checked} onChange={(e) => sel.toggle(p.id, e.target.checked)} />
                    </td>
                  </tr>
                );
              })}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>

      {picked.length > 0 && (
        <BulkBar hint={`Đã chọn ${picked.length} bài`}>
          <button type="button" className={ak.btn} onClick={sel.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => remove(picked)}>
            Xoá các bài đã chọn
          </button>
        </BulkBar>
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editing !== undefined && (
        <PostModal
          post={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            posts.reload();
          }}
        />
      )}
    </>
  );
}
