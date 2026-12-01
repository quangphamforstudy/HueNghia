import { useState } from 'react';
import { byOrder, networkApi, regionDeactivateBlock, regionDeleteBlock, validateRegion } from '@/entities/network';
import type { Direction, Region, Station } from '@/entities/network';
import type { Employee } from '@/entities/staff';
import { useExclusiveAction, withStaleNotice } from '@/shared/api';
import { formatDateTime } from '@/shared/lib';
import { AdminModal, ak, cx, EDIT_ICON, runWithToast, showToast } from '@/shared/ui';
import styles from './StationsPage.module.css';
import { regionStaffBlock } from './staffUsage';

/**
 * "Cập nhật danh mục" — danh mục tỉnh (region): thêm, đổi tên, ▲▼ thứ tự trên quãng đường, bật/tắt, xoá.
 * Mỗi thao tác ghi ngay (không có nút Lưu chung) rồi tải lại danh sách; xoá phải bấm 2 lần ("Xoá" → "Xác nhận xoá").
 */
export function RegionsModal({
  regions,
  stations,
  directions,
  employees,
  onClose,
  onChanged,
}: {
  regions: Region[];
  stations: Station[];
  directions: Direction[];
  employees: Employee[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [names, setNames] = useState<Record<number, string>>({});
  const [newName, setNewName] = useState('');
  const [armed, setArmed] = useState<number | null>(null);
  const list = [...regions].sort(byOrder);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setArmed(null);
    if (await runWithToast(fn, ok)) onChanged();
  };
  // ▲▼ chạy lần lượt (R4).
  const order = useExclusiveAction();
  const move = (id: number, delta: -1 | 1) => order.run(() => run(() => networkApi.moveRegion(id, delta), 'Đã đổi thứ tự.'));
  const fail = (reason: string | null) => {
    if (reason) showToast(reason, 'warning');
    return !!reason;
  };

  const add = async () => {
    const e = validateRegion({ name: newName, active: true });
    if (e.name) return showToast(e.name, 'warning');
    await run(() => networkApi.createRegion({ name: newName, active: true }), 'Đã thêm tỉnh.');
    setNewName('');
  };
  const rename = (r: Region) => {
    const name = names[r.id] ?? r.name;
    const e = validateRegion({ name, active: r.active });
    if (e.name) return showToast(e.name, 'warning');
    // C1: kèm updated_at của dòng đang hiện; lệch → 409 STALE → tải lại danh sách và báo.
    return run(() => withStaleNotice(() => networkApi.updateRegion(r.id, { name, active: r.active }, r.updatedAt), 'Tỉnh', onChanged), 'Đã lưu tỉnh.');
  };
  const toggle = (r: Region) => {
    if (r.active && fail(regionDeactivateBlock(r, stations))) return;
    return run(() => networkApi.setRegionActive(r.id, !r.active), r.active ? 'Đã tắt tỉnh.' : 'Đã bật tỉnh.');
  };
  const remove = (r: Region) => {
    if (fail(regionDeleteBlock(r, stations, directions) ?? regionStaffBlock(r, employees))) return;
    if (armed !== r.id) return setArmed(r.id);
    return run(() => networkApi.deleteRegion(r.id), 'Đã xoá tỉnh.');
  };

  return (
    <AdminModal title="Cập nhật danh mục tỉnh" icon={EDIT_ICON} wide onClose={onClose} cancelLabel="Xong">
      <div className={styles.rgList}>
        {list.map((r, i) => (
          <div key={r.id} className={cx(styles.rgRow, !r.active && styles.rgRowOff)}>
            <span className={styles.mv}>
              <button type="button" aria-label="Lên" title="Lên" disabled={i === 0 || order.busy} onClick={() => move(r.id, -1)}>
                ▲
              </button>
              <button type="button" aria-label="Xuống" title="Xuống" disabled={i === list.length - 1 || order.busy} onClick={() => move(r.id, 1)}>
                ▼
              </button>
            </span>
            <div className={cx(ak.fld, ak.fldFlush, styles.rgName)}>
              <input aria-label="Tên tỉnh" value={names[r.id] ?? r.name} onChange={(e) => setNames((n) => ({ ...n, [r.id]: e.target.value }))} />
            </div>
            <span className={styles.rgMeta} title={r.createdAt ? `Tạo: ${formatDateTime(r.createdAt)} · ${r.createdByName || '—'}` : undefined}>
              Mã: <b className={ak.mono}>{r.code}</b>
              {!r.active && ' · Đã tắt'}
              {r.updatedAt && ` · Sửa: ${formatDateTime(r.updatedAt)} · ${r.updatedByName || '—'}`}
            </span>
            <span className={styles.rgActs}>
              <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={() => rename(r)}>
                Lưu
              </button>
              <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={() => toggle(r)}>
                {r.active ? 'Tắt' : 'Bật'}
              </button>
              <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnDanger)} onClick={() => remove(r)}>
                {armed === r.id ? 'Xác nhận xoá' : 'Xoá'}
              </button>
            </span>
          </div>
        ))}
        {!list.length && <div className={ak.hintInline}>Chưa có tỉnh nào.</div>}
      </div>
      <div className={styles.rgAdd}>
        <div className={cx(ak.fld, ak.fldFlush, styles.rgName)}>
          <input
            aria-label="Tên tỉnh mới"
            placeholder="Tên tỉnh mới"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void add())}
          />
        </div>
        <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={add}>
          + Thêm
        </button>
      </div>
    </AdminModal>
  );
}
