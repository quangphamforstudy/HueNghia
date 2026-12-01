import { useState } from 'react';
import {
  authLogApi,
  BLOCK_REASON_LABEL,
  EVENT_TYPE_LABEL,
  EVENT_TYPES,
  eventSummary,
  formatDuration,
  REVOKE_REASON_LABEL,
  REVOKE_REASONS,
  authLogQueries,
} from '@/entities/activity-log';
import type { EventFilters, LoginSession, SessionFilters, UserDevice } from '@/entities/activity-log';
import { usePermission, useSession } from '@/entities/session';
import { useQuery } from '@/shared/api';
import type { QueryState } from '@/shared/api';
import { formatDateTime, useDebounced, useNow, useServerPaged } from '@/shared/lib';
import {
  ak,
  ConfirmModal,
  cx,
  FilterField,
  Note,
  ReasonModal,
  RowMenu,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  SubTabs,
  TableFooter,
  Toolbar,
  ToolbarActions,
  DateInput,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import type { ReactNode } from 'react';

type Tab = 'login' | 'events' | 'devices';
const PAGE_SIZES = [25, 50, 100];
/** Lý do của login_blocked (không gồm root_auto_unlock — đó là lý do của account_unlocked). */
const BLOCK_REASONS = ['session_active_other_device', 'device_blocked', 'failed_login_locked', 'manual_locked', 'employee_locked'] as const;
const dash = (v: string | null | undefined) => v || '—';

function Footer({ ps, total }: { ps: ReturnType<typeof useServerPaged>; total: number }) {
  if (!total) return null;
  return <TableFooter page={ps.page} pageSize={ps.pageSize} total={total} pageSizes={PAGE_SIZES} onPage={ps.setPage} onPageSize={ps.setPageSize} />;
}

const countLabel = (q: QueryState<unknown>, text: string) => (q.status === 'success' ? text : undefined);
const Cell = ({ main, sub }: { main: ReactNode; sub?: ReactNode }) => (
  <>
    <div className={ak.cellStrong}>{main}</div>
    {sub ? <div className={ak.cellSub}>{sub}</div> : null}
  </>
);

/* ---------------- Tab Đăng nhập (user_sessions) ---------------- */

function LoginTab() {
  // Phiên đang mở: thời lượng tính tới hiện tại, tự tăng mỗi phút.
  const now = useNow();
  const canRevoke = usePermission('revoke_sessions');
  const me = useSession()?.user.username;
  const [f, setF] = useState<SessionFilters>({ q: '', reason: '', from: '', to: '' });
  const q = useDebounced(f.q);
  const key = JSON.stringify([q, f.reason, f.from, f.to]);
  const ps = useServerPaged(key);
  const res = useQuery(authLogQueries.sessions({ ...f, q }, ps));
  const items = res.status === 'success' ? res.data.items : [];
  const total = res.status === 'success' ? res.data.total : 0;
  const [revoking, setRevoking] = useState<ConfirmRequest | null>(null);

  const revoke = (s: LoginSession) =>
    setRevoking({
      title: 'Thu hồi phiên',
      message: `Thu hồi phiên đang hoạt động của ${s.username} trên ${s.deviceLabel || 'thiết bị này'}? Người dùng bị đăng xuất ngay; họ đăng nhập lại được ngay ở bất kỳ thiết bị nào vì không còn phiên sống. Thu hồi không khóa tài khoản.`,
      confirmLabel: 'Thu hồi',
      run: async () => {
        await authLogApi.revokeSession(s.id);
        showToast('Đã thu hồi phiên.');
        res.reload();
      },
    });
  const reasonOptions = [
    { value: '', label: 'Lý do kết thúc — Tất cả' },
    { value: 'active', label: 'Đang hoạt động' },
    ...REVOKE_REASONS.map((r) => ({ value: r, label: REVOKE_REASON_LABEL[r] })),
  ];

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Tài khoản, họ tên, thiết bị, IP..." />
        </FilterField>
        <FilterField label="Lý do kết thúc" size="select">
          <SearchSelect value={f.reason} onChange={(v) => setF({ ...f, reason: v })} options={reasonOptions} />
        </FilterField>
        <FilterField label="Từ ngày" size="date">
          <DateInput value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </FilterField>
        <FilterField label="Đến ngày" size="date">
          <DateInput value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => setF({ q: '', reason: '', from: '', to: '' })}>
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock title="Nhật ký đăng nhập" count={countLabel(res, `${total} phiên`)}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Tài khoản</th>
              <th className={ak.colName}>Thiết bị / IP</th>
              <th className={ak.colDate}>Giờ đăng nhập</th>
              <th className={ak.colDate}>Giờ kết thúc</th>
              <th className={ak.colName}>Lý do kết thúc</th>
              <th className={ak.colName}>Thời lượng</th>
              {canRevoke && <th className={ak.rowActions}>Thao tác</th>}
            </tr>
          </thead>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={canRevoke ? 8 : 7} count={items.length} empty="Không có phiên đăng nhập phù hợp bộ lọc.">
              {items.map((s, i) => (
                <tr key={s.id}>
                  <td className={ak.colStt}>{(ps.page - 1) * ps.pageSize + i + 1}</td>
                  <td className={ak.colName}>
                    <Cell main={s.username} sub={s.fullName} />
                  </td>
                  <td className={ak.colName}>
                    <Cell main={dash(s.deviceLabel)} sub={[s.platform, s.ip].filter(Boolean).join(' · ')} />
                  </td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(s.createdAt)}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{s.revokedAt ? formatDateTime(s.revokedAt) : '—'}</td>
                  <td className={ak.colName}>
                    {s.revokeReason ? (
                      <Cell main={REVOKE_REASON_LABEL[s.revokeReason]} sub={s.revokedByName ? `Bởi ${s.revokedByName}` : undefined} />
                    ) : (
                      <span className={cx(ak.badge, ak.badgeOn)}>Đang hoạt động</span>
                    )}
                  </td>
                  <td className={ak.colName}>
                    <Cell
                      main={formatDuration(s.createdAt, s.revokedAt ?? now)}
                      sub={s.lastSeenAt ? `Hoạt động cuối ${formatDateTime(s.lastSeenAt)}` : undefined}
                    />
                  </td>
                  {canRevoke && (
                    <td className={ak.rowActions}>
                      {!s.revokedAt && s.username !== me ? (
                        <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnDanger)} onClick={() => revoke(s)}>
                          Thu hồi
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <Footer ps={ps} total={total} />
      </SectionBlock>
      {revoking && <ConfirmModal request={revoking} onClose={() => setRevoking(null)} />}
    </>
  );
}

/* ---------------- Tab Sự kiện (auth_events) + tài khoản bị khóa nhập sai ---------------- */

function LockedAccounts() {
  const canUnlock = usePermission('manage_accounts');
  const q = useQuery(authLogQueries.lockedAccounts());
  const rows = q.status === 'success' ? q.data : [];
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  return (
    <>
      <SectionBlock title="Tài khoản đang bị khóa nhập sai" count={countLabel(q, `${rows.length} tài khoản`)}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Tài khoản</th>
              <th className={ak.colNumber}>Số lần sai</th>
              <th className={ak.colDate}>Khóa lúc</th>
              {canUnlock && <th className={ak.rowActions}>Thao tác</th>}
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={canUnlock ? 5 : 4} count={rows.length} empty="Không có tài khoản nào đang bị khóa nhập sai.">
              {rows.map((a, i) => (
                <tr key={a.userId}>
                  <td className={ak.colStt}>{i + 1}</td>
                  <td className={ak.colName}>
                    <Cell main={a.username} sub={a.isRoot ? `${a.fullName} · admin gốc, tự hết khóa sau ít phút` : a.fullName} />
                  </td>
                  <td className={cx(ak.num, ak.colNumber)}>{a.failedCount}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(a.lockedAt)}</td>
                  {canUnlock && (
                    <td className={ak.rowActions}>
                      <button
                        type="button"
                        className={cx(ak.btn, ak.btnSm, ak.btnPrimary)}
                        onClick={() =>
                          setConfirm({
                            title: 'Mở khóa tài khoản',
                            message: `Mở khóa nhập sai cho ${a.username}? Bộ đếm sai về 0 và người dùng đăng nhập lại được.`,
                            confirmLabel: 'Mở khóa',
                            run: async () => {
                              await authLogApi.unlockAccount(a.userId);
                              showToast('Đã mở khóa tài khoản.');
                              q.reload();
                            },
                          })
                        }
                      >
                        Mở khóa
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
      </SectionBlock>
      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

function EventsTab() {
  const [f, setF] = useState<EventFilters>({ q: '', eventType: '', reason: '', from: '', to: '' });
  const [lockedOnly, setLockedOnly] = useState(false);
  const q = useDebounced(f.q);
  const ps = useServerPaged(JSON.stringify([q, f.eventType, f.reason, f.from, f.to]));
  const res = useQuery(authLogQueries.events({ ...f, q }, ps));
  const items = res.status === 'success' ? res.data.items : [];
  const total = res.status === 'success' ? res.data.total : 0;
  const typeOptions = [{ value: '', label: 'Sự kiện — Tất cả' }, ...EVENT_TYPES.map((t) => ({ value: t, label: EVENT_TYPE_LABEL[t] }))];
  // Lý do của sự kiện "Bị chặn đăng nhập" (auth_events.detail.reason); ERD v4.2 yêu cầu lọc riêng session_active_other_device.
  const reasonOptions = [{ value: '', label: 'Lý do chặn — Tất cả' }, ...BLOCK_REASONS.map((r) => ({ value: r, label: BLOCK_REASON_LABEL[r] }))];

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm" size="search">
          <input
            type="text"
            value={f.q}
            onChange={(e) => setF({ ...f, q: e.target.value })}
            placeholder="Tài khoản đã nhập, IP, thiết bị..."
            disabled={lockedOnly}
          />
        </FilterField>
        <FilterField label="Sự kiện" size="select">
          <SearchSelect value={f.eventType} onChange={(v) => setF({ ...f, eventType: v })} options={typeOptions} disabled={lockedOnly} />
        </FilterField>
        <FilterField label="Lý do chặn" size="select">
          <SearchSelect value={f.reason} onChange={(v) => setF({ ...f, reason: v })} options={reasonOptions} disabled={lockedOnly} />
        </FilterField>
        <FilterField label="Từ ngày" size="date">
          <DateInput value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} disabled={lockedOnly} />
        </FilterField>
        <FilterField label="Đến ngày" size="date">
          <DateInput value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} disabled={lockedOnly} />
        </FilterField>
        <ToolbarActions>
          <label className={ak.checkLabel}>
            <input type="checkbox" checked={lockedOnly} onChange={(e) => setLockedOnly(e.target.checked)} /> Chỉ tài khoản bị khóa nhập sai
          </label>
        </ToolbarActions>
      </Toolbar>
      {lockedOnly ? (
        <LockedAccounts />
      ) : (
        <SectionBlock title="Sự kiện đăng nhập" count={countLabel(res, `${total} sự kiện`)}>
          <table className={ak.table}>
            <thead>
              <tr>
                <th className={ak.colStt}>STT</th>
                <th className={ak.colDate}>Thời gian</th>
                <th className={ak.colName}>Tài khoản đã nhập</th>
                <th className={ak.colName}>Sự kiện</th>
                <th className={ak.colText}>Chi tiết</th>
                <th className={ak.colName}>Thiết bị / IP</th>
              </tr>
            </thead>
            <tbody>
              <StateRows state={res} onRetry={res.reload} colSpan={6} count={items.length} empty="Không có sự kiện phù hợp bộ lọc.">
                {items.map((e, i) => (
                  <tr key={e.id}>
                    <td className={ak.colStt}>{(ps.page - 1) * ps.pageSize + i + 1}</td>
                    <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(e.occurredAt)}</td>
                    <td className={cx(ak.cellStrong, ak.colName)}>{dash(e.username)}</td>
                    <td className={ak.colName}>
                      <span
                        className={cx(ak.badge, e.eventType === 'login_failed' ? ak.badgeRed : e.eventType === 'login_blocked' ? ak.badgeBlue : ak.badgeOn)}
                      >
                        {EVENT_TYPE_LABEL[e.eventType]}
                      </span>
                    </td>
                    <td className={ak.colText}>{eventSummary(e)}</td>
                    <td className={ak.colName}>
                      <Cell main={dash(e.deviceLabel)} sub={e.ip} />
                    </td>
                  </tr>
                ))}
              </StateRows>
            </tbody>
          </table>
          <Footer ps={ps} total={total} />
        </SectionBlock>
      )}
    </>
  );
}

/* ---------------- Tab Thiết bị (user_devices) ---------------- */

function DevicesTab() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const q = useDebounced(search);
  const res = useQuery(authLogQueries.devices(q, status));
  const rows = res.status === 'success' ? res.data : [];
  const [blocking, setBlocking] = useState<UserDevice | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const unblock = (d: UserDevice) =>
    setConfirm({
      title: 'Mở chặn thiết bị',
      message: `Mở chặn ${d.label || 'thiết bị'} của ${d.username}?`,
      confirmLabel: 'Mở chặn',
      run: async () => {
        await authLogApi.unblockDevice(d.id);
        showToast('Đã mở chặn thiết bị.');
        res.reload();
      },
    });

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tài khoản, thiết bị, IP..." />
        </FilterField>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect
            value={status}
            onChange={setStatus}
            options={[
              { value: '', label: 'Trạng thái — Tất cả' },
              { value: 'active', label: 'Đang hoạt động' },
              { value: 'blocked', label: 'Đã bị chặn' },
            ]}
          />
        </FilterField>
      </Toolbar>
      <SectionBlock title="Sổ thiết bị" count={countLabel(res, `${rows.length} thiết bị`)}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Tài khoản</th>
              <th className={ak.colName}>Thiết bị</th>
              <th className={ak.colName}>IP gần nhất</th>
              <th className={ak.colDate}>Thấy lần đầu</th>
              <th className={ak.colDate}>Thấy lần cuối</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={8} count={rows.length} empty="Chưa có thiết bị nào.">
              {rows.map((d, i) => (
                <tr key={d.id}>
                  <td className={ak.colStt}>{i + 1}</td>
                  <td className={ak.colName}>
                    <Cell main={d.username} sub={d.fullName} />
                  </td>
                  <td className={ak.colName}>
                    <Cell
                      main={dash(d.label)}
                      sub={[d.platform, d.sharedWith > 0 ? `dùng chung với ${d.sharedWith} tài khoản khác` : ''].filter(Boolean).join(' · ')}
                    />
                  </td>
                  <td className={cx(ak.mono, ak.colName)}>{dash(d.lastIp)}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(d.firstSeenAt)}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(d.lastSeenAt)}</td>
                  <td className={ak.colStatus}>
                    <span className={cx(ak.badge, d.status === 'blocked' ? ak.badgeRed : ak.badgeOn)}>{d.status === 'blocked' ? 'Đã chặn' : 'Hoạt động'}</span>
                    {d.status === 'blocked' && <div className={ak.cellSub}>{[d.blockedByName, d.blockNote].filter(Boolean).join(': ')}</div>}
                  </td>
                  <td className={ak.rowActions}>
                    <RowMenu
                      items={[
                        d.status === 'blocked'
                          ? { label: 'Mở chặn', onClick: () => unblock(d) }
                          : { label: 'Chặn thiết bị', danger: true, onClick: () => setBlocking(d) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
      </SectionBlock>
      <Note>
        Mỗi trình duyệt là một thiết bị: xóa cookie hoặc dùng cửa sổ ẩn danh sẽ thành thiết bị mới. Chặn thiết bị chỉ áp cho đúng cặp tài khoản và thiết bị đó.
      </Note>
      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {blocking && (
        <ReasonModal
          title="Chặn thiết bị"
          message={`Chặn ${blocking.label || 'thiết bị'} của ${blocking.username}? Phiên đang sống trên thiết bị này bị thu hồi.`}
          confirmLabel="Chặn"
          onClose={() => setBlocking(null)}
          run={async (note) => {
            await authLogApi.blockDevice(blocking.id, note);
            showToast('Đã chặn thiết bị.');
            res.reload();
          }}
        />
      )}
    </>
  );
}

/**
 * Hệ thống > Nhật ký hoạt động — nhật ký ĐĂNG NHẬP (Plan/ERD_NhatKyHoatDong v4.2): Đăng nhập, Sự kiện (xem: view_activity_logs);
 * Thiết bị (manage_devices). Không còn duyệt đăng nhập (tài khoản đang có phiên sống thì thiết bị khác bị từ chối). Không còn nhật ký thao tác chung: thao tác đã ghi ở nhật ký riêng của từng module.
 */
export function ActivityPage() {
  const canView = usePermission('view_activity_logs');
  const canDevices = usePermission('manage_devices');
  const tabs = (
    [
      canView && { key: 'login', label: 'Đăng nhập' },
      canView && { key: 'events', label: 'Sự kiện' },
      canDevices && { key: 'devices', label: 'Thiết bị' },
    ] as Array<{ key: Tab; label: string } | false>
  ).filter((t): t is { key: Tab; label: string } => !!t);
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = tabs.find((t) => t.key === picked)?.key ?? tabs[0]?.key;
  if (!tab) return <Note>Bạn chưa được cấp khóa quyền nào của trang này.</Note>;
  return (
    <>
      <SubTabs tabs={tabs} value={tab} onChange={setPicked} />
      {tab === 'login' && <LoginTab key="login" />}
      {tab === 'events' && <EventsTab key="events" />}
      {tab === 'devices' && <DevicesTab key="devices" />}
    </>
  );
}
