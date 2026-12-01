import { mockApiError } from '@/shared/api';

/**
 * Dữ liệu giả CHO NHẬT KÝ ĐĂNG NHẬP khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Lưu trong bộ nhớ trang (F5 là về ban đầu);
 * JSON bám hợp đồng ở entities/activity-log/api/authLogApi.ts. Mô phỏng: phiên sống chỉ thu hồi bằng admin_revoke (không tự đá chính mình),
 * chặn thiết bị bắt buộc ghi chú, mở khóa nhập sai.
 * Mock KHÔNG kiểm khóa quyền — backend kiểm. Người đăng nhập giả là "admin".
 */

type Row = Record<string, unknown>;
const err = mockApiError;
const ME = 'admin';
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const USERS: Record<string, string> = {
  admin: 'Quản trị viên',
  'ha.hr': 'Trần Diệu Lan',
  'an.tongdai': 'Trần Văn Hải',
  'bich.phongve': 'Nguyễn Thị Thu Ngân',
  'em.phuxe': 'Lê Quang Minh',
};
const DEVICES = ['Chrome trên Windows', 'Edge trên Windows', 'Safari trên iOS', 'Chrome trên Android'];
const REASONS = ['logout', 'expired', 'idle_timeout', 'browser_closed', 'relogin', 'admin_revoke'];

interface MSession {
  session_id: string;
  username: string;
  device_label: string;
  platform: string;
  ip: string;
  created_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
  revoked_by_name: string;
  last_seen_at: string;
}
const sessions: MSession[] = Array.from({ length: 36 }, (_, i) => {
  const username = Object.keys(USERS)[i % 5];
  const active = i < 4;
  const start = 30 + i * 140;
  const reason = active ? null : REASONS[i % REASONS.length];
  return {
    session_id: `s${i + 1}`,
    username,
    device_label: DEVICES[i % 4],
    platform: i % 4 === 2 ? 'ios' : i % 4 === 3 ? 'android' : 'web',
    ip: `10.0.${i % 7}.${20 + i}`,
    created_at: ago(start),
    revoked_at: active ? null : ago(start - 60 - (i % 5) * 20),
    revoke_reason: reason,
    revoked_by_name: reason === 'admin_revoke' ? 'Quản trị viên' : '',
    last_seen_at: ago(active ? 2 : start - 50),
  };
});

interface MEvent {
  event_id: string;
  occurred_at: string;
  username: string;
  event_type: string;
  device_label: string;
  ip: string;
  user_agent: string;
  reason: string;
  failed_count: number | null;
  locked: boolean;
  by_name: string;
}
const events: MEvent[] = [
  ...Array.from(
    { length: 5 },
    (_, i): MEvent => ({
      event_id: `e${i + 1}`,
      occurred_at: ago(20 + i * 4),
      username: 'em.phuxe',
      event_type: 'login_failed',
      device_label: 'Chrome trên Android',
      ip: '10.0.9.9',
      user_agent: 'Mozilla/5.0',
      reason: '',
      failed_count: 5 - i,
      locked: i === 0,
      by_name: '',
    }),
  ),
  {
    event_id: 'e6',
    occurred_at: ago(15),
    username: 'em.phuxe',
    event_type: 'login_blocked',
    device_label: 'Chrome trên Android',
    ip: '10.0.9.9',
    user_agent: 'Mozilla/5.0',
    reason: 'failed_login_locked',
    failed_count: null,
    locked: false,
    by_name: '',
  },
  {
    event_id: 'e7',
    occurred_at: ago(300),
    username: 'bich.phongve',
    event_type: 'login_blocked',
    device_label: 'Edge trên Windows',
    ip: '10.0.3.4',
    user_agent: 'Mozilla/5.0',
    reason: 'session_active_other_device',
    failed_count: null,
    locked: false,
    by_name: '',
  },
  {
    event_id: 'e8',
    occurred_at: ago(900),
    username: 'an.tongdai',
    event_type: 'account_unlocked',
    device_label: '',
    ip: '',
    user_agent: '',
    reason: '',
    failed_count: null,
    locked: false,
    by_name: 'Quản trị viên',
  },
  {
    event_id: 'e9',
    occurred_at: ago(1500),
    username: 'ha.hr',
    event_type: 'device_unblocked',
    device_label: 'Safari trên iOS',
    ip: '',
    user_agent: '',
    reason: '',
    failed_count: null,
    locked: false,
    by_name: 'Quản trị viên',
  },
];

const locked: Row[] = [
  { user_id: 'u-em', username: 'em.phuxe', full_name: USERS['em.phuxe'], is_root: false, failed_login_count: 5, failed_login_locked_at: ago(20) },
];

interface MDevice {
  device_id: string;
  username: string;
  label: string;
  platform: string;
  first_ip: string;
  last_ip: string;
  first_seen_at: string;
  last_seen_at: string | null;
  status: 'active' | 'blocked';
  blocked_by_name: string;
  blocked_at: string | null;
  block_note: string;
  shared_with: number;
}
const devices: MDevice[] = Object.keys(USERS).flatMap((username, u) =>
  [0, 1].map(
    (k): MDevice => ({
      device_id: `d${u}${k}`,
      username,
      label: DEVICES[(u + k) % 4],
      platform: (u + k) % 4 === 2 ? 'ios' : (u + k) % 4 === 3 ? 'android' : 'web',
      first_ip: `10.0.${u}.${k + 1}`,
      last_ip: `10.0.${u}.${k + 1}`,
      first_seen_at: ago(20_000 - u * 900),
      last_seen_at: ago(60 + u * 30),
      status: 'active',
      blocked_by_name: '',
      blocked_at: null,
      block_note: '',
      shared_with: u === 1 && k === 0 ? 1 : 0,
    }),
  ),
);
devices[3].status = 'blocked';
devices[3].blocked_by_name = 'Quản trị viên';
devices[3].blocked_at = ago(500);
devices[3].block_note = 'Máy lạ đăng nhập ngoài giờ';

