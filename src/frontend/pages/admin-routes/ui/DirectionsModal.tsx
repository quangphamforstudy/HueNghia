import { useEffect, useRef, useState } from 'react';
import { byOrder, directionDeleteBlock, networkApi, validateDirection } from '@/entities/network';
import type { Direction, DirectionInput, Region, Route } from '@/entities/network';
import { useExclusiveAction, withStaleNotice } from '@/shared/api';
import { formatDateTime } from '@/shared/lib';
import { AdminModal, ak, cx, EDIT_ICON, FormSection, runWithToast, SearchSelect, showToast } from '@/shared/ui';
import styles from './RoutesPage.module.css';

const toInput = (d: Direction | null): DirectionInput =>
  d
    ? { label: d.label, fromRegionId: d.fromRegionId, toRegionId: d.toRegionId, viaRegionIds: [...d.viaRegionIds], active: d.active }
    : { label: '', fromRegionId: null, toRegionId: null, viaRegionIds: [], active: true };

/**
 * Một hướng = một khung 2 dòng: (1) ▲▼ thứ tự, tên, mã tự sinh, nút; (2) lộ trình tỉnh đi → các tỉnh đi qua theo thứ tự → tỉnh đến.
 * `dir = null` là khung thêm mới (không có ▲▼).
 */
