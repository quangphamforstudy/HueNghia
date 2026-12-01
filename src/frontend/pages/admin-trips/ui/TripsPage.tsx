import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { byOrder, networkQueries } from '@/entities/network';
import { pricingQueries } from '@/entities/pricing';
import { useNavigate } from 'react-router-dom';
import { canAccessPath, usePermission, useSession } from '@/entities/session';
import { transportQueries } from '@/entities/transport';
import { canCancelTrip, canChangeCrew, dateRange, TRIP_DISPLAY_KEYS, TRIP_DISPLAY_LABEL, tripApi, tripDisplayKey, tripQueries } from '@/entities/trip';
import type { Trip, TripFilters, TripTemplate } from '@/entities/trip';
import { allLoaded, dataOr, useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate, isString, toLocalDateStr, useDebounced, useNow, usePersistedState, useServerPaged, useUrlKeyword } from '@/shared/lib';
import {
  ak,
  BulkBar,
  bulkDeleteRequest,
  ConfirmModal,
  cx,
  FilterField,
  QueryNotice,
  SearchSelect,
  showToast,
  TableFooter,
  ToolbarActions,
  DateInput,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import { CancelTripsModal } from './CancelTripsModal';
import { farePrice, plateOf, typeName } from './lookups';
import type { TripLookups } from './lookups';
import { RouteTimelineModal } from './RouteTimelineModal';
import { TemplateModal } from './TemplateModal';
import { PEN_ICON, ROUTE_ICON, TripCard, TripCardFooter } from './TripCard';
import type { TripView } from './TripCard';
import { TemplateTable } from './TemplateTable';
import type { TemplateView } from './TemplateTable';
import { TripTable } from './TripTable';
import { TripModal } from './TripModal';
import styles from './TripsPage.module.css';

const NOT_READY = 'Chưa tải xong hướng, tuyến, trạm và loại xe — vui lòng đợi hoặc bấm Thử lại.';

/** Dạng hiển thị phơi xe VÀ phơi mẫu (thẻ / danh sách, dùng chung một lựa chọn) — nhớ trên máy này; đọc / ghi lỗi (trình duyệt chặn) thì dùng dạng thẻ. */
type ViewMode = 'grid' | 'list';
const VIEW_KEY = 'huenghia.trips.view';
const readView = (): ViewMode => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
};
const svgIcon = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const GRID_VIEW_ICON = svgIcon(
  <>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </>,
);
const LIST_VIEW_ICON = svgIcon(
  <>
    <path d="M8 6h13M8 12h13M8 18h13" />
    <path d="M3 6h.01M3 12h.01M3 18h.01" />
  </>,
);
const EMPTY_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
  </svg>
);

/**
 * Quản lý vận tải > Phơi xe — y như renderTripsView() (admin-trips.js) của source cũ, dữ liệu theo Plan/ERD_Phoi:
 * thanh lọc (Tên phơi / Ngày / Hướng / Tuyến / Trạng thái) → lưới thẻ phơi (lọc, sắp, phân trang do backend làm: GET /admin/trips?limit&offset); tick nút tròn trên thẻ (phơi chưa khởi hành) để hủy nhiều phơi;
 * "Tạo phơi xe hàng loạt" chuyển sang lưới phơi mẫu (trip_templates) để chọn mẫu + khoảng ngày rồi sinh phơi.
 * Không có "Đóng băng" của bản cũ (ERD không có); Khởi hành / Re-open làm ở màn bán vé.
 */
