import { useMemo, useState } from 'react';
import { accountQueries } from '@/entities/account';
import type { Account } from '@/entities/account';
import { isRootAdmin, useSession } from '@/entities/session';
import {
  canHaveAccount,
  CheckGroupPicker,
  exceedsCeiling,
  isProtectedEmployee,
  protectedKeysOf,
  regionKeysOf,
  regionLabel,
  usePermissionCatalog,
  visibleStationIds,
  worksAtStation,
  staffQueries,
} from '@/entities/staff';
import type { Employee, EmployeeType, Station } from '@/entities/staff';
import { StatusModal } from '@/features/change-employee-status';
import { AccountModal } from '@/features/edit-account';
import { EmployeeModal } from '@/features/edit-employee';
import { grantCeiling, stationScope } from '@/features/hr-delegation';
import { allLoaded, dataOr, useQuery } from '@/shared/api';
import type { QueryState } from '@/shared/api';
import { DEFAULT_PAGE_SIZE, formatDate, toLocalDateStr, useDebounced, usePaged, useServerPaged } from '@/shared/lib';
import {
  AdminModal,
  ak,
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
import styles from './StaffPage.module.css';

/** Mục "Chưa gán trạm hoặc khu vực" của bộ lọc Trạm / Khu vực (ERD): nhân viên không có trạm lẫn khu vực nào. */
const UNASSIGNED = '__none';

const STATUS_BADGE: Record<string, string> = { working: ak.badgeOn, suspended: ak.badgeBlue, left: ak.badgeOff };
const EXPIRY_WARN_DAYS = 30;

/** Bằng lái: hết hạn / sắp hết hạn (trong 30 ngày) thì tô đỏ hạng bằng; '' nếu còn hạn hoặc không theo dõi. */
function licenseWarning(expiry: string): string {
  if (!expiry) return '';
  const today = toLocalDateStr(Date.now());
  if (expiry < today) return 'Hết hạn';
  return (Date.parse(expiry) - Date.parse(today)) / 86_400_000 <= EXPIRY_WARN_DAYS ? 'Sắp hết hạn' : '';
}

/** Khu vực được xem của nhân viên (chỉ xem): mỗi khu vực đang gán kèm các trạm của nó, đánh dấu trạm chính. */
function ScopeRegionsModal({ employee, stations, onClose }: { employee: Employee; stations: Station[]; onClose: () => void }) {
  const ids = visibleStationIds([], employee.regionKeys, stations);
  return (
    <AdminModal title={`Khu vực được xem — ${employee.fullName}`} wide onClose={onClose}>
      <CheckGroupPicker
        title={`${employee.employeeCode} · ${employee.regionKeys.length} khu vực`}
        hint="Muốn đổi khu vực thì bấm Sửa hồ sơ."
        groups={employee.regionKeys.map((r) => {
          const items = stations.filter((s) => s.region === r);
          return {
            key: r,
            label: `${regionLabel(stations, r)} (${items.length} trạm)`,
            items: items.map((s) => ({ key: String(s.id), label: s.id === employee.primaryStationId ? `${s.name} (trạm chính)` : s.name })),
          };
        })}
        value={ids.map(String)}
      />
    </AdminModal>
  );
}

/**
 * Nhân sự > Quản lý nhân viên — hồ sơ nhân sự (bảng employees, ERD v3.2). Không xoá hồ sơ: nghỉ việc đổi trạng thái sang Nghỉ việc
 * (kèm ngày nghỉ và lý do) để giữ lịch sử. Loại nhân viên quyết định quyền và việc bắt buộc bằng lái; trạm/khu vực quyết định phạm vi xem dữ liệu.
 */
export function StaffPage() {
  // Tài khoản gắn với nhân viên qua users.employee_id — đọc từ danh sách tài khoản để luôn khớp sau khi tạo hoặc đổi tên.
  const accountsQ = useQuery(accountQueries.accounts());
  const accounts = dataOr(accountsQ, []);
  const stationsQ = useQuery(staffQueries.stations());
  const typesQ = useQuery(staffQueries.employeeTypes());
  const statusesQ = useQuery(staffQueries.employmentStatuses());
  const stations = dataOr(stationsQ, []);
  const types = dataOr(typesQ, []);
  const statuses = dataOr(statusesQ, []);
  const regions = regionKeysOf(stations);
  // Trần ủy quyền (ERD quy tắc e): HR chỉ chọn được loại mà phần quyền MỚI THÊM so với loại hiện tại nằm trong phạm vi được phép cấp.
  const session = useSession();
  const root = !!session && isRootAdmin(session);
  const ceiling = grantCeiling(session);
  // ERD quy tắc g: chỉ thêm được trạm / khu vực trong phạm vi xem của mình. Phạm vi tính từ hồ sơ của CHÍNH người đăng nhập (tra riêng, không tải cả danh sách);
  // admin gốc không cần tra. Form chỉ mở khi hồ sơ này + trạm đã tải → không còn pending.
  const meQ = useQuery(staffQueries.myEmployee(!!session && !root, session?.user.id ?? '', session?.user.username ?? ''));
  const scope = stationScope(session, meQ, stationsQ);
  const catalog = usePermissionCatalog();
  const protectedKeys = protectedKeysOf(dataOr(catalog, { groups: [] }));
  /**
   * ERD quy tắc b, c: hồ sơ nhóm nhân sự chỉ admin gốc sửa; không ai tự sửa hồ sơ, trạng thái của chính mình. Chưa tải đủ danh mục quyền
   * + loại thì chưa biết ai được bảo vệ → chưa hiện thao tác. Frontend chỉ ẩn — backend vẫn kiểm.
   */
  const lockedReason = (e: Employee): string | null => {
    if (root) return null;
    if (!allLoaded(catalog, typesQ)) return catalog.status === 'error' || typesQ.status === 'error' ? 'Không tải được dữ liệu phân quyền' : 'Đang tải...';
    if (session && e.userId === session.user.id) return 'Hồ sơ của bạn';
    return isProtectedEmployee(e, types, protectedKeys) ? 'Chỉ admin gốc' : null;
  };
  const typeBlockedFor = (emp: Employee | null) => (t: EmployeeType) => {
    if (ceiling.kind !== 'limited') return null;
    const prev = emp ? (types.find((x) => x.id === emp.employeeTypeId)?.permissions ?? []) : [];
    return exceedsCeiling(prev, t.permissions, ceiling.keys).length ? 'vượt phạm vi quyền được phép cấp' : null;
  };
  const [search, setSearch] = useState('');
  const [typeId, setTypeId] = useState('');
  const [status, setStatus] = useState('');
  const [station, setStation] = useState('');
  const [region, setRegion] = useState('');

  // Danh sách nhân viên có ~1000 dòng nên mặc định để BACKEND phân trang + tìm theo `q` (mã / tên / SĐT / tài khoản). Bốn bộ lọc Loại / Trạng thái / Trạm /
  // Khu vực backend chưa hỗ trợ (BACKEND_TODO) → khi bật bất kỳ bộ lọc nào thì tải cả danh sách và lọc ở trình duyệt như trước.
  const structured = !!(typeId || status || station || region);
  const debouncedSearch = useDebounced(search);
  const serverPaged = useServerPaged(`q:${debouncedSearch.trim()}`, DEFAULT_PAGE_SIZE);
  const pageQ = useQuery(staffQueries.employeesPage(!structured, debouncedSearch, serverPaged.page, serverPaged.pageSize));
  const fullQ = useQuery(staffQueries.employeesIf(structured));
  const pageRows = pageQ.status === 'success' ? pageQ.data.items : null;
  const employees: QueryState<Employee[]> = useMemo(
    () => (structured ? fullQ : pageRows ? { status: 'success', data: pageRows } : pageQ.status === 'error' ? { status: 'error', message: pageQ.message } : { status: 'loading' }),
    [structured, fullQ, pageRows, pageQ],
  );
  const all = dataOr(employees, []);
  const total = !structured && pageQ.status === 'success' ? pageQ.data.total : all.length;
  const reloadEmployees = () => {
    (structured ? fullQ : pageQ).reload();
    meQ.reload(); // sửa hồ sơ của chính mình đổi phạm vi trạm
  };
  const [editing, setEditing] = useState<Employee | null | undefined>(undefined);
  const [changing, setChanging] = useState<Employee | null>(null);
  const [regionsFor, setRegionsFor] = useState<Employee | null>(null);
  // Nhân viên đang được tạo tài khoản (mở từ menu Cập nhật của dòng).
  const [creatingFor, setCreatingFor] = useState<Employee | null>(null);
  // Modal chỉ mở khi danh mục đã tải xong: thiếu loại NV thì không biết loại có bắt buộc bằng lái (lưu sẽ xoá bằng lái),
  // thiếu trạm thì trạm của khu vực không được tick sẵn; thiếu trạng thái thì ô chọn trạng thái rỗng. Lỗi tải → nút Thử lại ở QueryNotice.
  const whenLoaded = (queries: QueryState<unknown>[], what: string, open: () => void) =>
    allLoaded(...queries) ? open() : showToast(`Chưa tải xong ${what} — vui lòng đợi hoặc bấm Thử lại.`, 'warning');
  // Truy vấn phụ lỗi → báo kèm nút Thử lại (không âm thầm hiện "Chưa có tài khoản", mã trạng thái thô...).
  const related = [
    { label: 'danh sách tài khoản', state: accountsQ, reload: accountsQ.reload },
    { label: 'danh sách trạm', state: stationsQ, reload: stationsQ.reload },
    { label: 'danh sách loại nhân viên', state: typesQ, reload: typesQ.reload },
    { label: 'danh mục trạng thái', state: statusesQ, reload: statusesQ.reload },
    // Danh mục quyền chỉ cần để nhận nhóm được bảo vệ (người không phải admin gốc).
    ...(root ? [] : [{ label: 'danh mục quyền', state: catalog, reload: catalog.reload }]),
  ];
  const openEditor = (e: Employee | null) => whenLoaded([typesQ, stationsQ, meQ], 'loại nhân viên và trạm', () => setEditing(e));
  const openStatus = (e: Employee) => whenLoaded([statusesQ], 'danh mục trạng thái', () => setChanging(e));

  // Tra theo khoá cho từng dòng bảng (Map) thay vì .find() trên cả danh sách mỗi dòng.
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const stationById = useMemo(() => new Map(stations.map((s) => [s.id, s])), [stations]);
  const statusByCode = useMemo(() => new Map(statuses.map((s) => [s.code, s])), [statuses]);
  // Tài khoản của từng nhân viên (users.employee_id) — tra theo khoá; danh sách tài khoản chưa tải xong thì chưa biết.
  const accountByEmployee = useMemo(() => {
    const m = new Map<number, Account>();
    for (const a of accounts) if (a.employeeId != null) m.set(a.employeeId, a);
    return m;
  }, [accounts]);
  const typeName = (id: number) => typeById.get(id)?.name ?? '—';
  const stationName = (id: number | null) => (id == null ? '' : (stationById.get(id)?.name ?? ''));
  const statusName = (code: string) => statusByCode.get(code)?.name ?? code;

  const filtered = useMemo(() => {
    if (!structured) return all; // backend đã lọc theo `q` và cắt trang
    const kw = search.trim().toLowerCase();
    return all.filter((e) => {
      if (kw && ![e.fullName, e.employeeCode, e.phoneNumber, e.email].some((v) => v.toLowerCase().includes(kw))) return false;
      if (typeId && String(e.employeeTypeId) !== typeId) return false;
      if (status && e.statusCode !== status) return false;
      if (station === UNASSIGNED || region === UNASSIGNED) return !e.stationIds.length && !e.regionKeys.length;
      // Trạm: khớp bất kỳ trạm làm việc (trạm gán lẻ HỢP trạm của khu vực đang gán). Khu vực: chỉ khớp khu vực đang gán (ERD), không suy từ trạm lẻ.
      if (station && !worksAtStation(e.stationIds, e.regionKeys, Number(station), stations)) return false;
      return !region || e.regionKeys.includes(region);
    });
  }, [structured, all, search, typeId, status, station, region, stations]);
  // Phân trang phía frontend (đổi bộ lọc → về trang 1; tải lại → giữ trang).
  const paged = usePaged(filtered, JSON.stringify([search, typeId, status, station, region]));
  // Dòng hiển thị và số thứ tự đầu trang: chế độ backend phân trang thì `filtered` đã là đúng trang.
  const rows = structured ? paged.pageItems : filtered;
  const rowStart = structured ? paged.start : (serverPaged.page - 1) * serverPaged.pageSize;

  // Tạo tài khoản ngay tại danh sách nhân viên (menu Cập nhật của dòng; cùng quy tắc với trang Tài khoản — ERD quy tắc l, p): nhân viên chưa có
  // tài khoản, không ở trạng thái khoá đăng nhập; nhóm nhân sự chỉ admin gốc tạo; không ai tự tạo cho mình (lockedReason đã ẩn menu của hồ sơ
  // mình / nhóm được bảo vệ). Frontend chỉ giới hạn lựa chọn — backend vẫn kiểm.
  const meId = session?.user.id ?? '';
  const canCreateAccount = (e: Employee) =>
    accountsQ.status === 'success' && !accountByEmployee.has(e.id) && canHaveAccount(e, statusesQ.status === 'success' ? statuses : null);
  const openAccountCreator = (e: Employee) => {
    reloadEmployees(); // hồ sơ mới nhất
    accountsQ.reload(); // danh sách tài khoản mới nhất (người khác có thể vừa tạo)
    setCreatingFor(e);
  };

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm nhân viên" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Họ tên, mã NV, SĐT, tài khoản..." />
        </FilterField>
        <FilterField label="Loại nhân viên" size="grow">
          <select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <option value="">Tất cả loại</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Trạng thái" size="grow">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Tất cả trạng thái</option>
            {statuses.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Trạm xe" size="grow">
          <select
            value={station}
            onChange={(e) => {
              setStation(e.target.value);
              if (e.target.value === UNASSIGNED) setRegion('');
            }}
          >
            <option value="">Tất cả trạm</option>
            <option value={UNASSIGNED}>Chưa gán trạm hoặc khu vực</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Khu vực" size="grow">
          <select
            value={region}
            onChange={(e) => {
              setRegion(e.target.value);
              if (e.target.value === UNASSIGNED) setStation('');
            }}
          >
            <option value="">Tất cả khu vực</option>
            <option value={UNASSIGNED}>Chưa gán trạm hoặc khu vực</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {regionLabel(stations, r)}
              </option>
            ))}
          </select>
        </FilterField>
        <ToolbarActions>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => openEditor(null)}>
            Thêm nhân viên mới
          </button>
        </ToolbarActions>
      </Toolbar>
      <QueryNotice queries={related} />

      <SectionBlock
        title="Danh sách đội ngũ nhân sự"
        count={employees.status === 'success' ? (structured ? `Hiển thị ${filtered.length} / ${all.length} nhân viên` : `Hiển thị ${rows.length} / ${total} nhân viên`) : undefined}
      >
        <table className={cx(ak.table, ak.dense)}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã NV</th>
              <th className={ak.colName}>Họ và tên</th>
              <th className={ak.center}>Loại nhân viên</th>
              <th className={ak.colPhone}>SĐT liên hệ</th>
              <th className={cx(ak.center, ak.thWrap)}>Bằng lái</th>
              <th className={cx(ak.center, ak.thWrap)} style={{ minWidth: 76 }}>
                Khu vực được xem
              </th>
              <th className={ak.colName}>Trạm chính</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={employees}
              onRetry={reloadEmployees}
              colSpan={10}
              count={rows.length}
              empty={all.length || total || debouncedSearch.trim() ? 'Không tìm thấy nhân viên phù hợp.' : 'Chưa có nhân viên nào.'}
            >
              {rows.map((e, i) => {
                const warn = licenseWarning(e.licenseExpiry);
                return (
                  <tr key={e.id}>
                    <td className={ak.colStt}>{rowStart + i + 1}</td>
                    <td className={ak.colCode}>
                      <span className={ak.plate}>{e.employeeCode}</span>
                    </td>
                    <td className={ak.colName}>
                      {e.fullName}
                      {/* Tài khoản của nhân viên (users.employee_id) ngay dưới tên; danh sách tài khoản chưa tải xong thì chưa biết → không hiện dòng này. */}
                      {accountsQ.status === 'success' &&
                        (accountByEmployee.get(e.id) ? (
                          <div className={styles.accountLine} title={`Tài khoản: ${accountByEmployee.get(e.id)?.username}`}>
                            @{accountByEmployee.get(e.id)?.username}
                          </div>
                        ) : (
                          <div className={cx(styles.accountLine, styles.noAccount)}>Chưa có tài khoản</div>
                        ))}
                    </td>
                    <td className={ak.center}>
                      <span className={cx(ak.badge, ak.badgeBlue)}>{typeName(e.employeeTypeId)}</span>
                    </td>
                    <td className={ak.colPhone}>{e.phoneNumber || '—'}</td>
                    {/* Hạn bằng lái chỉ hiện khi rê chuột / focus (HoverHint); hết hạn hoặc sắp hết hạn thì hạng bằng tô đỏ. */}
                    <td className={cx(ak.colCode, warn && ak.textRed)}>
                      <HoverHint hint={e.licenseExpiry ? `Hạn ${formatDate(e.licenseExpiry)}${warn ? ` · ${warn}` : ''}` : undefined}>
                        {e.license || '—'}
                      </HoverHint>
                    </td>
                    <td className={ak.center}>
                      {e.regionKeys.length ? (
                        <button type="button" className={ak.linkBtn} onClick={() => setRegionsFor(e)} title="Xem các khu vực được xem">
                          {e.regionKeys.length === 1 ? regionLabel(stations, e.regionKeys[0]) : `${e.regionKeys.length} khu vực`}
                        </button>
                      ) : (
                        <span className={ak.hintInline}>Chưa gán khu vực</span>
                      )}
                    </td>
                    <td className={ak.colName}>{stationName(e.primaryStationId) || '—'}</td>
                    {/* Ngày nghỉ việc chỉ hiện khi rê chuột / focus (HoverHint). */}
                    <td className={ak.colStatus}>
                      <HoverHint hint={e.leftDate ? `Nghỉ việc từ ${formatDate(e.leftDate)}` : undefined}>
                        <span className={cx(ak.badge, STATUS_BADGE[e.statusCode] ?? ak.badgeBlue)}>{statusName(e.statusCode)}</span>
                      </HoverHint>
                    </td>
                    <td className={ak.rowActions}>
                      {lockedReason(e) ? (
                        <span className={ak.hintInline}>{lockedReason(e)}</span>
                      ) : (
                        <RowMenu
                          items={[
                            { label: 'Sửa hồ sơ', onClick: () => openEditor(e) },
                            { label: 'Đổi trạng thái', onClick: () => openStatus(e) },
                            ...(canCreateAccount(e) ? [{ label: 'Tạo tài khoản', onClick: () => openAccountCreator(e) }] : []),
                          ]}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </StateRows>
          </tbody>
        </table>
        {structured ? (
          <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
        ) : (
          <TableFooter page={serverPaged.page} pageSize={serverPaged.pageSize} total={total} onPage={serverPaged.setPage} onPageSize={serverPaged.setPageSize} />
        )}
      </SectionBlock>

      {creatingFor && (
        <AccountModal
          account={null}
          types={types}
          employeesQ={{ status: 'success', data: [creatingFor] }} // đã biết đúng nhân viên cần tạo tài khoản: không cần tải cả danh sách
          presetEmployeeId={creatingFor.id}
          linkedEmployeeIds={new Set(accounts.flatMap((a) => (a.employeeId == null ? [] : [a.employeeId])))}
          canCreateFor={(e) => canHaveAccount(e, statuses) && (root || (e.userId !== meId && !isProtectedEmployee(e, types, protectedKeys)))}
          onClose={() => setCreatingFor(null)}
          onSaved={() => {
            setCreatingFor(null);
            accountsQ.reload();
            reloadEmployees();
          }}
        />
      )}
      {regionsFor && <ScopeRegionsModal employee={regionsFor} stations={stations} onClose={() => setRegionsFor(null)} />}
      {changing && (
        <StatusModal
          employee={changing}
          statuses={statuses}
          onClose={() => setChanging(null)}
          onSaved={() => {
            setChanging(null);
            reloadEmployees();
          }}
        />
      )}
      {editing !== undefined && (
        <EmployeeModal
          employee={editing}
          username={accountsQ.status !== 'success' ? null : (editing && accounts.find((a) => a.employeeId === editing.id)?.username) || ''}
          types={types}
          stations={stations}
          typeBlocked={typeBlockedFor(editing)}
          scope={scope.kind === 'all' ? null : scope.kind === 'limited' ? scope.ids : new Set()}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            reloadEmployees();
          }}
        />
      )}
    </>
  );
}