function DirectionRow({
  dir,
  regions,
  routes,
  canUp,
  canDown,
  order,
  onChanged,
}: {
  dir: Direction | null;
  regions: Region[];
  routes: Route[];
  canUp: boolean;
  canDown: boolean;
  /** Khoá dùng chung cho ▲▼ của mọi hướng trong modal (R4). */
  order: { busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> };
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState<DirectionInput>(toInput(dir));
  const [armed, setArmed] = useState(false);
  // Đang chọn thêm tỉnh đi qua (bấm nút + bên cạnh danh sách) → hiện ô chọn và mở sẵn danh sách tỉnh.
  const [addingVia, setAddingVia] = useState(false);
  const viaPickRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (addingVia) viaPickRef.current?.querySelector('input')?.focus();
  }, [addingVia]);
  const set = <K extends keyof DirectionInput>(key: K, value: DirectionInput[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const addVia = (v: string) => {
    if (v) set('viaRegionIds', [...draft.viaRegionIds, Number(v)]);
    setAddingVia(false);
  };

  const name = (id: number) => regions.find((r) => r.id === id)?.name ?? '';
  // Chỉ tỉnh đang bật; tỉnh đang chọn (kể cả đã tắt) vẫn giữ để không mất dữ liệu.
  const regionOptions = (current: number | null, placeholder: string) => [
    { value: '', label: placeholder },
    ...[...regions]
      .sort(byOrder)
      .filter((r) => r.active || r.id === current)
      .map((r) => ({ value: String(r.id), label: r.name })),
  ];
  const viaOptions = [
    { value: '', label: '+ Thêm tỉnh đi qua' },
    ...[...regions]
      .sort(byOrder)
      .filter((r) => r.active && r.id !== draft.fromRegionId && r.id !== draft.toRegionId && !draft.viaRegionIds.includes(r.id))
      .map((r) => ({ value: String(r.id), label: r.name })),
  ];

  const save = async () => {
    const found = validateDirection(draft);
    const first = Object.values(found)[0];
    if (first) return showToast(first, 'warning');
    if (
      !(await runWithToast(
        () => (dir ? withStaleNotice(() => networkApi.updateDirection(dir.id, draft, dir.updatedAt), 'Hướng', onChanged) : networkApi.createDirection(draft)),
        dir ? 'Đã lưu hướng.' : 'Đã thêm hướng.',
      ))
    )
      return;
    if (!dir) setDraft(toInput(null));
    onChanged();
  };
  const toggle = async () => {
    if (dir && (await runWithToast(() => networkApi.setDirectionActive(dir.id, !dir.active), dir.active ? 'Đã tắt hướng.' : 'Đã bật hướng.'))) onChanged();
  };
  const move = (delta: -1 | 1) =>
    order.run(async () => {
      if (dir && (await runWithToast(() => networkApi.moveDirection(dir.id, delta), 'Đã đổi thứ tự.'))) onChanged();
    });
  const remove = async () => {
    if (!dir) return;
    const why = directionDeleteBlock(dir, routes);
    if (why) return showToast(why, 'warning');
    if (!armed) return setArmed(true);
    if (await runWithToast(() => networkApi.deleteDirection(dir.id), 'Đã xoá hướng.')) onChanged();
  };

  return (
    <div className={cx(styles.dirRow, !dir && styles.dirNew, dir && !dir.active && styles.dirOff)}>
      <div className={styles.dirTop}>
        {dir ? (
          <span className={styles.mv}>
            <button type="button" aria-label="Lên" title="Lên" disabled={!canUp || order.busy} onClick={() => move(-1)}>
              ▲
            </button>
            <button type="button" aria-label="Xuống" title="Xuống" disabled={!canDown || order.busy} onClick={() => move(1)}>
              ▼
            </button>
          </span>
        ) : (
          <span />
        )}
        <div className={cx(ak.fld, ak.fldFlush, styles.dirName)}>
          <input
            aria-label="Tên hướng"
            value={draft.label}
            onChange={(e) => set('label', e.target.value)}
            placeholder={dir ? undefined : 'Tên hướng mới — VD: Sài Gòn - An Giang'}
          />
        </div>
        <span className={styles.dirActs}>
          <button type="button" className={cx(ak.btn, ak.btnSm, !dir && ak.btnPrimary)} onClick={save}>
            {dir ? 'Lưu' : '+ Thêm hướng'}
          </button>
          {dir && (
            <>
              <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={toggle}>
                {dir.active ? 'Tắt' : 'Bật'}
              </button>
              <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnDanger)} onClick={remove}>
                {armed ? 'Xác nhận xoá' : 'Xoá'}
              </button>
            </>
          )}
        </span>
      </div>
      <div className={styles.dirPath}>
        <div className={styles.dirCell}>
          <span className={styles.dirLabel}>Tỉnh đi</span>
          <SearchSelect
            value={draft.fromRegionId == null ? '' : String(draft.fromRegionId)}
            onChange={(v) => set('fromRegionId', v ? Number(v) : null)}
            options={regionOptions(draft.fromRegionId, '— Chọn tỉnh đi —')}
          />
        </div>
        <div className={styles.dirCell}>
          <span className={styles.dirLabel}>Tỉnh đi qua (theo thứ tự)</span>
          {draft.viaRegionIds.length ? (
            <>
              {/* Đã có tỉnh đi qua: khung danh sách theo thứ tự + nút "+" bên cạnh để chọn thêm. */}
              <div className={styles.viaBox}>
                <ol className={styles.viaList} aria-label="Các tỉnh đi qua theo thứ tự">
                  {draft.viaRegionIds.map((id, i) => (
                    <li key={id} className={styles.viaItem}>
                      <span>
                        {i + 1}. {name(id)}
                      </span>
                      <button
                        type="button"
                        className={styles.chipX}
                        title="Bỏ tỉnh đi qua"
                        aria-label={`Bỏ ${name(id)}`}
                        onClick={() =>
                          set(
                            'viaRegionIds',
                            draft.viaRegionIds.filter((_, k) => k !== i),
                          )
                        }
                      >
                        &times;
                      </button>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  className={styles.viaPlus}
                  title={viaOptions.length > 1 ? 'Thêm tỉnh đi qua' : 'Không còn tỉnh nào để thêm'}
                  aria-label="Thêm tỉnh đi qua"
                  disabled={viaOptions.length <= 1}
                  onClick={() => setAddingVia(true)}
                >
                  +
                </button>
              </div>
              {addingVia && (
                <div ref={viaPickRef} className={styles.viaPick} onBlur={() => setAddingVia(false)}>
                  {/* Bỏ dòng gợi ý đầu ("+ Thêm tỉnh đi qua") vì đang ở chế độ thêm: danh sách chỉ còn các tỉnh chọn được. */}
                  <SearchSelect value="" onChange={addVia} options={viaOptions.slice(1)} />
                </div>
              )}
            </>
          ) : (
            // Chưa có tỉnh đi qua: chỉ một ô chọn như các ô Tỉnh đi / Tỉnh đến.
            <SearchSelect value="" onChange={addVia} options={viaOptions} />
          )}
        </div>
        <div className={styles.dirCell}>
          <span className={styles.dirLabel}>Tỉnh đến</span>
          <SearchSelect
            value={draft.toRegionId == null ? '' : String(draft.toRegionId)}
            onChange={(v) => set('toRegionId', v ? Number(v) : null)}
            options={regionOptions(draft.toRegionId, '— Chọn tỉnh đến —')}
          />
        </div>
      </div>
      <div className={styles.dirAudit}>
        {dir ? (
          <>
            Mã: <b className={ak.mono}>{dir.code}</b>
            {!dir.active && ' · Đã tắt'}
            {dir.updatedAt &&
              ` · Tạo: ${formatDateTime(dir.createdAt)} · ${dir.createdByName || '—'} — Sửa: ${formatDateTime(dir.updatedAt)} · ${dir.updatedByName || '—'}`}
          </>
        ) : (
          'Mã hướng tự sinh khi lưu.'
        )}
      </div>
    </div>
  );
}

/** "Cập nhật hướng" — thêm / sửa (tên + tỉnh đi + tỉnh đi qua + tỉnh đến) / ▲▼ thứ tự / bật-tắt / xoá mọi hướng trong một modal. Mã hướng backend tự sinh. */
export function DirectionsModal({
  directions,
  regions,
  routes,
  onClose,
  onChanged,
}: {
  directions: Direction[];
  regions: Region[];
  routes: Route[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const list = [...directions].sort(byOrder);
  const order = useExclusiveAction();
  return (
    <AdminModal
      title="Cập nhật hướng"
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      hideActions
      titleExtra={
        // Mỗi thao tác đã ghi ngay nên không cần nút Lưu chung; dấu tích = xong, đóng form.
        <button type="button" className={styles.doneBtn} onClick={onClose} aria-label="Xong" title="Xong">
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </button>
      }
    >
      <FormSection>Các hướng hiện có ({list.length})</FormSection>
      <div className={styles.dirList}>
        {list.map((d, i) => (
          <DirectionRow
            key={`${d.id}:${d.label}:${d.fromRegionId}:${d.toRegionId}:${d.viaRegionIds.join()}:${d.active}`}
            dir={d}
            regions={regions}
            routes={routes}
            canUp={i > 0}
            canDown={i < list.length - 1}
            order={order}
            onChanged={onChanged}
          />
        ))}
        {!list.length && <div className={ak.hintInline}>Chưa có hướng nào.</div>}
      </div>
      {/* Khu thêm mới tách riêng: đường kẻ ngăn + tiêu đề + khung nền khác màu, để không lẫn với các hướng đang có. */}
      <div className={styles.dirAddSection}>
        <FormSection>Thêm hướng mới</FormSection>
        <DirectionRow dir={null} regions={regions} routes={routes} canUp={false} canDown={false} order={order} onChanged={onChanged} />
      </div>
    </AdminModal>
  );
}