export function TripsPage() {
  const canCreate = usePermission('create_trip');
  const canEdit = usePermission('edit_trip');
  const canCancel = usePermission('delete_trip');
  // "Bán vé" trên thẻ phơi → sơ đồ ghế của phơi ở màn Đặt vé (cùng một đường cho trang Admin lẫn tab Phơi xe trong màn Đặt vé).
  const canSell = canAccessPath(useSession(), ROUTES.booking);
  const navigate = useNavigate();
  // C4: phơi mẫu (tạo / sửa / xoá / sinh phơi từ mẫu) có khóa riêng; chỉ có create_trip thì backend trả 403.
  const canManageTemplates = usePermission('manage_trip_templates');

  const templatesQ = useQuery(tripQueries.templates());
  // Bộ lọc lấy ĐỦ hướng / tuyến admin đã khai báo (kể cả đã tắt, vì phơi cũ vẫn thuộc hướng đó). Quay lại tab thì tải lại nếu đã quá 30 giây —
  // để theo kịp thay đổi làm ở màn Tuyến xe mở trong tab khác (tab khác không báo được cho bộ đệm của tab này).
  const directionsQ = useQuery({ ...networkQueries.directions(), refetchOnFocus: true });
  const routesQ = useQuery({ ...networkQueries.routes(), refetchOnFocus: true });
  const stationsQ = useQuery({ ...networkQueries.stations(), refetchOnFocus: true });
  const typesQ = useQuery(transportQueries.vehicleTypes());
  const vehiclesQ = useQuery(transportQueries.vehicles());
  const staffQ = useQuery(transportQueries.vehicleStaff());
  const framesQ = useQuery(pricingQueries.priceFrames());
  const templates = dataOr(templatesQ, []);
  const lookups = useMemo<TripLookups>(
    () => ({
      directions: dataOr(directionsQ, []),
      routes: dataOr(routesQ, []),
      stations: dataOr(stationsQ, []),
      vehicleTypes: dataOr(typesQ, []).filter((t) => t.scope === 'line'),
      vehicles: dataOr(vehiclesQ, []),
      staff: dataOr(staffQ, []),
      frames: dataOr(framesQ, []),
    }),
    [directionsQ, routesQ, stationsQ, typesQ, vehiclesQ, staffQ, framesQ],
  );
  // Form phơi cần hướng / tuyến / trạm / loại xe; xe, tài xế, giá chỉ là tuỳ chọn nên không chặn.
  const ready = allLoaded(directionsQ, routesQ, stationsQ, typesQ);

  // Bộ lọc giữ lại khi tải lại trang (F5): tìm, ngày, hướng, tuyến, trạng thái (cùng trang phân trang theo bộ lọc).
  const [search, setSearch] = usePersistedState('search', '', isString);
  // Ô tìm kiếm trên thanh trên khu Đặt vé (?q=) lọc luôn danh sách phơi (cùng ô "Tên phơi").
  useUrlKeyword(setSearch);
  // Mặc định chỉ hiện phơi HÔM NAY (xoá trống ô ngày để xem mọi ngày).
  const [date, setDate] = usePersistedState('date', () => toLocalDateStr(Date.now()), isString);
  const [dirF, setDirF] = usePersistedState('dir', '', isString);
  const [routeF, setRouteF] = usePersistedState('route', '', isString);
  const [statusF, setStatusF] = usePersistedState('status', '', isString);
  // Trạng thái phơi mẫu ('' / 'on' = đang dùng / 'off' = đang tắt) — ô "Trạng thái" đổi sang lựa chọn này khi ở chế độ tạo hàng loạt.
  const [tplStatusF, setTplStatusF] = useState('');
  const [bulkMode, setBulkMode] = useState(false);
  const [tplSel, setTplSel] = useState<Set<number>>(new Set());
  const now = useNow();
  const today = toLocalDateStr(now);
  const [view, setViewState] = useState<ViewMode>(readView);
  const setView = (v: ViewMode) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* không lưu được thì chỉ đổi trong phiên này */
    }
  };
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);

  const [editing, setEditing] = useState<Trip | null | undefined>(undefined);
  const [editingTpl, setEditingTpl] = useState<TripTemplate | null | undefined>(undefined);
  const [cancelling, setCancelling] = useState<Trip[] | null>(null);
  const [routeOf, setRouteOf] = useState<Trip | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const sortedDirs = useMemo(() => [...lookups.directions].sort(byOrder), [lookups.directions]);
  const routeOptions = useMemo(() => lookups.routes.filter((r) => !dirF || String(r.directionId) === dirF).sort(byOrder), [lookups.routes, dirF]);

  // Lọc theo từ khoá sau khi ngừng gõ. Phơi xe: backend lọc (tên, mã, giờ, biển số, loại xe), sắp như sortTripsByDay (ngày mới nhất trước;
  // trong ngày phơi còn bán theo giờ, rồi phơi đã khởi hành / đã hủy / quá giờ 2 tiếng) và cắt trang. Phơi mẫu ít nên vẫn lọc tại đây.
  const typed = useDebounced(search, 200).trim();
  const keyword = typed.toLowerCase();
  const filters = useMemo<TripFilters>(() => ({ q: typed, date, directionId: dirF, routeId: routeF, status: statusF }), [typed, date, dirF, routeF, statusF]);
  const filterKey = JSON.stringify(filters);
  const ps = useServerPaged(filterKey, 12);
  const tripsQ = useQuery(tripQueries.trips(filters, ps));
  const trips = tripsQ.status === 'success' ? tripsQ.data.items : [];
  const total = tripsQ.status === 'success' ? tripsQ.data.total : 0;
  const hasFilter = Object.values(filters).some(Boolean);
  // Phơi chọn để hủy: giữ qua các trang (lưu cả phơi, vì trang khác không còn trong dữ liệu đang tải); đổi bộ lọc thì bỏ chọn hết.
  const [cancelPick, setCancelPick] = useState<{ key: string; trips: Map<number, Trip> }>({ key: filterKey, trips: new Map() });
  const cancelSel = cancelPick.key === filterKey ? cancelPick.trips : new Map<number, Trip>();
  const setCancelSel = (next: Map<number, Trip>) => setCancelPick({ key: filterKey, trips: next });
  // Phơi mẫu dùng chung ô Tên / Hướng / Tuyến với phơi xe; "Trạng thái" = đang dùng / đang tắt; mẫu không có ngày nên không lọc theo ngày.
  const shownTemplates = useMemo(() => {
    const types = new Map(lookups.vehicleTypes.map((t) => [t.id, t.name]));
    return templates
      .filter((t) => {
        if (dirF && String(t.directionId) !== dirF) return false;
        if (routeF && String(t.routeId) !== routeF) return false;
        if (tplStatusF && t.isActive !== (tplStatusF === 'on')) return false;
        return !keyword || [t.name, t.code, t.departTime, types.get(t.vehicleTypeId) ?? ''].join(' ').toLowerCase().includes(keyword);
      })
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.departTime.localeCompare(b.departTime));
  }, [templates, lookups.vehicleTypes, keyword, dirF, routeF, tplStatusF]);

  const cancelable = trips.filter(canCancelTrip); // phơi hủy được của TRANG đang xem
  const pickedTrips = [...cancelSel.values()];
  const pageAllPicked = cancelable.length > 0 && cancelable.every((t) => cancelSel.has(t.id));
  const togglePick = (t: Trip) => {
    const next = new Map(cancelSel);
    if (next.has(t.id)) next.delete(t.id);
    else next.set(t.id, t);
    setCancelSel(next);
  };
  const togglePage = () => {
    const next = new Map(cancelSel);
    for (const t of cancelable) {
      if (pageAllPicked) next.delete(t.id);
      else next.set(t.id, t);
    }
    setCancelSel(next);
  };
  const selectableTpl = shownTemplates.filter((t) => t.isActive);
  const pickedTpl = selectableTpl.filter((t) => tplSel.has(t.id));

  const toggle = (set: Set<number>, id: number) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  const resetFilters = () => {
    setSearch('');
    setDate(today); // về mặc định: hôm nay
    setDirF('');
    setRouteF('');
    setStatusF('');
    setTplStatusF('');
  };
  const toggleBulk = () => {
    setBulkMode((v) => !v);
    setTplSel(new Set());
    setCancelSel(new Map());
  };
  const guard = (fn: () => void) => (ready ? fn() : showToast(NOT_READY, 'warning'));

  const generate = () => {
    const days = dateRange(fromDate, toDate);
    if (!pickedTpl.length) return showToast('Chưa chọn phơi mẫu nào.', 'warning');
    if (!days.length) return showToast('Đến ngày không được nhỏ hơn Từ ngày.', 'warning');
    setConfirm({
      title: 'Tạo phơi xe hàng loạt',
      message: `Sẽ tạo tối đa ${days.length * pickedTpl.length} phơi từ ${pickedTpl.length} phơi mẫu, ${days.length} ngày (${formatDate(fromDate)} – ${formatDate(toDate)}). Phơi cùng mẫu + ngày đã có sẽ được bỏ qua.`,
      confirmLabel: 'Tạo hàng loạt',
      run: async () => {
        const r = await tripApi.generateTrips(
          pickedTpl.map((t) => t.id),
          fromDate,
          toDate,
        );
        showToast(`Đã tạo ${r.created} phơi${r.skipped ? `, bỏ qua ${r.skipped} phơi đã có` : ''}.`);
        setTplSel(new Set());
        setBulkMode(false);
        tripsQ.reload();
      },
    });
  };
  const deleteTemplate = (t: TripTemplate) =>
    setConfirm(
      bulkDeleteRequest({
        title: 'Xoá phơi mẫu',
        noun: 'phơi mẫu',
        items: [t],
        name: (x) => x.name,
        remove: (x) => tripApi.deleteTemplate(x.id),
        failureHint: 'Phơi mẫu đã sinh phơi thì chỉ có thể tắt (bỏ tick "Đang dùng").',
        onDone: () => {
          setEditingTpl(undefined);
          templatesQ.reload();
        },
      }),
    );

  const related = [
    { label: 'danh sách hướng', state: directionsQ, reload: directionsQ.reload },
    { label: 'danh sách tuyến', state: routesQ, reload: routesQ.reload },
    { label: 'danh sách trạm', state: stationsQ, reload: stationsQ.reload },
    { label: 'danh mục loại xe', state: typesQ, reload: typesQ.reload },
    { label: 'danh sách xe', state: vehiclesQ, reload: vehiclesQ.reload },
    { label: 'danh sách tài xế / phụ xe', state: staffQ, reload: staffQ.reload },
    { label: 'bảng giá', state: framesQ, reload: framesQ.reload },
  ];
  const mainQ = bulkMode ? templatesQ : tripsQ;
  const hasBar = bulkMode || pickedTrips.length > 0;

  const seatText = (t: Trip) => (t.seatTotal == null ? '—' : `${t.seatEmpty ?? t.seatTotal}/${t.seatTotal}`);
  /** Dữ liệu + thao tác của một phơi, dùng chung cho thẻ và dòng bảng; `stt` = số thứ tự liên tục qua các trang. */
  const tripView = (t: Trip, stt: number): TripView => {
    const pickable = canCancel && canCancelTrip(t);
    return {
      id: t.id,
      data: {
        stt,
        time: t.departTime,
        dateText: formatDate(t.departDate),
        plate: plateOf(lookups, t.vehicleId),
        status: tripDisplayKey(t, now),
        name: t.name,
        vehicleType: typeName(lookups, t.vehicleTypeId),
        seats: seatText(t),
        price: farePrice(lookups, t.fromStationId, t.toStationId, t.vehicleTypeId),
      },
      picked: pickable && cancelSel.has(t.id),
      check: pickable ? { label: `Chọn để hủy ${t.name}`, on: cancelSel.has(t.id), onToggle: () => togglePick(t) } : undefined,
      onOpen: () => guard(() => setEditing(t)),
      onRoute: () => guard(() => setRouteOf(t)),
      editLabel: canEdit && canChangeCrew(t) ? 'Chỉnh sửa' : 'Xem',
      onEdit: () => guard(() => setEditing(t)),
      onSell: canSell ? () => navigate(`${ROUTES.booking}?trip=${t.id}&date=${t.departDate}`) : undefined,
    };
  };
  const tripCard = (v: TripView) => (
    <TripCard
      key={v.id}
      data={v.data}
      picked={v.picked}
      check={v.check}
      corner={{ label: 'Xem lộ trình', icon: ROUTE_ICON, onClick: v.onRoute }}
      footer={<TripCardFooter editLabel={v.editLabel} onEdit={v.onEdit} onSell={v.onSell} />}
      onOpen={v.onOpen}
    />
  );
  /** Một phơi mẫu — dữ liệu + thao tác dùng chung cho thẻ và dòng bảng; `stt` = số thứ tự trong danh sách đang hiển thị. */
  const templateView = (t: TripTemplate, stt: number): TemplateView => ({
    id: t.id,
    code: t.code,
    data: {
      stt,
      time: t.departTime,
      dateText: `Phơi mẫu · ${t.code}`,
      plate: '',
      status: t.isActive ? 'unassigned' : 'cancelled',
      statusLabel: t.isActive ? 'Đang dùng' : 'Đang tắt',
      name: t.name,
      vehicleType: typeName(lookups, t.vehicleTypeId),
      price: farePrice(lookups, t.fromStationId, t.toStationId, t.vehicleTypeId),
    },
    picked: tplSel.has(t.id),
    check: t.isActive ? { label: `Chọn phơi mẫu ${t.name}`, on: tplSel.has(t.id), onToggle: () => setTplSel((s) => toggle(s, t.id)) } : undefined,
    onOpen: () => (t.isActive ? setTplSel((s) => toggle(s, t.id)) : canManageTemplates && guard(() => setEditingTpl(t))),
    onEdit: canManageTemplates ? () => guard(() => setEditingTpl(t)) : undefined,
  });
  const templateCard = (v: TemplateView) => (
    <TripCard
      key={v.id}
      template
      data={v.data}
      picked={v.picked}
      check={v.check}
      corner={v.onEdit ? { label: 'Sửa phơi mẫu', icon: PEN_ICON, onClick: v.onEdit } : undefined}
      onOpen={v.onOpen}
    />
  );

  return (
    <>
      <div className={styles.toolbar}>
        <FilterField label="Tên phơi" className={styles.fSearch}>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={bulkMode ? 'Tên, mã mẫu, giờ, loại xe...' : 'Tên, mã, biển số...'}
          />
        </FilterField>
        <FilterField label="Ngày khởi hành" className={styles.fDate}>
          {/* Phơi mẫu không có ngày — ngày tạo phơi chọn ở "Từ ngày – Đến ngày" của thanh dưới. */}
          <DateInput
            value={bulkMode ? '' : date}
            onChange={(e) => setDate(e.target.value)}
            disabled={bulkMode}
            title={bulkMode ? 'Phơi mẫu không có ngày — chọn ngày tạo ở "Từ ngày – Đến ngày" bên dưới' : undefined}
          />
        </FilterField>
        <FilterField label="Hướng đi" className={styles.fSelect}>
          <SearchSelect
            value={dirF}
            onChange={(v) => {
              setDirF(v);
              setRouteF('');
            }}
            options={[{ value: '', label: 'Tất cả' }, ...sortedDirs.map((d) => ({ value: String(d.id), label: d.active ? d.label : `${d.label} · đã tắt` }))]}
          />
        </FilterField>
        <FilterField label="Tuyến đi" className={styles.fSelect}>
          <SearchSelect
            value={routeF}
            onChange={setRouteF}
            options={[{ value: '', label: 'Tất cả' }, ...routeOptions.map((r) => ({ value: String(r.id), label: r.active ? r.label : `${r.label} · đã tắt` }))]}
          />
        </FilterField>
        <FilterField label="Trạng thái" className={styles.fSelect}>
          {bulkMode ? (
            <SearchSelect
              value={tplStatusF}
              onChange={setTplStatusF}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'on', label: 'Đang dùng' },
                { value: 'off', label: 'Đang tắt' },
              ]}
            />
          ) : (
            <SearchSelect
              value={statusF}
              onChange={setStatusF}
              options={[{ value: '', label: 'Tất cả' }, ...TRIP_DISPLAY_KEYS.map((k) => ({ value: k, label: TRIP_DISPLAY_LABEL[k] }))]}
            />
          )}
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={resetFilters}>
            Đặt lại
          </button>
          {/* Thẻ / danh sách — cho cả phơi xe và phơi mẫu (tạo hàng loạt), dùng chung một lựa chọn. */}
          <div className={styles.viewToggle} role="group" aria-label="Dạng hiển thị">
            <button type="button" aria-pressed={view === 'grid'} title="Dạng thẻ" aria-label="Dạng thẻ" onClick={() => setView('grid')}>
              {GRID_VIEW_ICON}
            </button>
            <button type="button" aria-pressed={view === 'list'} title="Dạng danh sách" aria-label="Dạng danh sách" onClick={() => setView('list')}>
              {LIST_VIEW_ICON}
            </button>
          </div>
          {canManageTemplates && (
            <button type="button" className={cx(ak.btn, bulkMode && styles.toggleOn)} onClick={toggleBulk}>
              {bulkMode ? 'Hủy chọn phơi mẫu' : 'Tạo phơi xe hàng loạt'}
            </button>
          )}
          {bulkMode
            ? canManageTemplates && (
                <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => guard(() => setEditingTpl(null))}>
                  + Tạo phơi mẫu
                </button>
              )
            : canCreate && (
                <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => guard(() => setEditing(null))}>
                  + Tạo phơi xe
                </button>
              )}
        </ToolbarActions>
      </div>

      <QueryNotice queries={related} />

      <div className={cx(styles.gridWrap, hasBar && styles.gridWrapBar)}>
        {mainQ.status === 'loading' ? (
          <div className={styles.empty}>Đang tải dữ liệu...</div>
        ) : mainQ.status === 'error' ? (
          <div className={cx(styles.empty, ak.textRed)}>
            {mainQ.message}
            <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={mainQ.reload}>
              Thử lại
            </button>
          </div>
        ) : bulkMode ? (
          shownTemplates.length ? (
            view === 'list' ? (
              <TemplateTable rows={shownTemplates.map((t, i) => templateView(t, i + 1))} />
            ) : (
              <div className={styles.grid}>{shownTemplates.map((t, i) => templateCard(templateView(t, i + 1)))}</div>
            )
          ) : (
            <div className={styles.empty}>
              {EMPTY_ICON}
              {templates.length ? 'Không có phơi mẫu phù hợp với bộ lọc.' : 'Chưa có phơi mẫu nào. Bấm “+ Tạo phơi mẫu” để thêm.'}
            </div>
          )
        ) : trips.length ? (
          <>
            {view === 'list' ? (
              <TripTable rows={trips.map((t, i) => tripView(t, (ps.page - 1) * ps.pageSize + i + 1))} />
            ) : (
              <div className={styles.grid}>{trips.map((t, i) => tripCard(tripView(t, (ps.page - 1) * ps.pageSize + i + 1)))}</div>
            )}
            <div className={styles.footer}>
              <TableFooter page={ps.page} pageSize={ps.pageSize} total={total} pageSizes={[12, 24, 48, 96]} onPage={ps.setPage} onPageSize={ps.setPageSize} />
            </div>
          </>
        ) : (
          <div className={styles.empty}>
            {EMPTY_ICON}
            {total > 0 ? (
              // Trang đã hết phơi (vd vừa hủy hết phơi của trang cuối) mà trang trước vẫn còn.
              <>
                Không còn phơi ở trang này.
                <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={() => ps.setPage(1)}>
                  Về trang 1
                </button>
              </>
            ) : hasFilter ? (
              'Không tìm thấy phơi phù hợp với bộ lọc.'
            ) : (
              'Chưa có phơi xe nào.'
            )}
          </div>
        )}
      </div>

      {bulkMode ? (
        <BulkBar
          hint={
            pickedTpl.length ? `Đã chọn ${pickedTpl.length}/${selectableTpl.length} phơi mẫu` : 'Chọn các phơi mẫu bên trên để tạo hàng loạt theo khoảng ngày'
          }
        >
          <div className={styles.bulkActions}>
            <div className={styles.barField}>
              <label htmlFor="bkFrom">Từ ngày</label>
              <DateInput id="bkFrom" value={fromDate} min={today} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div className={styles.barField}>
              <label htmlFor="bkTo">Đến ngày</label>
              <DateInput id="bkTo" value={toDate} min={fromDate || today} onChange={(e) => setToDate(e.target.value)} />
            </div>
            <button
              type="button"
              className={ak.btn}
              disabled={!selectableTpl.length}
              onClick={() => setTplSel(pickedTpl.length === selectableTpl.length ? new Set() : new Set(selectableTpl.map((t) => t.id)))}
            >
              {pickedTpl.length && pickedTpl.length === selectableTpl.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
            </button>
            <button type="button" className={ak.btn} onClick={toggleBulk}>
              Hủy
            </button>
            <button type="button" className={cx(ak.btn, ak.btnPrimary)} disabled={!pickedTpl.length} onClick={generate}>
              Tạo hàng loạt
            </button>
          </div>
        </BulkBar>
      ) : (
        pickedTrips.length > 0 && (
          <BulkBar hint={`Đã chọn ${pickedTrips.length} phơi`}>
            <button type="button" className={ak.btn} onClick={() => setCancelSel(new Map())}>
              Hủy
            </button>
            <button type="button" className={ak.btn} disabled={!cancelable.length} onClick={togglePage}>
              {pageAllPicked ? 'Bỏ chọn trang này' : 'Chọn cả trang này'}
            </button>
            <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => setCancelling(pickedTrips)}>
              Hủy phơi xe
            </button>
          </BulkBar>
        )
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editing !== undefined && (
        <TripModal
          trip={editing}
          lookups={lookups}
          canEdit={editing ? canEdit : canCreate}
          canCancel={canCancel}
          onCancel={(t) => setCancelling([t])}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            tripsQ.reload();
          }}
        />
      )}
      {editingTpl !== undefined && (
        <TemplateModal
          template={editingTpl}
          lookups={lookups}
          canDelete={canManageTemplates}
          onDelete={deleteTemplate}
          onClose={() => setEditingTpl(undefined)}
          onSaved={() => {
            setEditingTpl(undefined);
            templatesQ.reload();
          }}
        />
      )}
      {cancelling && (
        <CancelTripsModal
          trips={cancelling}
          onClose={() => setCancelling(null)}
          onDone={() => {
            setCancelSel(new Map());
            setEditing(undefined);
            tripsQ.reload();
          }}
        />
      )}
      {routeOf && <RouteTimelineModal trip={routeOf} lookups={lookups} onClose={() => setRouteOf(null)} />}
    </>
  );
}