const nameOf = (u: string) => USERS[u] ?? '';
const inRange = (iso: string, from: string | null, to: string | null) => {
  const d = new Date(iso).toLocaleDateString('sv-SE');
  return (!from || d >= from) && (!to || d <= to);
};
const slice = <T>(list: T[], q: URLSearchParams) => {
  const limit = Number(q.get('limit')) || 50;
  const offset = Number(q.get('offset')) || 0;
  return { items: list.slice(offset, offset + limit), total: list.length };
};
const find = <T>(list: T[], pred: (x: T) => boolean, msg: string): T => {
  const x = list.find(pred);
  if (!x) throw err(404, 'NOT_FOUND', msg);
  return x;
};

export function handleAuthLogMock(path: string, _method: string, body: unknown): unknown {
  if (!path.startsWith('/admin/auth-log/')) return undefined;
  const [pathname, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const b = (body ?? {}) as Row;
  let m: RegExpExecArray | null;

  if (pathname === '/admin/auth-log/sessions') {
    const kw = (q.get('q') ?? '').toLowerCase();
    const reason = q.get('reason');
    const rows = sessions
      .filter(
        (s) =>
          (!reason || (reason === 'active' ? !s.revoked_at : s.revoke_reason === reason)) &&
          inRange(s.created_at, q.get('from'), q.get('to')) &&
          (!kw || `${s.username} ${nameOf(s.username)} ${s.device_label} ${s.ip}`.toLowerCase().includes(kw)),
      )
      .map((s) => ({ ...s, full_name: nameOf(s.username) }));
    return slice(rows, q);
  }
  if ((m = /^\/admin\/auth-log\/sessions\/([^/]+)\/revoke$/.exec(pathname))) {
    const s = find(sessions, (x) => x.session_id === m![1], 'Không tìm thấy phiên.');
    if (s.revoked_at) throw err(409, 'NOT_ACTIVE', 'Phiên đã kết thúc.');
    if (s.username === ME) throw err(403, 'FORBIDDEN', 'Không thu hồi được phiên của chính mình — hãy dùng Đăng xuất.');
    Object.assign(s, { revoked_at: new Date().toISOString(), revoke_reason: 'admin_revoke', revoked_by_name: 'Quản trị viên' });
    return null;
  }

  if (pathname === '/admin/auth-log/events') {
    const kw = (q.get('q') ?? '').toLowerCase();
    const type = q.get('event_type');
    const why = q.get('reason');
    return slice(
      events.filter(
        (e) =>
          (!type || e.event_type === type) &&
          (!why || e.reason === why) &&
          inRange(e.occurred_at, q.get('from'), q.get('to')) &&
          (!kw || `${e.username} ${e.ip} ${e.device_label}`.toLowerCase().includes(kw)),
      ),
      q,
    );
  }
  if (pathname === '/admin/auth-log/locked-accounts') return locked;
  if ((m = /^\/admin\/auth-log\/locked-accounts\/([^/]+)\/unlock$/.exec(pathname))) {
    const i = locked.findIndex((x) => x.user_id === m![1]);
    if (i < 0) throw err(404, 'NOT_FOUND', 'Tài khoản không còn bị khóa.');
    events.unshift({
      event_id: `e${Date.now()}`,
      occurred_at: new Date().toISOString(),
      username: String(locked[i].username),
      event_type: 'account_unlocked',
      device_label: '',
      ip: '',
      user_agent: '',
      reason: '',
      failed_count: null,
      locked: false,
      by_name: 'Quản trị viên',
    });
    locked.splice(i, 1);
    return null;
  }

  if (pathname === '/admin/auth-log/devices') {
    const kw = (q.get('q') ?? '').toLowerCase();
    const status = q.get('status');
    return devices
      .filter((d) => (!status || d.status === status) && (!kw || `${d.username} ${nameOf(d.username)} ${d.label} ${d.last_ip}`.toLowerCase().includes(kw)))
      .map((d) => ({ ...d, full_name: nameOf(d.username) }));
  }
  if ((m = /^\/admin\/auth-log\/devices\/([^/]+)\/(block|unblock)$/.exec(pathname))) {
    const d = find(devices, (x) => x.device_id === m![1], 'Không tìm thấy thiết bị.');
    if (m[2] === 'block') {
      if (!str(b.note)) throw err(422, 'VALIDATION_ERROR', 'Nhập ghi chú khi chặn thiết bị.');
      Object.assign(d, { status: 'blocked', blocked_by_name: 'Quản trị viên', blocked_at: new Date().toISOString(), block_note: str(b.note) });
    } else {
      Object.assign(d, { status: 'active', blocked_by_name: '', blocked_at: null, block_note: '' });
      events.unshift({
        event_id: `e${Date.now()}`,
        occurred_at: new Date().toISOString(),
        username: d.username,
        event_type: 'device_unblocked',
        device_label: d.label,
        ip: '',
        user_agent: '',
        reason: '',
        failed_count: null,
        locked: false,
        by_name: 'Quản trị viên',
      });
    }
    return null;
  }
  return undefined;
}
