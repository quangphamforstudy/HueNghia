import { useMemo, useState } from 'react';
import { byOrder, networkQueries } from '@/entities/network';
import type { Route } from '@/entities/network';
import { frameKey, pricingApi, pricingQueries } from '@/entities/pricing';
import type { PriceFrame } from '@/entities/pricing';
import { transportQueries } from '@/entities/transport';
import { allLoaded, dataOr, useQuery, settleBulk } from '@/shared/api';
import { formatMoney, usePaged, useSelection } from '@/shared/lib';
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
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  TableFooter,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import { AddStationsModal } from './AddStationsModal';
import { vehicleLabel } from './lib';
import type { StationKind } from './lib';
import { PriceFrameModal } from './PriceFrameModal';
import styles from './PricingPage.module.css';

const NOT_READY = 'Chưa tải xong tuyến và trạm — vui lòng đợi hoặc bấm Thử lại.';
const COLS = 8;

interface FrameRow {
  key: string;
  frame: PriceFrame;
  /** undefined = tuyến của khung không còn trong danh sách (backend lẽ ra đã xoá khung theo tuyến). */
  route: Route | undefined;
}

/**
 * Quản lý vận tải > Quản lý giá — y như renderPricingView() (admin-placeholders.js) của source cũ: mỗi dòng = 1 khung giá của 1 tuyến
 * (tập điểm đi × tập điểm đến × các loại xe, mỗi loại xe 1 mức giá đơn / đôi). Giá thật nằm ở cặp trạm + loại xe (station_price, Plan/ERD_Gia.mmd),
 * dùng chung mọi tuyến; 1 cặp + loại xe chỉ thuộc 1 khung trên toàn hệ thống. Hiện cả khung của tuyến đang tắt để Sửa / Xoá được.
 */
