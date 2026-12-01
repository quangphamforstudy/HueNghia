import { useMemo, useState } from 'react';
import { DeletedBadge, layoutDeleteBlock, SeatMiniPreview, transportApi, transportQueries } from '@/entities/transport';
import type { SeatLayout } from '@/entities/transport';
import { allLoaded, dataOr, useQuery } from '@/shared/api';
import { matchTri, triOptions, usePaged, BULK_CONCURRENCY } from '@/shared/lib';
import type { TriState } from '@/shared/lib';
import {
  ak,
  ConfirmModal,
  cx,
  FilterField,
  guardedDeleteRequest,
  QueryNotice,
  runWithToast,
  SearchSelect,
  showToast,
  StatusBadge,
  TableFooter,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import { SeatLayoutEditor } from './SeatLayoutEditor';
import styles from './SeatLayoutsPage.module.css';

/** Số thẻ sơ đồ mỗi trang. */
const CARD_PAGE_SIZES = [12, 24, 48];

/**
 * Thiết lập vận tải > Sơ đồ ghế — danh sách thẻ sơ đồ (bảng seat_layouts + layout_seats).
 * Bố cục như renderSeatLayoutsView() (admin-seat-layouts.js) của source cũ. Khác bản cũ: có bộ lọc "Đã xóa" + nút Khôi phục
 * (mặc định chỉ hiện sơ đồ chưa xóa), và xóa là CHẶN CỨNG khi sơ đồ còn là mặc định của loại xe.
 */
export function SeatLayoutsPage() {
  const layoutsQ = useQuery(transportQueries.seatLayouts());
  const typesQ = useQuery(transportQueries.vehicleTypes());
  const vehiclesQ = useQuery(transportQueries.vehicles());
  const types = dataOr(typesQ, []);
  const vehicles = dataOr(vehiclesQ, []);
  // Loại xe và xe cho biết sơ đồ đang được dùng → chưa tải xong thì không cho tắt/xóa (tránh cảnh báo "không ai dùng" sai).
  const related = [
    { label: 'danh sách loại xe', state: typesQ, reload: typesQ.reload },
    { label: 'danh sách xe', state: vehiclesQ, reload: vehiclesQ.reload },
  ];
  const ready = allLoaded(typesQ, vehiclesQ);
  const openEditor = (l: SeatLayout | null) => setEditing(l);
  const NOT_READY = 'Chưa tải xong loại xe và danh sách xe — vui lòng đợi hoặc bấm Thử lại.';
  // Sơ đồ đang được dùng: là sơ đồ mặc định của loại xe (chưa xoá); xe dùng sơ đồ qua loại xe của nó.
  const usage = (id: number) => {
    const typeIds = new Set(types.filter((t) => t.defaultLayoutId === id && t.deletedAt === null).map((t) => t.id));
    return { types: typeIds.size, vehicles: vehicles.filter((v) => typeIds.has(v.vehicleTypeId)).length };
  };
  const usageNote = (id: number) => {
    const u = usage(id);
    return u.types || u.vehicles ? `Sơ đồ đang được dùng bởi ${u.types} loại xe và ${u.vehicles} xe.` : '';
  };
  const all = dataOr(layoutsQ, []);
  const [search, setSearch] = useState('');
  const [deck, setDeck] = useState<TriState>('');
  const [active, setActive] = useState<TriState>('');
  const [deleted, setDeleted] = useState<TriState>('false');
  const [editing, setEditing] = useState<SeatLayout | null | undefined>(undefined);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return all.filter((l) => {
      if (kw && !`${l.name} ${l.seats.length} ${l.description}`.toLowerCase().includes(kw)) return false;
      if (!matchTri(deck, l.isDoubleDeck)) return false;
      if (!matchTri(active, l.isActive)) return false;
      if (!matchTri(deleted, l.deletedAt !== null)) return false;
      return true;
    });
  }, [all, search, deck, active, deleted]);
  // Phân trang thẻ (lưới nhiều cột → bội số 12 để hàng cuối không lẻ); đổi bộ lọc → về trang 1.
  const paged = usePaged(filtered, JSON.stringify([search, deck, active, deleted]), CARD_PAGE_SIZES[0]);

  const toggle = async (l: SeatLayout) => {
    if (!ready) return showToast(NOT_READY, 'warning');
    const note = usageNote(l.id);
    if (l.isActive && note) {
      return setConfirm({
        title: 'Tắt sơ đồ ghế',
        message: `${note}\nTắt sơ đồ thì không chọn được cho loại xe/xe mới, các loại xe và xe hiện có vẫn giữ nguyên. Tiếp tục tắt?`,
        confirmLabel: 'Tắt',
        run: async () => {
          await transportApi.setSeatLayoutActive(l.id, false);
          showToast('Đã cập nhật trạng thái.');
          layoutsQ.reload();
        },
      });
    }
    if (await runWithToast(() => transportApi.setSeatLayoutActive(l.id, !l.isActive), 'Đã cập nhật trạng thái.')) layoutsQ.reload();
  };
  // Chặn cứng: sơ đồ còn là mặc định của loại xe chưa xóa thì không xóa được, chỉ Tắt (xem model/usage.ts).
  const remove = (l: SeatLayout) => {
    if (!ready) return showToast(NOT_READY, 'warning');
    setConfirm(
      guardedDeleteRequest({
        title: 'Xoá sơ đồ ghế',
        noun: 'sơ đồ',
        // Các mục độc lập (không có thứ tự ▲▼, không đụng tới tiền) → xoá song song.
        concurrency: BULK_CONCURRENCY,
        items: [l],
        name: (x) => x.name,
        block: (x) => layoutDeleteBlock(x, types),
        remove: (x) => transportApi.deleteSeatLayout(x.id),
        disable: { isActive: (x) => x.isActive, run: (x) => transportApi.setSeatLayoutActive(x.id, false) },
        onDone: () => layoutsQ.reload(),
      }),
    );
  };
  const restore = async (l: SeatLayout) => {
    if (await runWithToast(() => transportApi.restoreSeatLayout(l.id), `Đã khôi phục sơ đồ "${l.name}".`)) layoutsQ.reload();
  };

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên sơ đồ, số ghế..." />
        </FilterField>
        <FilterField label="Số tầng" size="select">
          <SearchSelect value={deck} onChange={setDeck} options={triOptions('Tất cả', '2 tầng', '1 tầng')} />
        </FilterField>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect value={active} onChange={setActive} options={triOptions('Tất cả', 'Kích hoạt', 'Tắt')} />
        </FilterField>
        <FilterField label="Đã xóa" size="select">
          <SearchSelect value={deleted} onChange={setDeleted} options={triOptions('Tất cả', 'Đã xóa', 'Chưa xóa', { falseFirst: true })} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => openEditor(null)}>
            + Tạo sơ đồ mới
          </button>
        </ToolbarActions>
      </Toolbar>

      <QueryNotice queries={related} />

      <div className={styles.cardGrid} aria-busy={layoutsQ.status === 'loading' || undefined}>
        {layoutsQ.status === 'loading' && <div className={styles.empty}>Đang tải dữ liệu...</div>}
        {layoutsQ.status === 'error' && (
          <div className={styles.empty}>
            <div>{layoutsQ.message}</div>
            <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={layoutsQ.reload}>
              Thử lại
            </button>
          </div>
        )}
        {layoutsQ.status === 'success' && !filtered.length && <div className={styles.empty}>Không tìm thấy sơ đồ ghế xe nào.</div>}
        {layoutsQ.status === 'success' &&
          paged.pageItems.map((l) => {
            return (
              <article key={l.id} className={styles.card} style={l.deletedAt !== null ? { opacity: 0.72 } : undefined}>
                <div className={styles.cardHead}>
                  <div className={styles.cardTitle}>{l.name}</div>
                  <div className={styles.badges}>
                    {l.deletedAt !== null ? (
                      <DeletedBadge deleted />
                    ) : (
                      <StatusBadge tone={l.isActive ? 'on' : 'off'}>{l.isActive ? 'Kích hoạt' : 'Tắt'}</StatusBadge>
                    )}
                    <span className={styles.deckBadge} style={{ color: l.isDoubleDeck ? 'var(--red)' : '#0284C7' }}>
                      {l.isDoubleDeck ? '2 tầng' : '1 tầng'}
                    </span>
                  </div>
                </div>
                <div className={styles.preview}>
                  <SeatMiniPreview layout={l} />
                </div>
                {l.description && <div className={styles.desc}>{l.description}</div>}
                <div className={styles.actions}>
                  {l.deletedAt !== null ? (
                    <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnPrimary)} onClick={() => restore(l)}>
                      Khôi phục
                    </button>
                  ) : (
                    <>
                      <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnPrimary)} onClick={() => openEditor(l)}>
                        Sửa / Vẽ sơ đồ
                      </button>
                      <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={() => toggle(l)}>
                        {l.isActive ? 'Tắt' : 'Bật'}
                      </button>
                      <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnDanger)} onClick={() => remove(l)}>
                        Xoá
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
      </div>
      {layoutsQ.status === 'success' && paged.total > 0 && (
        <TableFooter
          page={paged.page}
          pageSize={paged.pageSize}
          total={paged.total}
          pageSizes={CARD_PAGE_SIZES}
          onPage={paged.setPage}
          onPageSize={paged.setPageSize}
        />
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editing !== undefined && (
        <SeatLayoutEditor
          layout={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            layoutsQ.reload();
          }}
        />
      )}
    </>
  );
}
