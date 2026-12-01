import { useMemo, useState } from 'react';
import { ActiveBadge } from '@/entities/transport';
import { byOrder, groupByRegion, networkApi, stationDeleteBlock, networkQueries } from '@/entities/network';
import type { Station, StopStation } from '@/entities/network';
import { staffQueries } from '@/entities/staff';
import { allLoaded, dataOr, describeError, useExclusiveAction, useQuery, settleBulk } from '@/shared/api';
import { BULK_CONCURRENCY, useSelection } from '@/shared/lib';
import {
  ak,
  BulkBar,
  ConfirmModal,
  cx,
  FilterField,
  LastEditCell,
  guardedDeleteRequest,
  QueryNotice,
  RowMenu,
  runWithToast,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  SubTabs,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import { AuditCell, GroupRow, OrderCell } from './parts';
import { stationStaffBlock } from './staffUsage';
import { RegionsModal } from './RegionsModal';
import { StationModal } from './StationModal';
import styles from './StationsPage.module.css';
import { StopStationModal } from './StopStationModal';

type Tab = 'station' | 'stop';
const TABS = [
  { key: 'station', label: 'Trạm xe' },
  { key: 'stop', label: 'Điểm dừng' },
] as const;
const NOT_READY = 'Chưa tải xong dữ liệu liên quan — vui lòng đợi hoặc bấm Thử lại.';
const STATION_COLS = 10;
const STOP_COLS = 11;

/**
 * Quản lý vận tải > Trạm xe — hai tab: Trạm xe (station) và Điểm dừng (stop_station), nhóm theo tỉnh đúng thứ tự trên quãng đường,
 * kèm "Cập nhật danh mục" cho tỉnh (region). Bố cục như renderStationsView() (admin-station-directory.js) của source cũ.
 */
export function StationsPage() {
  const regionsQ = useQuery(networkQueries.regions());
  const stationsQ = useQuery(networkQueries.stations());
  const stopsQ = useQuery(networkQueries.stopStations());
  const routesQ = useQuery(networkQueries.routes());
  const directionsQ = useQuery(networkQueries.directions());
  // Nhân viên đang gán trạm/khu vực (employee_stations, employee_scope_regions) — để chặn xoá trạm, tỉnh còn người dùng.
  const employeesQ = useQuery(staffQueries.employees());
  const regions = dataOr(regionsQ, []);
  const stations = dataOr(stationsQ, []);
  const stops = dataOr(stopsQ, []);
  const routes = dataOr(routesQ, []);
  const directions = dataOr(directionsQ, []);
  const employees = dataOr(employeesQ, []);
  // Danh mục tỉnh/tuyến/hướng là điều kiện của thao tác ghi (chọn tỉnh, kiểm tra đang dùng) → chưa tải xong thì chặn, không chạy với dữ liệu rỗng giả.
  const ready = allLoaded(regionsQ, stationsQ, stopsQ, routesQ, directionsQ, employeesQ);
  const reloadAll = () => [regionsQ, stationsQ, stopsQ, routesQ, directionsQ, employeesQ].forEach((q) => q.reload());

  const [tab, setTab] = useState<Tab>('station');
  const [search, setSearch] = useState('');
  const [region, setRegion] = useState('');
  const selStation = useSelection<number>();
  const selStop = useSelection<number>();
  const [editStation, setEditStation] = useState<Station | null | undefined>(undefined);
  const [editStop, setEditStop] = useState<StopStation | null | undefined>(undefined);
  const [regionsOpen, setRegionsOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const kw = search.trim().toLowerCase();
  const regionId = region ? Number(region) : null;
  const stationById = useMemo(() => new Map(stations.map((s) => [s.id, s])), [stations]);

  const shownStations = useMemo(
    () =>
      stations
        .filter((s) => (regionId == null || s.regionId === regionId) && (!kw || `${s.name} ${s.code} ${s.address}`.toLowerCase().includes(kw)))
        .sort(byOrder),
    [stations, regionId, kw],
  );
  const shownStops = useMemo(
    () =>
      stops
        .filter((p) => {
          const st = stationById.get(p.stationId);
          if (regionId != null && st?.regionId !== regionId) return false;
          return !kw || `${p.name} ${p.code} ${p.address} ${p.hotline} ${st?.name ?? ''}`.toLowerCase().includes(kw);
        })
        .sort((a, b) => (stationById.get(a.stationId)?.sortOrder ?? 0) - (stationById.get(b.stationId)?.sortOrder ?? 0) || byOrder(a, b)),
    [stops, stationById, regionId, kw],
  );

  const pickedStations = shownStations.filter((s) => selStation.selected.has(s.id));
  const pickedStops = shownStops.filter((p) => selStop.selected.has(p.id));
  // ▲▼ chạy lần lượt (R4): đang đổi thứ tự thì khoá mọi nút ▲▼ của trang.
  const order = useExclusiveAction();
  const orderEnabled = !kw && !order.busy; // đang tìm kiếm thì danh sách bị lọc → không đổi thứ tự được

  /* ---------- thao tác ---------- */
  const quick = async (fn: () => Promise<unknown>, ok: string, reload: () => void) => {
    if (await runWithToast(fn, ok)) reload();
  };
  const move = (fn: () => Promise<unknown>, reload: () => void) =>
    order.run(async () => {
      try {
        await fn();
        reload();
      } catch (e) {
        showToast(describeError(e), 'error');
      }
    });

  const removeStations = (list: Station[]) => {
    if (!ready) return showToast(NOT_READY, 'warning');
    const cascade = list.length === 1 ? stops.filter((p) => p.stationId === list[0].id).length : 0;
    setConfirm(
      guardedDeleteRequest({
        title: 'Xoá trạm',
        noun: 'trạm',
        items: list,
        name: (s) => s.name,
        block: (s) => stationDeleteBlock(s, routes) ?? stationStaffBlock(s, employees),
        removeMany: (ss) =>
          settleBulk(
            ss,
            (s) => s.id,
            (c) => networkApi.deleteStations(c.map((s) => s.id)),
          ), // A3: một request cho cả lô
        disable: { isActive: (s) => s.active, run: (s) => networkApi.setStationActive(s.id, false) },
        concurrency: BULK_CONCURRENCY, // B3: các trạm độc lập (xóa không đánh lại sort_order) → bước "Tắt thay vì xóa" chạy song song
        singleMessage: list.length === 1 ? `Xoá trạm "${list[0].name}"?${cascade ? `\nSẽ xoá luôn ${cascade} điểm dừng của trạm.` : ''}` : undefined,
        onDone: () => {
          selStation.clear();
          reloadAll();
        },
      }),
    );
  };
  const removeStops = (list: StopStation[]) => {
    if (!ready) return showToast(NOT_READY, 'warning');
    setConfirm(
      guardedDeleteRequest({
        title: 'Xoá điểm dừng',
        noun: 'điểm dừng',
        items: list,
        name: (p) => p.name,
        block: () => null, // điểm dừng không gắn với tuyến nên không có gì chặn xoá
        removeMany: (ps) =>
          settleBulk(
            ps,
            (p) => p.id,
            (c) => networkApi.deleteStopStations(c.map((p) => p.id)),
          ), // A3
        disable: { isActive: (p) => p.active, run: (p) => networkApi.setStopStationActive(p.id, false) },
        concurrency: BULK_CONCURRENCY, // B3: như trên cho điểm dừng
        onDone: () => {
          selStop.clear();
          reloadAll();
        },
      }),
    );
  };

  const openStation = (s: Station | null) => (ready ? setEditStation(s) : showToast(NOT_READY, 'warning'));
  const openStop = (p: StopStation | null) => (ready ? setEditStop(p) : showToast(NOT_READY, 'warning'));

  const regionOptions = [
    { value: '', label: 'Tất cả' },
    ...[...regions].sort(byOrder).map((r) => ({ value: String(r.id), label: r.active ? r.name : `${r.name} · đã tắt` })),
  ];
  const main = tab === 'station' ? stationsQ : stopsQ;
  const related = [
    { label: 'danh mục tỉnh', state: regionsQ, reload: regionsQ.reload },
    { label: 'danh sách tuyến', state: routesQ, reload: routesQ.reload },
    { label: 'danh sách hướng', state: directionsQ, reload: directionsQ.reload },
    tab === 'station'
      ? { label: 'danh sách điểm dừng', state: stopsQ, reload: stopsQ.reload }
      : { label: 'danh sách trạm xe', state: stationsQ, reload: stationsQ.reload },
  ];

  const checkAll = (ids: number[], sel: typeof selStation) => (
    <input
      type="checkbox"
      aria-label="Chọn tất cả"
      checked={ids.length > 0 && ids.every((id) => sel.selected.has(id))}
      disabled={!ids.length}
      onChange={(e) => sel.set(e.target.checked ? ids : [])}
    />
  );

  return (
    <>
      <SubTabs tabs={TABS} value={tab} onChange={setTab} />
      <Toolbar>
        <FilterField label="Tìm kiếm" size="search">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'station' ? 'Tên trạm, mã, địa chỉ...' : 'Tên điểm dừng, mã, trạm, địa chỉ...'}
          />
        </FilterField>
        <FilterField label="Tỉnh" size="select">
          <SearchSelect value={region} onChange={setRegion} options={regionOptions} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => (ready ? setRegionsOpen(true) : showToast(NOT_READY, 'warning'))}>
            Cập nhật danh mục tỉnh
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => (tab === 'station' ? openStation(null) : openStop(null))}>
            {tab === 'station' ? '+ Thêm trạm' : '+ Thêm điểm dừng'}
          </button>
        </ToolbarActions>
      </Toolbar>

      <QueryNotice queries={related} />

      <SectionBlock>
        <table className={cx(ak.table, ak.dense, styles.compact)}>
          <thead>
            {tab === 'station' ? (
              <tr>
                <th className={styles.colOrder}>Thứ tự</th>
                <th className={styles.colName}>Tên trạm</th>
                <th className={ak.colCode}>Mã trạm</th>
                <th className={styles.colAddr}>Địa chỉ</th>
                <th className={ak.colPhone}>Hotline</th>
                <th className={ak.colStatus}>Trạng thái</th>
                <th className={cx(ak.colDate, ak.hideBelow1600)}>Tạo</th>
                <th className={cx(ak.lastEdit, ak.hideBelow1440)}>Cập nhật</th>
                <th className={cx(ak.rowActions, styles.colActions)}>Thao tác</th>
                <th className={ak.colCheck}>
                  {checkAll(
                    shownStations.map((s) => s.id),
                    selStation,
                  )}
                </th>
              </tr>
            ) : (
              <tr>
                <th className={styles.colOrder}>Thứ tự</th>
                <th className={styles.colName}>Trạm xe</th>
                <th className={styles.colName}>Điểm dừng</th>
                <th className={ak.colCode}>Mã</th>
                <th className={styles.colAddr}>Địa chỉ</th>
                <th className={ak.colPhone}>Hotline</th>
                <th className={ak.colStatus}>Trạng thái</th>
                <th className={cx(ak.colDate, ak.hideBelow1600)}>Tạo</th>
                <th className={cx(ak.lastEdit, ak.hideBelow1440)}>Cập nhật</th>
                <th className={cx(ak.rowActions, styles.colActions)}>Thao tác</th>
                <th className={ak.colCheck}>
                  {checkAll(
                    shownStops.map((p) => p.id),
                    selStop,
                  )}
                </th>
              </tr>
            )}
          </thead>
          <tbody>
            <StateRows
              state={main}
              onRetry={main.reload}
              colSpan={tab === 'station' ? STATION_COLS : STOP_COLS}
              count={tab === 'station' ? shownStations.length : shownStops.length}
              empty={tab === 'station' ? 'Không tìm thấy trạm phù hợp.' : 'Không có điểm dừng phù hợp.'}
            >
              {tab === 'station'
                ? groupByRegion(shownStations, regions, (s) => s.regionId).map((g) => [
                    <GroupRow key={`g${g.region?.id ?? 'x'}`} colSpan={STATION_COLS} title={g.region?.name ?? null} count={g.items.length} unit="trạm" />,
                    ...g.items.map((s, i) => {
                      const checked = selStation.selected.has(s.id);
                      return (
                        <tr key={s.id} className={checked ? ak.selectedRow : undefined}>
                          <OrderCell
                            no={i + 1}
                            canUp={orderEnabled && i > 0}
                            canDown={orderEnabled && i < g.items.length - 1}
                            onMove={(d) => move(() => networkApi.moveStation(s.id, d), stationsQ.reload)}
                          />
                          <td className={styles.colName}>
                            <b>{s.name}</b>
                          </td>
                          <td className={cx(ak.mono, ak.colCode)}>{s.code}</td>
                          <td className={styles.colAddr}>{s.address || '—'}</td>
                          <td className={styles.hotline}>
                            <div>
                              <span className={styles.hotLabel}>Hàng:</span> <span className={ak.mono}>{s.hotlineCargo || '—'}</span>
                            </div>
                            <div>
                              <span className={styles.hotLabel}>Vé:</span> <span className={ak.mono}>{s.hotlineTicket || '—'}</span>
                            </div>
                          </td>
                          <td className={ak.colStatus}>
                            <ActiveBadge active={s.active} />
                          </td>
                          <AuditCell at={s.createdAt} by={s.createdByName} className={ak.hideBelow1600} />
                          <LastEditCell at={s.updatedAt} code={s.updatedByCode} name={s.updatedByName} className={ak.hideBelow1440} />
                          <td className={cx(ak.rowActions, styles.colActions)}>
                            <RowMenu
                              items={[
                                { label: 'Sửa trạm', onClick: () => openStation(s) },
                                {
                                  label: s.active ? 'Tắt trạm' : 'Bật trạm',
                                  onClick: () =>
                                    quick(() => networkApi.setStationActive(s.id, !s.active), s.active ? 'Đã tắt trạm.' : 'Đã bật trạm.', stationsQ.reload),
                                },
                                { label: 'Xoá trạm', danger: true, onClick: () => removeStations([s]) },
                              ]}
                            />
                          </td>
                          <td className={ak.colCheck}>
                            <input
                              type="checkbox"
                              aria-label={`Chọn ${s.name}`}
                              checked={checked}
                              onChange={(e) => selStation.toggle(s.id, e.target.checked)}
                            />
                          </td>
                        </tr>
                      );
                    }),
                  ])
                : groupByRegion(shownStops, regions, (p) => stationById.get(p.stationId)?.regionId).map((g) => [
                    <GroupRow key={`g${g.region?.id ?? 'x'}`} colSpan={STOP_COLS} title={g.region?.name ?? null} count={g.items.length} unit="điểm dừng" />,
                    ...g.items.map((p, i) => {
                      const checked = selStop.selected.has(p.id);
                      const sameStation = (j: number) => g.items[j]?.stationId === p.stationId;
                      const station = stationById.get(p.stationId);
                      return (
                        <tr key={p.id} className={checked ? ak.selectedRow : undefined}>
                          <OrderCell
                            no={i + 1}
                            canUp={orderEnabled && sameStation(i - 1)}
                            canDown={orderEnabled && sameStation(i + 1)}
                            onMove={(d) => move(() => networkApi.moveStopStation(p.id, d), stopsQ.reload)}
                          />
                          <td className={styles.colName}>
                            <b>{station ? station.name : <span className={ak.hintInline}>Mồ côi — chọn lại trạm</span>}</b>
                          </td>
                          <td className={styles.colName}>
                            <b>{p.name}</b>
                          </td>
                          <td className={cx(ak.mono, ak.colCode)}>{p.code}</td>
                          <td className={styles.colAddr}>{p.address || '—'}</td>
                          <td className={cx(ak.mono, ak.colPhone)}>{p.hotline || '—'}</td>
                          <td className={ak.colStatus}>
                            <ActiveBadge active={p.active} />
                          </td>
                          <AuditCell at={p.createdAt} by={p.createdByName} className={ak.hideBelow1600} />
                          <LastEditCell at={p.updatedAt} code={p.updatedByCode} name={p.updatedByName} className={ak.hideBelow1440} />
                          <td className={cx(ak.rowActions, styles.colActions)}>
                            <RowMenu
                              items={[
                                { label: 'Sửa điểm dừng', onClick: () => openStop(p) },
                                {
                                  label: p.active ? 'Tắt điểm dừng' : 'Bật điểm dừng',
                                  onClick: () =>
                                    quick(
                                      () => networkApi.setStopStationActive(p.id, !p.active),
                                      p.active ? 'Đã tắt điểm dừng.' : 'Đã bật điểm dừng.',
                                      stopsQ.reload,
                                    ),
                                },
                                { label: 'Xoá điểm dừng', danger: true, onClick: () => removeStops([p]) },
                              ]}
                            />
                          </td>
                          <td className={ak.colCheck}>
                            <input type="checkbox" aria-label={`Chọn ${p.name}`} checked={checked} onChange={(e) => selStop.toggle(p.id, e.target.checked)} />
                          </td>
                        </tr>
                      );
                    }),
                  ])}
            </StateRows>
          </tbody>
        </table>
      </SectionBlock>

      {tab === 'station' && pickedStations.length > 0 && (
        <BulkBar hint={`Đã chọn ${pickedStations.length} trạm`}>
          <button type="button" className={ak.btn} onClick={selStation.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => removeStations(pickedStations)}>
            Xoá đã chọn
          </button>
        </BulkBar>
      )}
      {tab === 'stop' && pickedStops.length > 0 && (
        <BulkBar hint={`Đã chọn ${pickedStops.length} điểm dừng`}>
          <button type="button" className={ak.btn} onClick={selStop.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => removeStops(pickedStops)}>
            Xoá đã chọn
          </button>
        </BulkBar>
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editStation !== undefined && (
        <StationModal
          station={editStation}
          defaultRegionId={regionId}
          regions={regions}
          onClose={() => setEditStation(undefined)}
          onSaved={() => {
            setEditStation(undefined);
            stationsQ.reload();
          }}
        />
      )}
      {editStop !== undefined && (
        <StopStationModal
          stop={editStop}
          stations={stations}
          regions={regions}
          onClose={() => setEditStop(undefined)}
          onSaved={() => {
            setEditStop(undefined);
            stopsQ.reload();
          }}
        />
      )}
      {regionsOpen && (
        <RegionsModal
          regions={regions}
          stations={stations}
          directions={directions}
          employees={employees}
          onClose={() => setRegionsOpen(false)}
          onChanged={reloadAll}
        />
      )}
    </>
  );
}