export function PricingPage() {
  const framesQ = useQuery(pricingQueries.priceFrames());
  const routesQ = useQuery(networkQueries.routes());
  const directionsQ = useQuery(networkQueries.directions());
  const stationsQ = useQuery(networkQueries.stations());
  const typesQ = useQuery(transportQueries.vehicleTypes());
  const frames = dataOr(framesQ, []);
  const routes = dataOr(routesQ, []);
  const directions = dataOr(directionsQ, []);
  const stations = dataOr(stationsQ, []);
  // Loại xe chỉ là danh sách để tick trong modal; chưa tải được thì modal vẫn giữ các loại xe khung đang có.
  const vehicleTypes = dataOr(typesQ, [])
    .filter((t) => t.scope === 'line' && t.isActive && t.deletedAt === null)
    .map((t) => t.name);
  // Form khung giá cần tuyến + trạm. Danh sách khung giá chỉ để báo trùng cặp sớm (backend vẫn chặn khi lưu) → đang tải thì đợi,
  // tải lỗi (vd backend chưa có API giá) vẫn cho mở form; lỗi đó hiện ở bảng và ở modal khi lưu.
  const ready = allLoaded(routesQ, stationsQ) && framesQ.status !== 'loading';

  const [search, setSearch] = useState('');
  const [dirF, setDirF] = useState('');
  const [routeF, setRouteF] = useState('');
  const sel = useSelection<string>();
  const [editing, setEditing] = useState<PriceFrame | null | undefined>(undefined);
  const [adding, setAdding] = useState<{ frame: PriceFrame; route: Route; kind: StationKind } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const stationName = (id: number) => stations.find((s) => s.id === id)?.name ?? `#${id}`;
  const sortedDirs = useMemo(() => [...directions].filter((d) => d.active).sort(byOrder), [directions]);
  // Thứ tự tuyến = thứ tự hướng rồi thứ tự trong hướng (như bảng Tuyến xe).
  const sortedRoutes = useMemo(() => {
    const dirOrder = (r: Route) => directions.find((d) => d.id === r.directionId)?.sortOrder ?? Number.MAX_SAFE_INTEGER;
    return [...routes].sort((a, b) => dirOrder(a) - dirOrder(b) || byOrder(a, b));
  }, [routes, directions]);

  const rows = useMemo<FrameRow[]>(() => {
    const kw = search.trim().toLowerCase();
    const rank = (f: PriceFrame) => {
      const i = sortedRoutes.findIndex((r) => r.id === f.routeId);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...frames]
      .sort((a, b) => rank(a) - rank(b))
      .map((frame) => ({ key: frameKey(frame), frame, route: routes.find((r) => r.id === frame.routeId) }))
      .filter(({ frame, route }) => {
        if (dirF && String(route?.directionId) !== dirF) return false;
        if (routeF && route?.label !== routeF) return false;
        if (!kw) return true;
        const text = [
          route?.label,
          route?.abbr,
          frame.vehicles.map((v) => v.vehicleType).join(' '),
          frame.fromStationIds.map(stationName).join(' '),
          frame.toStationIds.map(stationName).join(' '),
        ];
        return text.join(' ').toLowerCase().includes(kw);
      });
    // stationName đọc `stations` — đưa `stations` vào deps thay cho hàm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, routes, sortedRoutes, stations, search, dirF, routeF]);

  // Tuyến chính cho bộ lọc: theo hướng đang chọn, tên trùng gộp 1 (tên tuyến được phép trùng).
  const routeOptions = useMemo(() => {
    const labels = sortedRoutes.filter((r) => !dirF || String(r.directionId) === dirF).map((r) => r.label);
    return [...new Set(labels)];
  }, [sortedRoutes, dirF]);

  const paged = usePaged(rows, JSON.stringify([search, dirF, routeF]));
  const picked = rows.filter((x) => sel.selected.has(x.key));
  const allChecked = paged.pageItems.length > 0 && paged.pageItems.every((x) => sel.selected.has(x.key));

  const resetFilters = () => {
    setSearch('');
    setDirF('');
    setRouteF('');
  };
  const reloadAfterSave = () => framesQ.reload();
  const openEditor = (f: PriceFrame | null) => {
    if (!ready) return showToast(NOT_READY, 'warning');
    if (!f && !routes.some((r) => r.active)) return showToast('Chưa có tuyến nào đang hoạt động. Thêm tuyến ở màn "Tuyến xe" trước.', 'warning');
    setEditing(f);
  };
  const openAdd = (x: FrameRow, kind: StationKind) => {
    if (!ready) return showToast(NOT_READY, 'warning');
    if (!x.route) return showToast('Không tìm thấy tuyến của khung giá này.', 'warning');
    setAdding({ frame: x.frame, route: x.route, kind });
  };
  const remove = (list: FrameRow[]) =>
    setConfirm(
      bulkDeleteRequest({
        title: 'Xoá khung giá',
        noun: 'khung giá',
        // Các mục độc lập (không có thứ tự ▲▼, không đụng tới tiền) → xoá song song.
        items: list,
        name: (x) => `${x.route?.label ?? `Tuyến #${x.frame.routeId}`} (${x.frame.vehicles.map(vehicleLabel).join(', ')})`,
        // A3: một request cho cả lô; kết quả theo "<route_id>/<frame_id>".
        removeMany: (xs) =>
          settleBulk(
            xs,
            (x) => pricingApi.priceFrameKey(x.frame),
            (c) => pricingApi.deletePriceFrames(c.map((x) => x.frame)),
          ),
        singleMessage: 'Xoá vĩnh viễn khung giá này? Các cặp trạm của khung sẽ không còn giá cho đến khi được đưa vào một khung khác.',
        note: list.length > 1 ? '\n\nCác cặp trạm của chúng sẽ không còn giá cho đến khi được đưa vào khung khác.' : '',
        onDone: () => {
          sel.clear();
          framesQ.reload();
        },
      }),
    );

  const related = [
    { label: 'danh sách tuyến', state: routesQ, reload: routesQ.reload },
    { label: 'danh sách trạm', state: stationsQ, reload: stationsQ.reload },
    { label: 'danh sách hướng', state: directionsQ, reload: directionsQ.reload },
    { label: 'danh mục loại xe', state: typesQ, reload: typesQ.reload },
  ];

  const stationChips = (x: FrameRow, kind: StationKind) => {
    const ids = kind === 'from' ? x.frame.fromStationIds : x.frame.toStationIds;
    return (
      <div className={styles.chips}>
        {ids.map((id) => (
          <span key={id} className={styles.chip} title={stationName(id)}>
            {stationName(id)}
          </span>
        ))}
        <button
          type="button"
          className={styles.chipAdd}
          title={`Thêm điểm ${kind === 'from' ? 'đi' : 'đến'}`}
          aria-label={`Thêm điểm ${kind === 'from' ? 'đi' : 'đến'}`}
          onClick={() => openAdd(x, kind)}
        >
          +
        </button>
      </div>
    );
  };

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên tuyến, mã, trạm, loại xe..." />
        </FilterField>
        <FilterField label="Hướng" size="select">
          <SearchSelect
            value={dirF}
            onChange={(v) => {
              setDirF(v);
              setRouteF('');
            }}
            options={[{ value: '', label: 'Tất cả hướng' }, ...sortedDirs.map((d) => ({ value: String(d.id), label: d.label }))]}
          />
        </FilterField>
        <FilterField label="Tuyến chính" size="select">
          <SearchSelect
            value={routeF}
            onChange={setRouteF}
            options={[{ value: '', label: 'Tất cả tuyến' }, ...routeOptions.map((l) => ({ value: l, label: l }))]}
          />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={resetFilters}>
            Đặt lại
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => openEditor(null)}>
            + Thêm khung giá
          </button>
        </ToolbarActions>
      </Toolbar>

      <QueryNotice queries={related} />

      <SectionBlock>
        <table className={cx(ak.table, styles.table)}>
          <colgroup>
            <col className={styles.wStt} />
            <col className={styles.wRoute} />
            <col className={styles.wPrice} />
            <col className={styles.wStations} />
            <col className={styles.wStations} />
            <col className={cx(styles.wEdit, ak.hideBelow1440)} />
            <col className={styles.wActions} />
            <col className={styles.wCheck} />
          </colgroup>
          <thead>
            <tr>
              <th className={ak.center}>STT</th>
              <th>Tuyến chính</th>
              <th>Loại xe / Giá</th>
              <th>Điểm đi</th>
              <th>Điểm đến</th>
              <th className={cx(ak.lastEdit, ak.hideBelow1440)}>Cập nhật</th>
              <th className={ak.rowActions}>Thao tác</th>
              <th className={ak.colCheck}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả trong trang"
                  checked={allChecked}
                  disabled={!paged.pageItems.length}
                  onChange={(e) => (e.target.checked ? sel.addMany : sel.removeMany)(paged.pageItems.map((x) => x.key))}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={framesQ}
              onRetry={framesQ.reload}
              colSpan={COLS}
              count={rows.length}
              empty={frames.length ? 'Không tìm thấy khung giá phù hợp.' : 'Chưa có khung giá nào. Bấm “+ Thêm khung giá” để thêm.'}
            >
              {paged.pageItems.map((x, i) => {
                const checked = sel.selected.has(x.key);
                return (
                  <tr key={x.key} className={checked ? ak.selectedRow : undefined}>
                    <td className={ak.num}>{paged.start + i + 1}</td>
                    <td>
                      <div className={ak.cellTitle}>{x.route?.label ?? `Tuyến #${x.frame.routeId}`}</div>
                      {x.route?.abbr && <div className={ak.cellSub}>{x.route.abbr}</div>}
                      {x.route && !x.route.active && <div className={ak.hintInline}>(tuyến đang tắt)</div>}
                    </td>
                    <td>
                      <div className={styles.fares}>
                        {x.frame.vehicles.map((v) => (
                          <div key={v.vehicleType} className={styles.fare}>
                            <div className={styles.fareName} title={v.vehicleType ? undefined : 'Giá cũ chưa gắn loại xe — bấm Sửa để chọn'}>
                              {vehicleLabel(v)}
                              {v.pending && (
                                <span className={styles.pendingTag} title="Giá sẽ áp dụng khi thêm điểm đi và điểm đến">
                                  chờ áp
                                </span>
                              )}
                            </div>
                            <div className={styles.fareLine}>
                              <span className={styles.badge}>
                                <em>Đơn</em>
                                {v.price ? formatMoney(v.price) : '—'}
                              </span>
                              {v.doubleSeatPrice > 0 && (
                                <span className={styles.badge}>
                                  <em>Đôi</em>
                                  {formatMoney(v.doubleSeatPrice)}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td>{stationChips(x, 'from')}</td>
                    <td>{stationChips(x, 'to')}</td>
                    <LastEditCell at={x.frame.updatedAt} code={x.frame.updatedByCode} name={x.frame.updatedByName} className={ak.hideBelow1440} />
                    <td className={ak.rowActions}>
                      <RowMenu
                        items={[
                          { label: 'Sửa', onClick: () => openEditor(x.frame) },
                          { label: 'Xoá', danger: true, onClick: () => remove([x]) },
                        ]}
                      />
                    </td>
                    <td className={ak.colCheck}>
                      <input
                        type="checkbox"
                        aria-label={`Chọn khung giá ${x.route?.label ?? ''}`}
                        checked={checked}
                        onChange={(e) => sel.toggle(x.key, e.target.checked)}
                      />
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
        <BulkBar hint={`Đã chọn ${picked.length} khung giá`}>
          <button type="button" className={ak.btn} onClick={sel.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => remove(picked)}>
            Xoá các khung giá đã chọn
          </button>
        </BulkBar>
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editing !== undefined && (
        <PriceFrameModal
          frame={editing}
          routes={sortedRoutes}
          frames={frames}
          stations={stations}
          vehicleTypes={vehicleTypes}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            reloadAfterSave();
          }}
        />
      )}
      {adding && (
        <AddStationsModal
          frame={adding.frame}
          route={adding.route}
          kind={adding.kind}
          stations={stations}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            reloadAfterSave();
          }}
        />
      )}
    </>
  );
}
