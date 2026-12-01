import { useMemo, useState } from 'react';
import { accountQueries } from '@/entities/account';
import type { Account } from '@/entities/account';
import { authLogApi } from '@/entities/activity-log';
import { isRootAdmin, useSession, useSessionState } from '@/entities/session';
import {
  CheckGroupPicker,
  isProtectedEmployee,
  PermissionPicker,
  protectedKeysOf,
  regionKeysOf,
  regionLabel,
  canHaveAccount,
  usePermissionCatalog,
  visibleStationIds,
  worksAtStation,
  staffQueries,
} from '@/entities/staff';
import type { Employee, EmployeeType, Station } from '@/entities/staff';
import { AccountModal } from '@/features/edit-account';
import { LockModal } from '@/features/lock-account';
import { allLoaded, dataOr, useQuery } from '@/shared/api';
import { formatDateTime, usePaged, useSelection } from '@/shared/lib';
import {
  AdminModal,
  ak,
  BulkBar,
  ConfirmModal,
  cx,
  FilterField,
  HoverHint,
  QueryNotice,
  RowMenu,
  SectionBlock,
  showToast,
  StateRows,
  TableFooter,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import styles from './AccountsPage.module.css';

type StatusFilter = '' | 'active' | 'inactive' | 'must_change';
/** Mục "Chưa gán trạm" của bộ lọc Trạm: tài khoản mà nhân viên chưa có trạm làm việc nào. */
const NO_STATION = '__none';
/** Mục "Quản trị gốc" của bộ lọc Loại nhân viên (ERD): tài khoản không có hồ sơ nhân viên (users.employee_id NULL chỉ khi is_root). */
const ROOT_TYPE = '__root';
const isRoot = (a: Account) => a.employeeId == null;

function useCurrentUserId(): string {
  const s = useSessionState();
  return s.status === 'authenticated' ? s.session.user.id : '';
}

/** Chi tiết quyền của tài khoản = quyền của loại nhân viên (chỉ xem, nhóm theo permission_groups). */
function PermissionsModal({ account, type, onClose }: { account: Account; type: EmployeeType; onClose: () => void }) {
  const catalog = usePermissionCatalog();
  return (
    <AdminModal title={`Quyền của tài khoản — ${account.username}`} wide onClose={onClose}>
      <PermissionPicker
        title={`Quyền theo loại nhân viên: ${type.name}`}
        hint="Muốn đổi quyền thì đổi loại ở trang Quản lý nhân viên, hoặc sửa quyền của loại ở Cấu hình nhân sự."
        catalog={catalog}
        value={type.permissions}
        hide={(p) => !type.permissions.includes(p.key)}
      />
    </AdminModal>
  );
}

/** Trạm làm việc của tài khoản = trạm của hồ sơ nhân viên (chỉ xem, nhóm theo khu vực, đánh dấu trạm chính). */
function StationsModal({ account, employee, stations, onClose }: { account: Account; employee: Employee; stations: Station[]; onClose: () => void }) {
  // Trạm làm việc = trạm lẻ + mọi trạm active của khu vực đang gán.
  const ids = visibleStationIds(employee.stationIds, employee.regionKeys, stations);
  const mine = stations.filter((s) => ids.includes(s.id));
  const regions = [...new Set(mine.map((s) => s.region))];
  return (
    <AdminModal title={`Trạm làm việc — ${account.username}`} wide onClose={onClose}>
      <CheckGroupPicker
        title={`${employee.fullName} · ${mine.length} trạm`}
        hint="Muốn đổi trạm thì sửa hồ sơ ở trang Quản lý nhân viên."
        groups={regions.map((r) => ({
          key: r,
          label: r ? regionLabel(mine, r) : 'Chưa có khu vực',
          items: mine
            .filter((s) => s.region === r)
            .map((s) => ({ key: String(s.id), label: s.id === employee.primaryStationId ? `${s.name} (trạm chính)` : s.name })),
        }))}
        value={ids.map(String)}
      />
    </AdminModal>
  );
}

/**
 * Nhân sự > Tài khoản — tài khoản truy cập hệ thống (bảng users): thêm/sửa (kể cả tên đăng nhập, mật khẩu), khoá/mở khoá.
 * Quyền lấy từ loại nhân viên; SĐT, email, loại chỉ hiển thị từ hồ sơ nhân viên.
 * Không xoá tài khoản (giữ lịch sử phiên, người tạo). Giao diện port từ admin-accounts.js của source cũ.
 */
export function AccountsPage() {
  const accounts = useQuery(accountQueries.accounts());
  const typesQ = useQuery(staffQueries.employeeTypes());
  const employeesQ = useQuery(staffQueries.employees());
  const stationsQ = useQuery(staffQueries.stations());
  const statusesQ = useQuery(staffQueries.employmentStatuses());
  const types = dataOr(typesQ, []);
  const employees = dataOr(employeesQ, []);
  const stations = dataOr(stationsQ, []);
  const statuses = dataOr(statusesQ, []);
  const all = dataOr(accounts, []);
  const meId = useCurrentUserId();
  const session = useSession();
  const root = !!session && isRootAdmin(session);
  const catalog = usePermissionCatalog();
  const protectedKeys = protectedKeysOf(dataOr(catalog, { groups: [] }));
  // Người không phải admin gốc: chưa đủ danh mục quyền + loại + nhân viên thì chưa biết ai thuộc nhóm được bảo vệ → chưa hiện thao tác.
  const guardReady = root || allLoaded(catalog, typesQ, employeesQ);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [station, setStation] = useState('');
  const [region, setRegion] = useState('');
  const selection = useSelection<string>();
  const [editing, setEditing] = useState<Account | null | undefined>(undefined);
  const [permsFor, setPermsFor] = useState<{ account: Account; type: EmployeeType } | null>(null);
  const [stationsFor, setStationsFor] = useState<{ account: Account; employee: Employee } | null>(null);
  const [locking, setLocking] = useState<{ accounts: Account[]; lock: boolean } | null>(null);
  const [unlocking, setUnlocking] = useState<ConfirmRequest | null>(null);

  // Tra theo khoá cho từng dòng bảng (Map) thay vì .find() trên cả danh sách mỗi dòng.
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const employeeById = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const lockingStatus = useMemo(() => new Map(statuses.filter((s) => s.locksAccount).map((s) => [s.code, s])), [statuses]);
  const stationById = useMemo(() => new Map(stations.map((s) => [s.id, s])), [stations]);
  const typeOf = (id: number | undefined) => (id == null ? undefined : typeById.get(id));
  // Ghép tài khoản với hồ sơ theo users.employee_id (admin gốc không có hồ sơ).
  const employeeOf = (a: Account) => (a.employeeId == null ? undefined : employeeById.get(a.employeeId));
  /** Trạng thái nhân viên có locks_account (tạm ngưng, nghỉ việc...) thì tài khoản không đăng nhập được dù is_active = true. */
  const employeeLock = (emp: Employee | undefined) => (emp ? lockingStatus.get(emp.statusCode) : undefined);
  // Đăng nhập được = không khóa thủ công, không khóa nhập sai (ERD v3.2 bậc 3) và nhân viên không ở trạng thái khóa.
  const canLogin = (a: Account) => a.isActive && !a.failedLoginLocked && !employeeLock(employeeOf(a));
  /** Mở khóa nhập sai (quyền manage_accounts, backend kiểm): không có nút ở dòng của chính mình; nhóm được bảo vệ chỉ admin gốc. */
  const unlockLogin = (a: Account) =>
    setUnlocking({
      title: 'Mở khóa nhập sai',
      message: `Mở khóa nhập sai cho ${a.username}? Bộ đếm sai về 0 và người dùng đăng nhập lại được.`,
      confirmLabel: 'Mở khóa',
      run: async () => {
        await authLogApi.unlockAccount(a.id);
        showToast('Đã mở khóa nhập sai.');
        accounts.reload();
      },
    });

  // ERD quy tắc p (khớp backend): chỉ tạo tài khoản cho nhân viên ở trạng thái KHÔNG khoá đăng nhập.
  // Chưa tải được danh mục trạng thái thì chỉ cho trạng thái working (luôn không khoá).
  const canOpenAccount = (e: Employee) => canHaveAccount(e, statusesQ.status === 'success' ? statuses : null);
  // Truy vấn phụ lỗi → báo kèm nút Thử lại; ô phụ thuộc dữ liệu đó hiện "—" thay vì giá trị mặc định sai ("Chưa gắn nhân viên", "Hoạt động"...).
  const related = [
    { label: 'danh sách nhân viên', state: employeesQ, reload: employeesQ.reload },
    { label: 'danh sách loại nhân viên', state: typesQ, reload: typesQ.reload },
    { label: 'danh sách trạm', state: stationsQ, reload: stationsQ.reload },
    { label: 'danh mục trạng thái', state: statusesQ, reload: statusesQ.reload },
    ...(root ? [] : [{ label: 'danh mục quyền', state: catalog, reload: catalog.reload }]),
  ];
  const employeesKnown = employeesQ.status === 'success';
  // Khoá theo trạng thái nhân viên cần cả nhân viên lẫn danh mục trạng thái; admin gốc / tài khoản đã khoá thì không phụ thuộc.
  const loginKnown = (a: Account) => isRoot(a) || !a.isActive || (employeesKnown && statusesQ.status === 'success');
  /**
   * ERD quy tắc b, c, d: tài khoản admin gốc và tài khoản của nhóm nhân sự chỉ admin gốc sửa, khoá/mở khoá, đặt mật khẩu, đổi tên;
   * không ai tự sửa tài khoản của mình (đổi mật khẩu ở trang Đổi mật khẩu). Frontend chỉ ẩn thao tác — backend vẫn kiểm.
   */
  const lockedReason = (a: Account): string | null => {
    // Áp cả cho admin gốc: dòng admin gốc chỉ đọc (ERD mục ADMIN GỐC; backend từ chối mọi thao tác trên tài khoản gốc).
    if (a.id === meId) return 'Tài khoản của bạn';
    if (isRoot(a)) return root ? 'Quản trị gốc' : 'Chỉ admin gốc';
    if (root) return null;
    if (!guardReady)
      return catalog.status === 'error' || typesQ.status === 'error' || employeesQ.status === 'error' ? 'Không tải được dữ liệu phân quyền' : 'Đang tải...';
    if (isProtectedEmployee(employeeOf(a), types, protectedKeys)) return 'Chỉ admin gốc';
    return null;
  };

  const kw = search.trim().toLowerCase();
  const filtered = all.filter((a) => {
    const emp = employeeOf(a);
    if (typeFilter === ROOT_TYPE ? !isRoot(a) : typeFilter && String(emp?.employeeTypeId) !== typeFilter) return false;
    if (status === 'active' && !canLogin(a)) return false;
    if (status === 'inactive' && canLogin(a)) return false;
    if (status === 'must_change' && !a.mustChangePassword) return false;
    // Trạm: khớp bất kỳ trạm làm việc của nhân viên = trạm gán lẻ HỢP trạm của khu vực đang gán (khớp danh sách "Trạm làm việc").
    // Admin gốc (Mọi trạm) không có dòng gán nên chỉ hiện ở mục Tất cả.
    if (
      station === NO_STATION
        ? isRoot(a) || !!(emp?.stationIds.length || emp?.regionKeys.length)
        : station && !(emp && worksAtStation(emp.stationIds, emp.regionKeys, Number(station), stations))
    )
      return false;
    // Khu vực: khớp bất kỳ khu vực đang gán (employee_scope_regions).
    if (region && !emp?.regionKeys.includes(region)) return false;
    if (!kw) return true;
    // ERD: tìm theo username, họ tên, tên loại.
    return `${a.username} ${emp?.fullName ?? ''} ${typeOf(emp?.employeeTypeId)?.name ?? ''}`.toLowerCase().includes(kw);
  });

  // Chọn để khoá hàng loạt: không tự khoá chính mình; đang khóa theo nhân viên thì Khóa/Mở khóa tài khoản không có tác dụng
  // (đổi trạng thái ở trang Quản lý nhân viên). Dùng chung cho "Chọn tất cả" và ô chọn từng dòng.
  const canSelect = (a: Account) => a.isActive && a.id !== meId && !employeeLock(employeeOf(a)) && !lockedReason(a);
  const lockable = filtered.filter(canSelect);
  // Đã chọn (mọi trang, theo bộ lọc) — thao tác hàng loạt áp cho tập này.
  const visibleSelected = lockable.filter((a) => selection.selected.has(a.id));
  // Phân trang phía frontend (đổi bộ lọc → về trang 1; tải lại → giữ trang). Ô đầu bảng chọn / bỏ các dòng của TRANG này.
  const paged = usePaged(filtered, JSON.stringify([search, typeFilter, status, station, region]));
  const pageLockable = paged.pageItems.filter(canSelect);
  const allChecked = pageLockable.length > 0 && pageLockable.every((a) => selection.selected.has(a.id));

  const closeAndReload = () => {
    setEditing(undefined);
    setLocking(null);
    selection.clear();
    accounts.reload();
    employeesQ.reload(); // tạo tài khoản mới gắn vào nhân viên → cột "Tài khoản & Nhân viên" cần dữ liệu mới
  };

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm tài khoản" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên đăng nhập, họ tên, loại nhân viên..." />
        </FilterField>
        <FilterField label="Loại nhân viên" size="grow">
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">Tất cả loại</option>
            <option value={ROOT_TYPE}>Quản trị gốc</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Trạng thái" size="grow">
          <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
            <option value="">Tất cả trạng thái</option>
            <option value="active">Hoạt động</option>
            <option value="inactive">Đang bị khóa</option>
            <option value="must_change">Phải đổi mật khẩu</option>
          </select>
        </FilterField>
        <FilterField label="Trạm xe" size="grow">
          <select value={station} onChange={(e) => setStation(e.target.value)}>
            <option value="">Tất cả trạm</option>
            <option value={NO_STATION}>Chưa gán trạm</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Khu vực" size="grow">
          <select value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="">Tất cả khu vực</option>
            {regionKeysOf(stations).map((r) => (
              <option key={r} value={r}>
                {regionLabel(stations, r)}
              </option>
            ))}
          </select>
        </FilterField>
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={() => {
              setSearch('');
              setTypeFilter('');
              setStatus('');
              setStation('');
              setRegion('');
            }}
          >
            Đặt lại
          </button>
          <button
            type="button"
            className={cx(ak.btn, ak.btnPrimary)}
            onClick={() => {
              if (!guardReady) return showToast('Chưa tải xong dữ liệu phân quyền — vui lòng đợi hoặc bấm Thử lại.', 'warning');
              employeesQ.reload(); // danh sách nhân viên chưa có tài khoản phải mới nhất
              setEditing(null);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" width="14" height="14" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Thêm tài khoản mới
          </button>
        </ToolbarActions>
      </Toolbar>
      <QueryNotice queries={related} />

      <SectionBlock
        title="Danh sách tài khoản truy cập hệ thống"
        count={accounts.status === 'success' ? `Hiển thị ${filtered.length} / ${all.length} tài khoản` : undefined}
      >
        <table className={cx(ak.table, ak.dense)}>
          <thead>
            <tr>
              <th className={styles.colStt}>STT</th>
              <th className={ak.colName}>Tài khoản &amp; Nhân viên</th>
              <th className={ak.center}>Loại nhân viên</th>
              <th className={ak.colPhone}>SĐT liên hệ</th>
              <th className={ak.center}>Quyền</th>
              <th className={ak.colName}>Trạm</th>
              <th className={ak.colDate}>Đăng nhập</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
              <th className={ak.colCheck}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả trong trang"
                  checked={allChecked}
                  disabled={!pageLockable.length}
                  onChange={(e) => (e.target.checked ? selection.addMany : selection.removeMany)(pageLockable.map((a) => a.id))}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={accounts}
              onRetry={accounts.reload}
              colSpan={10}
              count={filtered.length}
              empty={all.length ? 'Không tìm thấy tài khoản nào phù hợp bộ lọc.' : 'Chưa có tài khoản nào.'}
            >
              {paged.pageItems.map((a, i) => {
                const emp = employeeOf(a);
                const type = typeOf(emp?.employeeTypeId);
                const lock = employeeLock(emp);
                const isMe = a.id === meId;
                const selectable = canSelect(a);
                const sel = selectable && selection.selected.has(a.id);
                return (
                  <tr key={a.id} className={cx(!canLogin(a) && styles.rowInactive, sel && ak.selectedRow)}>
                    <td className={ak.num}>{paged.start + i + 1}</td>
                    <td className={ak.colName}>
                      <div className={styles.user}>
                        <span className={styles.avatar}>{(a.username[0] || 'A').toUpperCase()}</span>
                        <div>
                          <div className={styles.username}>{a.username}</div>
                          <div className={ak.cellSub}>
                            {emp ? `${emp.employeeCode} · ${emp.fullName}` : employeesKnown || isRoot(a) ? 'Chưa gắn nhân viên' : '—'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className={ak.center}>{type ? <span className={cx(ak.badge, ak.badgeBlue)}>{type.name}</span> : '—'}</td>
                    <td className={ak.colPhone}>{emp?.phoneNumber || '—'}</td>
                    {/* Quyền lấy từ loại nhân viên (employee_type_permissions); đổi quyền = đổi loại ở trang Nhân viên. */}
                    <td className={ak.center}>
                      {!type ? (
                        '—'
                      ) : type.permissions.length ? (
                        <button type="button" className={ak.linkBtn} onClick={() => setPermsFor({ account: a, type })} title="Xem chi tiết quyền">
                          {type.permissions.length} quyền
                        </button>
                      ) : (
                        <span className={ak.hintInline}>Chưa gán quyền</span>
                      )}
                    </td>
                    <td className={ak.colName}>
                      {isRoot(a) ? (
                        <span>Mọi trạm</span>
                      ) : emp && (emp.stationIds.length || emp.regionKeys.length) ? (
                        <button
                          type="button"
                          className={ak.linkBtn}
                          onClick={() => setStationsFor({ account: a, employee: emp })}
                          title="Xem các trạm làm việc"
                        >
                          {(emp.primaryStationId != null && stationById.get(emp.primaryStationId)?.name) ||
                            `${visibleStationIds(emp.stationIds, emp.regionKeys, stations).length} trạm`}
                        </button>
                      ) : employeesKnown ? (
                        <span className={ak.hintInline}>Chưa gán trạm</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={cx(ak.mono, ak.colDate)}>
                      {/* Ngày một dòng, giờ xuống dòng dưới để cột hẹp lại; "—" khi chưa đăng nhập. */}
                      {formatDateTime(a.lastLoginAt)
                        .split(' ')
                        .map((part, k) => (
                          <div key={k} className={k ? ak.cellSub : undefined}>
                            {part}
                          </div>
                        ))}
                    </td>
                    {/* Nguyên nhân khóa (theo nhân viên hoặc lý do khóa tay) chỉ hiện khi rê chuột / focus (HoverHint). */}
                    <td className={ak.colStatus}>
                      {loginKnown(a) ? (
                        <HoverHint
                          hint={
                            [
                              lock && `Nhân viên ${lock.name.toLowerCase()}`,
                              !a.isActive && a.lockReason,
                              a.failedLoginLocked && 'Khóa do nhập sai mật khẩu, chờ quản trị mở khóa',
                            ]
                              .filter(Boolean)
                              .join(' · ') || undefined
                          }
                        >
                          <span className={cx(ak.statusBadge, canLogin(a) ? ak.statusCreate : ak.statusUpdate)}>
                            <span className={ak.statusDot} />
                            {canLogin(a) ? 'Hoạt động' : 'Tạm khóa'}
                          </span>
                        </HoverHint>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={cx(ak.rowActions, styles.keepOpaque)}>
                      {lockedReason(a) ? (
                        // Ngoại lệ ERD (mục ADMIN GỐC): dòng admin gốc chỉ đọc, nhưng admin gốc KHÁC được Mở khóa nhập sai khi tài khoản đó đang bị khóa.
                        root && isRoot(a) && !isMe && a.failedLoginLocked ? (
                          <RowMenu items={[{ label: 'Mở khóa nhập sai', onClick: () => unlockLogin(a) }]} />
                        ) : (
                          <span className={ak.hintInline}>{lockedReason(a)}</span>
                        )
                      ) : (
                        <RowMenu
                          items={[
                            { label: 'Sửa', onClick: () => setEditing(a) },
                            ...(a.failedLoginLocked ? [{ label: 'Mở khóa nhập sai', onClick: () => unlockLogin(a) }] : []),
                            ...(isMe || lock
                              ? []
                              : [
                                  {
                                    label: a.isActive ? 'Khóa' : 'Mở khóa',
                                    danger: a.isActive,
                                    onClick: () => setLocking({ accounts: [a], lock: a.isActive }),
                                  },
                                ]),
                          ]}
                        />
                      )}
                    </td>
                    <td className={ak.colCheck}>
                      <input
                        type="checkbox"
                        aria-label={`Chọn ${a.username}`}
                        checked={sel}
                        disabled={!selectable}
                        onChange={(e) => selection.toggle(a.id, e.target.checked)}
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

      {visibleSelected.length > 0 && (
        <BulkBar hint={`Đã chọn ${visibleSelected.length} tài khoản`}>
          <button type="button" className={ak.btn} onClick={selection.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => setLocking({ accounts: visibleSelected, lock: true })}>
            Khóa các tài khoản đã chọn
          </button>
        </BulkBar>
      )}

      {unlocking && <ConfirmModal request={unlocking} onClose={() => setUnlocking(null)} />}
      {locking && <LockModal accounts={locking.accounts} lock={locking.lock} onClose={() => setLocking(null)} onDone={closeAndReload} />}
      {editing !== undefined && (
        <AccountModal
          account={editing}
          types={types}
          employeesQ={employeesQ}
          linkedEmployeeIds={new Set(all.flatMap((a) => (a.employeeId == null ? [] : [a.employeeId])))}
          canCreateFor={(e) => canOpenAccount(e) && (root || (e.userId !== meId && !isProtectedEmployee(e, types, protectedKeys)))}
          onClose={() => setEditing(undefined)}
          onSaved={closeAndReload}
        />
      )}
      {permsFor && <PermissionsModal account={permsFor.account} type={permsFor.type} onClose={() => setPermsFor(null)} />}
      {stationsFor && <StationsModal account={stationsFor.account} employee={stationsFor.employee} stations={stations} onClose={() => setStationsFor(null)} />}
    </>
  );
}
