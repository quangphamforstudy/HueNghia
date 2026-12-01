import { useMemo, useState } from 'react';
import { ActiveBadge } from '@/entities/transport';
import { byOrder, directionPath, nameOf, networkApi, networkQueries } from '@/entities/network';
import type { Route } from '@/entities/network';
import { allLoaded, dataOr, describeError, latestById, useExclusiveAction, useQuery, settleBulk } from '@/shared/api';
import { useSelection } from '@/shared/lib';
import {
  ak,
  bulkDeleteRequest,
  BulkBar,
  ConfirmModal,
  cx,
  FilterField,
  LastEditCell,
  QueryNotice,
  RowMenu,
  runWithToast,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import { DirectionsModal } from './DirectionsModal';
import { PickupStationsModal } from './PickupStationsModal';
import { RouteModal } from './RouteModal';
import styles from './RoutesPage.module.css';

const NOT_READY = 'Chưa tải xong hướng, trạm và điểm dừng — vui lòng đợi hoặc bấm Thử lại.';
const COLS = 8;

/**
 * Quản lý vận tải > Tuyến xe — chọn hướng rồi quản lý các tuyến chính của hướng (route + các trạm đi, 1 trạm đến, các trạm có thể nhận thêm khách),
 * kèm "Cập nhật hướng". Bố cục như renderDirectionsView() (admin-stations.js) của source cũ. Giá theo cặp trạm nằm ở màn Quản lý giá.
 */
export function RoutesPage() {
  const directionsQ = useQuery(networkQueries.directions());
  const routesQ = useQuery(networkQueries.routes());
  const regionsQ = useQuery(networkQueries.regions());
  const stationsQ = useQuery(networkQueries.stations());
  const directions = dataOr(directionsQ, []);
  const routes = dataOr(routesQ, []);
  const regions = dataOr(regionsQ, []);
  const stations = dataOr(stationsQ, []);
  // Hướng/tỉnh/trạm/điểm dừng là điều kiện của form tuyến → chưa tải xong thì chặn mở form. Loại xe chỉ là tuỳ chọn nên không chặn.
  const ready = allLoaded(directionsQ, regionsQ, stationsQ);
  const reloadAll = () => [directionsQ, routesQ, regionsQ, stationsQ].forEach((q) => q.reload());

  const sortedDirs = useMemo(() => [...directions].sort(byOrder), [directions]);
  const [dirPick, setDirPick] = useState<number | null>(null);
  const dir = sortedDirs.find((d) => d.id === dirPick) ?? sortedDirs[0]; // chưa chọn / hướng đã bị xoá → hướng đầu tiên
  const [search, setSearch] = useState('');
  const sel = useSelection<number>();
  const [editing, setEditing] = useState<Route | null | undefined>(undefined);
  const [picking, setPicking] = useState<Route | null>(null);
  const [dirsOpen, setDirsOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const stationName = (id: number) => stations.find((s) => s.id === id)?.name ?? `#${id}`;
  // Trạm nhận của tuyến là TẬP (không có thứ tự đi — thứ tự đặt ở phơi): chip xếp cố định theo tỉnh trên hướng rồi thứ tự trạm trong tỉnh.
  const path = dir ? directionPath(dir) : [];
  const rank = (id: number) => {
    const s = stations.find((x) => x.id === id);
    const at = s ? path.indexOf(s.regionId) : -1;
    return [at < 0 ? path.length : at, s?.sortOrder ?? 0] as const;
  };
  const alongPath = (ids: number[]) =>
    [...ids].sort((a, b) => {
      const [ra, oa] = rank(a);
      const [rb, ob] = rank(b);
      return ra - rb || oa - ob;
    });
  const shown = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return routes
      .filter((r) => r.directionId === dir?.id)
      .sort(byOrder)
      .filter((r) => !kw || `${r.label} ${r.abbr} ${r.pickupStationIds.map(stationName).join(' ')}`.toLowerCase().includes(kw));
    // stationName đọc `stations` — đưa `stations` vào deps thay cho hàm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes, dir, search, stations]);

  const picked = shown.filter((r) => sel.selected.has(r.id));
  const allChecked = shown.length > 0 && picked.length === shown.length;

  const openEditor = (r: Route | null) => (ready ? setEditing(r) : showToast(NOT_READY, 'warning'));
  const quick = async (fn: () => Promise<unknown>, ok: string) => {
    if (await runWithToast(fn, ok)) routesQ.reload();
  };
  // ▲▼ đổi thứ tự tuyến trong hướng (route.sort_order); đang tìm kiếm thì danh sách bị lọc nên khoá.
  // Một lần đổi thứ tự xong mới nhận lần tiếp (R4).
  const order = useExclusiveAction();
  const orderEnabled = !search.trim() && !order.busy;
  const move = (r: Route, delta: -1 | 1) =>
    order.run(async () => {
      try {
        await networkApi.moveRoute(r.id, delta);
        routesQ.reload();
      } catch (e) {
        showToast(describeError(e), 'error');
      }
    });
  const remove = (list: Route[]) =>
    setConfirm(
      bulkDeleteRequest({
        title: 'Xoá tuyến',
        noun: 'tuyến',
        items: list,
        name: (r) => r.label,
        removeMany: (rs) =>
          settleBulk(
            rs,
            (r) => r.id,
            (c) => networkApi.deleteRoutes(c.map((r) => r.id)),
          ), // A3: một request cho cả lô
        failureHint: 'Tuyến đang được dùng thì chỉ có thể Tắt.',
        onDone: () => {
          sel.clear();
          routesQ.reload();
        },
      }),
    );

  // Bỏ 1 trạm nhận thêm ngay trên dòng (nút × của chip). API ghi cả tuyến → R2: đọc lại tuyến mới nhất (GET theo id) rồi chỉ bỏ trạm đó,
  // kèm updated_at của bản vừa đọc (C1) để không đè thay đổi lọt vào giữa lúc đọc và lúc ghi.
  const removePickup = (r: Route, stationId: number) =>
    quick(async () => {
      const fresh = await latestById(() => networkApi.getRoute(r.id), 'Tuyến');
      await networkApi.updateRoute(r.id, { ...fresh, pickupStationIds: fresh.pickupStationIds.filter((x) => x !== stationId) }, fresh.updatedAt);
    }, 'Đã bỏ trạm.');

  const related = [
    { label: 'danh sách hướng', state: directionsQ, reload: directionsQ.reload },
    { label: 'danh sách trạm', state: stationsQ, reload: stationsQ.reload },
    { label: 'danh mục tỉnh', state: regionsQ, reload: regionsQ.reload },
  ];

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm tuyến" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên tuyến, mã, trạm..." />
        </FilterField>
        <FilterField label="Hướng" size="grow">
          <SearchSelect
            value={dir ? String(dir.id) : ''}
            onChange={(v) => {
              setDirPick(Number(v));
              sel.clear();
            }}
            options={
              dir
                ? sortedDirs.map((d) => ({ value: String(d.id), label: d.active ? d.label : `${d.label} · đã tắt` }))
                : [{ value: '', label: 'Chưa có hướng nào' }]
            }
            disabled={!dir}
          />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => (ready ? setDirsOpen(true) : showToast(NOT_READY, 'warning'))}>
            Cập nhật hướng
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} disabled={!dir} onClick={() => openEditor(null)}>
            + Thêm tuyến
          </button>
        </ToolbarActions>
      </Toolbar>

      <QueryNotice queries={related} />

      <SectionBlock
        title={dir ? `Hướng ${dir.label}` : undefined}
        count={
          dir ? (
            <span className={styles.pathLine}>
              {directionPath(dir)
                .map((id) => nameOf(regions, id) || `#${id}`)
                .join(' → ')}{' '}
              · {shown.length} tuyến
            </span>
          ) : undefined
        }
      >
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={styles.colOrder}>Thứ tự</th>
              <th className={cx(ak.colCode, styles.colAbbr)}>Mã</th>
              <th className={cx(ak.left, styles.colName)}>Tên tuyến chính</th>
              <th className={styles.colPickup}>Trạm có thể nhận</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={cx(ak.lastEdit, ak.hideBelow1440)}>Cập nhật</th>
              <th className={ak.rowActions}>Thao tác</th>
              <th className={ak.colCheck}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả"
                  checked={allChecked}
                  disabled={!shown.length}
                  onChange={(e) => sel.set(e.target.checked ? shown.map((r) => r.id) : [])}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={routesQ}
              onRetry={routesQ.reload}
              colSpan={COLS}
              count={shown.length}
              empty={
                !dir ? 'Chưa có hướng nào. Bấm “Cập nhật hướng” để tạo.' : search.trim() ? 'Không tìm thấy tuyến phù hợp.' : 'Hướng này chưa có tuyến nào.'
              }
            >
              {shown.map((r, i) => {
                const checked = sel.selected.has(r.id);
                return (
                  <tr key={r.id} className={checked ? ak.selectedRow : undefined}>
                    <td className={styles.colOrder}>
                      <span className={styles.ordNo}>{i + 1}</span>
                      <span className={styles.mv} title={orderEnabled ? undefined : 'Bỏ ô tìm kiếm để sắp xếp'}>
                        <button type="button" aria-label="Lên" disabled={!orderEnabled || i === 0} onClick={() => move(r, -1)}>
                          ▲
                        </button>
                        <button type="button" aria-label="Xuống" disabled={!orderEnabled || i === shown.length - 1} onClick={() => move(r, 1)}>
                          ▼
                        </button>
                      </span>
                    </td>
                    <td className={cx(ak.mono, ak.colCode, styles.colAbbr)}>{r.abbr || '—'}</td>
                    <td className={cx(ak.left, styles.colName)}>
                      <div className={ak.cellTitle}>{r.label}</div>
                    </td>
                    <td className={styles.colPickup}>
                      <div className={styles.chips}>
                        {r.pickupStationIds.length ? (
                          alongPath(r.pickupStationIds).map((id) => (
                            <span key={id} className={styles.chip}>
                              {stationName(id)}
                              <button
                                type="button"
                                className={styles.chipX}
                                title="Bỏ trạm"
                                aria-label={`Bỏ ${stationName(id)}`}
                                onClick={() => removePickup(r, id)}
                              >
                                &times;
                              </button>
                            </span>
                          ))
                        ) : (
                          <span className={ak.hintInline}>Chưa có trạm.</span>
                        )}
                        <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={() => setPicking(r)}>
                          + Chọn trạm
                        </button>
                      </div>
                    </td>
                    <td className={ak.colStatus}>
                      <ActiveBadge active={r.active} />
                    </td>
                    <LastEditCell at={r.updatedAt} code={r.updatedByCode} name={r.updatedByName} className={ak.hideBelow1440} />
                    <td className={ak.rowActions}>
                      <RowMenu
                        items={[
                          { label: 'Sửa tuyến', onClick: () => openEditor(r) },
                          { label: 'Sao chép', onClick: () => quick(() => networkApi.duplicateRoute(r.id), `Đã sao chép "${r.label}" — đổi tên nếu cần.`) },
                          { label: 'Xoá tuyến', danger: true, onClick: () => remove([r]) },
                        ]}
                      />
                    </td>
                    <td className={ak.colCheck}>
                      <input type="checkbox" aria-label={`Chọn ${r.label}`} checked={checked} onChange={(e) => sel.toggle(r.id, e.target.checked)} />
                    </td>
                  </tr>
                );
              })}
            </StateRows>
          </tbody>
        </table>
      </SectionBlock>

      {picked.length > 0 && (
        <BulkBar hint={`Đã chọn ${picked.length} tuyến`}>
          <button type="button" className={ak.btn} onClick={sel.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => remove(picked)}>
            Xoá các tuyến đã chọn
          </button>
        </BulkBar>
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editing !== undefined && (
        <RouteModal
          route={editing}
          routes={routes}
          defaultDirectionId={dir?.id ?? null}
          directions={directions}
          regions={regions}
          stations={stations}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            routesQ.reload();
          }}
        />
      )}
      {picking && (
        <PickupStationsModal
          route={picking}
          direction={directions.find((d) => d.id === picking.directionId)}
          regions={regions}
          stations={stations}
          onClose={() => setPicking(null)}
          onSaved={() => {
            setPicking(null);
            routesQ.reload();
          }}
        />
      )}
      {dirsOpen && <DirectionsModal directions={directions} regions={regions} routes={routes} onClose={() => setDirsOpen(false)} onChanged={reloadAll} />}
    </>
  );
}
