import { mockApiError } from '@/shared/api';
import { formatDate } from '@/shared/lib';
import { cleanRate } from '../../model/validation';

/**
 * Dữ liệu giả CHO MODULE ĐẠI LÝ khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Lưu trong bộ nhớ trang (F5 là về ban đầu);
 * JSON bám hợp đồng ở entities/agent/api/agentApi.ts. Mô phỏng các luật chính của Plan/ERD_DaiLy: tên không trùng trong đại lý đang
 * hoạt động (A2), ngừng / kích hoạt lại thay xoá cứng (A1), thống kê chỉ vé đã bán theo ngày phơi chạy (A5), chốt kỳ cần mọi phơi đã
 * đóng băng + kỳ đã qua + không chồng kỳ đã chốt (A6, C13), công nợ = doanh thu − hoa hồng không sửa tay, nộp tiền không vượt số phải
 * nộp, hủy dòng nộp, điều chỉnh chỉ admin gốc (A7). Mock KHÔNG kiểm quyền — backend kiểm (A11). Backend là nơi quyết định.
 */

type Row = Record<string, unknown>;
interface MAgent {
  agent_id: number;
  code: string;
  name: string;
  phone: string;
  note: string;
  commission_rate: number;
  is_active: boolean;
  deactivated_at: string | null;
}
interface MStat {
  agent_id: number;
  trip_id: number;
  trip_date: string;
  departure_time: string;
  route_name: string;
  plate: string;
  seat_count: number;
  revenue_amount: number;
  rate: number;
}
interface MPeriod {
  period_id: number;
  name: string;
  date_from: string;
  date_to: string;
  status: 'open' | 'closed';
  closed_at: string | null;
  closed_by_name: string;
  note: string;
}
interface MSummary {
  summary_id: number;
  period_id: number;
  agent_id: number;
  agent_name: string;
  trip_count: number;
  seat_count: number;
  revenue_amount: number;
  commission_amount: number;
}
interface MSummaryTrip extends Omit<MStat, 'rate' | 'agent_id'> {
  summary_id: number;
  agent_id: number;
  agent_name: string;
  commission_amount: number;
}
interface MPayment {
  payment_id: number;
  amount: number;
  method: string;
  reference: string;
  note: string;
  paid_at: string;
  created_by_name: string;
  voided_at: string | null;
  voided_by_name: string;
  void_reason: string;
}
interface MAdjust {
  adjustment_id: number;
  amount: number;
  reason: string;
  created_at: string;
  created_by_name: string;
}
interface MDebt {
  debt_id: number;
  agent_id: number;
  summary_id: number | null;
  category: string;
  amount_due: number;
  due_date: string;
  status: 'open' | 'settled' | 'cancelled';
  note: string;
  payments: MPayment[];
  adjustments: MAdjust[];
}

const err = mockApiError;
const bad = (m: string) => err(422, 'VALIDATION_ERROR', m);
const ROOT = 'Quản trị viên';
const day = (off: number) => new Date(Date.now() + off * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const today = () => day(0);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const roundComm = (rev: number, rate: number) => Math.round((rev * rate) / 100);

/* ---------- seed ---------- */

const agents: MAgent[] = [
  {
    agent_id: 1,
    code: 'DL001',
    name: 'Đại lý Thanh Hà',
    phone: '0903111222',
    note: 'Đại lý Long Xuyên',
    commission_rate: 10,
    is_active: true,
    deactivated_at: null,
  },
  { agent_id: 2, code: 'DL002', name: 'Đại lý Minh Phát', phone: '0903333444', note: '', commission_rate: 8.5, is_active: true, deactivated_at: null },
  {
    agent_id: 3,
    code: 'DL003',
    name: 'Đại lý Hoàng Gia',
    phone: '',
    note: 'Đã ngừng hợp tác',
    commission_rate: 12,
    is_active: false,
    deactivated_at: new Date(Date.now() - 20 * 86_400_000).toISOString(),
  },
];
let nextAgent = 4;

const ROUTES = ['Bến xe Miền Đông - Bến xe Long Xuyên', 'Bến xe Miền Đông - Bến xe Tân Châu', 'Bến xe Cần Thơ - Bến xe Miền Đông'];
const PLATES = ['51B-666.66', '51B-777.77', '50H-888.88'];
const stats: MStat[] = [];
for (let i = 0; i < 18; i++) {
  const agent_id = (i % 3) + 1;
  const seats = 2 + (i % 5);
  stats.push({
    agent_id,
    trip_id: 100 + i,
    trip_date: day(-40 + i * 2),
    departure_time: ['07:30', '13:00', '19:30'][i % 3],
    route_name: ROUTES[i % 3],
    plate: PLATES[i % 3],
    seat_count: seats,
    revenue_amount: seats * (i % 2 ? 180_000 : 220_000),
    rate: agents[agent_id - 1].commission_rate,
  });
}
// Phơi chưa đóng băng trong quá khứ gần — để thử lỗi TRIPS_NOT_FROZEN khi chốt kỳ.
const UNFROZEN = [{ trip_id: 199, trip_date: day(-2), label: '19:30 Bến xe Miền Đông - Bến xe Long Xuyên' }];

const periods: MPeriod[] = [];
const summaries: MSummary[] = [];
const summaryTrips: MSummaryTrip[] = [];
const debts: MDebt[] = [];
let nextPeriod = 1;
let nextSummary = 1;
let nextDebt = 1;
let nextSub = 1;

const nameOf = (id: number) => agents.find((a) => a.agent_id === id)?.name ?? '';
const nowIso = () => new Date().toISOString();

/* ---------- chiếu ra JSON ---------- */

const statRows = (agentId: string, from: string, to: string) =>
  stats
    .filter((s) => (!agentId || s.agent_id === Number(agentId)) && (!from || s.trip_date >= from) && (!to || s.trip_date <= to))
    .map((s) => ({ ...s, agent_name: nameOf(s.agent_id), commission_amount: roundComm(s.revenue_amount, s.rate) }))
    .sort((a, b) => b.trip_date.localeCompare(a.trip_date));

function debtView(d: MDebt): Row {
  const adjusted = d.adjustments.reduce((t, a) => t + a.amount, 0);
  const paid = d.payments.filter((p) => !p.voided_at).reduce((t, p) => t + p.amount, 0);
  const dueNow = d.amount_due + adjusted;
  const sum = d.summary_id == null ? null : summaries.find((s) => s.summary_id === d.summary_id);
  const period = sum ? periods.find((p) => p.period_id === sum.period_id) : null;
  return {
    debt_id: d.debt_id,
    agent_id: d.agent_id,
    agent_name: nameOf(d.agent_id),
    category: d.category,
    period_name: period?.name ?? '',
    amount_due: d.amount_due,
    adjusted_amount: adjusted,
    due_now: dueNow,
    paid_amount: paid,
    remaining_amount: dueNow - paid,
    due_date: d.due_date,
    status: d.status,
    note: d.note,
  };
}
const livePaid = (d: MDebt) => d.payments.filter((p) => !p.voided_at).reduce((t, p) => t + p.amount, 0);
const dueNowOf = (d: MDebt) => d.amount_due + d.adjustments.reduce((t, a) => t + a.amount, 0);
const resettle = (d: MDebt) => {
  if (d.status !== 'cancelled') d.status = livePaid(d) >= dueNowOf(d) ? 'settled' : 'open';
};
const summaryView = (s: MSummary): Row => ({ ...s, debt_id: debts.find((d) => d.summary_id === s.summary_id && d.status !== 'cancelled')?.debt_id ?? null });
const periodView = (p: MPeriod): Row => {
  const sumIds = new Set(summaries.filter((s) => s.period_id === p.period_id).map((s) => s.summary_id));
  return { ...p, has_payment: debts.some((d) => d.summary_id != null && sumIds.has(d.summary_id) && livePaid(d) > 0) };
};

/* ---------- xử lý ---------- */

const find = <T>(list: T[], pred: (x: T) => boolean, msg: string): T => {
  const x = list.find(pred);
  if (!x) throw err(404, 'NOT_FOUND', msg);
  return x;
};
const taken = (name: string, selfId: number | null) =>
  agents.some((a) => a.is_active && a.agent_id !== selfId && a.name.trim().toLowerCase() === name.toLowerCase());

function agentFields(b: Row) {
  const name = str(b.name);
  if (!name) throw bad('Nhập tên đại lý.');
  const rate = cleanRate(String(b.commission_rate ?? ''));
  if (rate === null) throw bad('Hoa hồng phải là số từ 0 đến 100.');
  return { name, phone: str(b.phone), note: str(b.note), commission_rate: rate };
}

function closePeriod(b: Row) {
  const name = str(b.name);
  const from = str(b.date_from);
  const to = str(b.date_to);
  if (!name || !from || !to || to < from) throw bad('Kỳ không hợp lệ.');
  if (to >= today()) throw bad('Chỉ chốt được kỳ đã qua (ngày kết thúc trước hôm nay).');
  if (periods.some((p) => p.status === 'closed' && p.date_from <= to && from <= p.date_to))
    throw err(409, 'PERIOD_OVERLAP', 'Khoảng ngày chồng với một kỳ đã chốt.');
  const open = UNFROZEN.filter((t) => t.trip_date >= from && t.trip_date <= to);
  if (open.length)
    throw err(409, 'TRIPS_NOT_FROZEN', `Còn phơi chưa đóng băng trong kỳ: ${open.map((t) => `${t.label} (${formatDate(t.trip_date)})`).join('; ')}.`);

  const p: MPeriod = {
    period_id: nextPeriod++,
    name,
    date_from: from,
    date_to: to,
    status: 'closed',
    closed_at: nowIso(),
    closed_by_name: ROOT,
    note: str(b.note),
  };
  const rows = statRows('', from, to);
  for (const id of [...new Set(rows.map((r) => r.agent_id))]) {
    const mine = rows.filter((r) => r.agent_id === id);
    const s: MSummary = {
      summary_id: nextSummary++,
      period_id: p.period_id,
      agent_id: id,
      agent_name: nameOf(id),
      trip_count: mine.length,
      seat_count: mine.reduce((t, r) => t + r.seat_count, 0),
      revenue_amount: mine.reduce((t, r) => t + r.revenue_amount, 0),
      commission_amount: mine.reduce((t, r) => t + r.commission_amount, 0),
    };
    summaries.push(s);
    mine.forEach((r) =>
      summaryTrips.push({
        summary_trip_id: nextSub++,
        summary_id: s.summary_id,
        agent_id: id,
        agent_name: s.agent_name,
        trip_id: r.trip_id,
        trip_date: r.trip_date,
        departure_time: r.departure_time,
        route_name: r.route_name,
        plate: r.plate,
        seat_count: r.seat_count,
        revenue_amount: r.revenue_amount,
        commission_amount: r.commission_amount,
      } as MSummaryTrip),
    );
  }
  periods.push(p);
}

function reopenPeriod(id: number) {
  const p = find(periods, (x) => x.period_id === id, 'Không tìm thấy kỳ.');
  if (p.status !== 'closed') throw bad('Kỳ chưa chốt.');
  if (periodView(p).has_payment) throw err(409, 'PERIOD_HAS_PAYMENT', 'Kỳ đã có tiền đại lý nộp — không mở lại được, hãy điều chỉnh công nợ.');
  const sumIds = new Set(summaries.filter((s) => s.period_id === id).map((s) => s.summary_id));
  debts.forEach((d) => {
    if (d.summary_id != null && sumIds.has(d.summary_id)) {
      d.status = 'cancelled';
      d.summary_id = null;
    }
  });
  for (let i = summaryTrips.length - 1; i >= 0; i--) if (sumIds.has(summaryTrips[i].summary_id)) summaryTrips.splice(i, 1);
  for (let i = summaries.length - 1; i >= 0; i--) if (sumIds.has(summaries[i].summary_id)) summaries.splice(i, 1);
  p.status = 'open';
  p.closed_at = null;
  p.closed_by_name = '';
}

function createDebt(b: Row) {
  if (b.summary_id != null) {
    const s = find(summaries, (x) => x.summary_id === Number(b.summary_id), 'Không tìm thấy dòng tổng hợp.');
    if (debts.some((d) => d.summary_id === s.summary_id && d.status !== 'cancelled')) throw err(409, 'DEBT_EXISTS', 'Dòng tổng hợp này đã có công nợ.');
    const owed = s.revenue_amount - s.commission_amount;
    if (owed <= 0) throw bad('Doanh thu trừ hoa hồng bằng 0 — không tạo công nợ.');
    const p = find(periods, (x) => x.period_id === s.period_id, 'Không tìm thấy kỳ.');
    debts.push({
      debt_id: nextDebt++,
      agent_id: s.agent_id,
      summary_id: s.summary_id,
      category: 'Vé đặt bán hộ',
      amount_due: owed,
      due_date: day(15),
      status: 'open',
      note: p.name,
      payments: [],
      adjustments: [],
    });
    return;
  }
  const amount = Number(b.amount_due);
  if (!Number.isInteger(amount) || amount <= 0) throw bad('Số phải nộp phải là số nguyên lớn hơn 0.');
  if (!str(b.category)) throw bad('Nhập hạng mục.');
  find(agents, (a) => a.agent_id === Number(b.agent_id), 'Không tìm thấy đại lý.');
  debts.push({
    debt_id: nextDebt++,
    agent_id: Number(b.agent_id),
    summary_id: null,
    category: str(b.category),
    amount_due: amount,
    due_date: str(b.due_date),
    status: 'open',
    note: str(b.note),
    payments: [],
    adjustments: [],
  });
}

function debtAction(d: MDebt, action: string, sub: string | undefined, b: Row) {
  if (d.status === 'cancelled') throw err(409, 'DEBT_CANCELLED', 'Khoản nợ đã hủy.');
  if (action === 'payments' && sub) {
    const p = find(d.payments, (x) => x.payment_id === Number(sub), 'Không tìm thấy dòng nộp.');
    if (p.voided_at) throw bad('Dòng nộp đã hủy.');
    if (!str(b.reason)) throw bad('Nhập lý do hủy dòng nộp.');
    p.voided_at = nowIso();
    p.voided_by_name = ROOT;
    p.void_reason = str(b.reason);
  } else if (action === 'payments') {
    const amount = Number(b.amount);
    if (!Number.isInteger(amount) || amount <= 0) throw bad('Số tiền phải là số nguyên lớn hơn 0.');
    if (amount > dueNowOf(d) - livePaid(d)) throw bad('Số tiền vượt quá số còn phải nộp.');
    if (b.method !== 'Tiền mặt' && b.method !== 'Chuyển khoản') throw bad('Chọn hình thức nộp.');
    d.payments.push({
      payment_id: Date.now() + d.payments.length,
      amount,
      method: String(b.method),
      reference: str(b.reference),
      note: str(b.note),
      paid_at: nowIso(),
      created_by_name: ROOT,
      voided_at: null,
      voided_by_name: '',
      void_reason: '',
    });
  } else if (action === 'adjustments') {
    const amount = Number(b.amount);
    if (!Number.isInteger(amount) || amount === 0) throw bad('Số điều chỉnh phải là số nguyên khác 0.');
    if (!str(b.reason)) throw bad('Nhập lý do điều chỉnh.');
    if (dueNowOf(d) + amount < Math.max(0, livePaid(d))) throw bad('Số phải nộp sau điều chỉnh không được nhỏ hơn số đã nộp.');
    d.adjustments.push({ adjustment_id: Date.now() + d.adjustments.length, amount, reason: str(b.reason), created_at: nowIso(), created_by_name: ROOT });
  } else if (action === 'cancel') {
    if (livePaid(d) > 0) throw err(409, 'DEBT_HAS_PAYMENT', 'Khoản nợ đã có tiền nộp — không hủy được.');
    d.status = 'cancelled';
    return;
  } else throw err(404, 'NOT_FOUND', 'Không tìm thấy đường dẫn.');
  resettle(d);
}

export function handleAgentMock(path: string, method: string, body: unknown): unknown {
  const [pathname, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const b = (body ?? {}) as Row;

  if (pathname === '/admin/agents') {
    if (method === 'GET') return agents;
    const f = agentFields(b);
    if (taken(f.name, null)) throw err(409, 'NAME_TAKEN', 'Tên đại lý đã tồn tại.');
    const code = `DL${String(nextAgent).padStart(3, '0')}`;
    agents.push({ agent_id: nextAgent++, code, is_active: true, deactivated_at: null, ...f });
    return null;
  }
  let m = /^\/admin\/agents\/(\d+)(?:\/(deactivate|activate))?$/.exec(pathname);
  if (m) {
    const a = find(agents, (x) => x.agent_id === Number(m![1]), 'Không tìm thấy đại lý.');
    if (m[2] === 'deactivate') {
      a.is_active = false;
      a.deactivated_at = nowIso();
    } else if (m[2] === 'activate') {
      if (taken(a.name, a.agent_id))
        throw err(409, 'NAME_TAKEN', `Tên "${a.name}" đang trùng một đại lý hoạt động khác — hãy đổi tên trước khi kích hoạt lại.`);
      a.is_active = true;
      a.deactivated_at = null;
    } else {
      const f = agentFields(b);
      if (a.is_active && taken(f.name, a.agent_id)) throw err(409, 'NAME_TAKEN', 'Tên đại lý đã tồn tại.');
      Object.assign(a, f);
    }
    return null;
  }

  if (pathname === '/admin/agent-stats') return statRows(q.get('agent_id') ?? '', q.get('from') ?? '', q.get('to') ?? '');

  if (pathname === '/admin/agent-periods') return periods.map(periodView).sort((a, b2) => String(b2.date_to).localeCompare(String(a.date_to)));
  if (pathname === '/admin/agent-periods/close') {
    closePeriod(b);
    return null;
  }
  m = /^\/admin\/agent-periods\/(\d+)\/(reopen|summary|trips)$/.exec(pathname);
  if (m) {
    const id = Number(m[1]);
    if (m[2] === 'reopen') {
      reopenPeriod(id);
      return null;
    }
    if (m[2] === 'summary') return summaries.filter((s) => s.period_id === id).map(summaryView);
    const ids = new Set(summaries.filter((s) => s.period_id === id).map((s) => s.summary_id));
    return summaryTrips.filter((t) => ids.has(t.summary_id));
  }

  if (pathname === '/admin/agent-debts/creatable') {
    return summaries
      .filter((s) => periods.find((p) => p.period_id === s.period_id)?.status === 'closed')
      .filter((s) => s.revenue_amount - s.commission_amount > 0 && !debts.some((d) => d.summary_id === s.summary_id && d.status !== 'cancelled'))
      .map((s) => ({ ...summaryView(s), period_name: periods.find((p) => p.period_id === s.period_id)?.name ?? '' }));
  }
  if (pathname === '/admin/agent-debts') {
    if (method === 'POST') {
      createDebt(b);
      return null;
    }
    const agent = q.get('agent_id');
    const status = q.get('status');
    return debts.filter((d) => (!agent || d.agent_id === Number(agent)) && (!status || d.status === status)).map(debtView);
  }
  m = /^\/admin\/agent-debts\/(\d+)(?:\/(payments|adjustments|cancel)(?:\/(\d+)\/void)?)?$/.exec(pathname);
  if (m) {
    const d = find(debts, (x) => x.debt_id === Number(m![1]), 'Không tìm thấy khoản nợ.');
    if (!m[2]) return { ...debtView(d), payments: d.payments, adjustments: d.adjustments };
    debtAction(d, m[2], m[3], b);
    return null;
  }
  return undefined;
}

/* ---------- dữ liệu mẫu công nợ: chốt sẵn 2 kỳ từ chính thống kê phía trên (cùng đại lý / phơi), rồi tạo công nợ ---------- */

function seedDebts() {
  closePeriod({ name: 'Kỳ 1 (nửa đầu)', date_from: day(-40), date_to: day(-26), note: 'Dữ liệu mẫu' });
  closePeriod({ name: 'Kỳ 2 (nửa sau)', date_from: day(-25), date_to: day(-11), note: 'Dữ liệu mẫu' });
  const sumOf = (period: number, agent: number) => summaries.find((s) => s.period_id === period && s.agent_id === agent);
  const debtOf = (period: number, agent: number) => {
    const s = sumOf(period, agent);
    if (!s) return null;
    createDebt({ summary_id: s.summary_id });
    return debts[debts.length - 1];
  };
  const pay = (d: MDebt, amount: number, method: string, reference = '', note = '') => {
    debtAction(d, 'payments', undefined, { amount, method, reference, note });
    return d.payments[d.payments.length - 1].payment_id;
  };

  // Kỳ 1: Thanh Hà nộp đủ (2 lần), Minh Phát nộp một phần + 1 dòng nhập nhầm đã hủy, Hoàng Gia (đã ngừng) chưa nộp.
  const a = debtOf(1, 1);
  if (a) {
    pay(a, Math.floor(a.amount_due / 2), 'Chuyển khoản', 'FT26110201', 'Đợt 1');
    pay(a, a.amount_due - Math.floor(a.amount_due / 2), 'Tiền mặt', '', 'Đợt 2 — đủ');
  }
  const b = debtOf(1, 2);
  if (b) {
    const wrong = pay(b, 500_000, 'Tiền mặt', '', 'Nhập nhầm số tiền');
    debtAction(b, 'payments', String(wrong), { reason: 'Nhập nhầm số tiền' });
    pay(b, Math.floor(b.amount_due / 3), 'Chuyển khoản', 'FT26110588');
  }
  debtOf(1, 3);

  // Kỳ 2: Thanh Hà nộp một phần và được điều chỉnh giảm; Minh Phát chưa nộp; Hoàng Gia để trống → còn trong "Tạo công nợ từ kỳ".
  const c = debtOf(2, 1);
  if (c) {
    pay(c, Math.floor(c.amount_due / 4), 'Tiền mặt');
    debtAction(c, 'adjustments', undefined, { amount: -100_000, reason: 'Trừ vé hoàn do khách đổi lịch' });
  }
  debtOf(2, 2);

  // Khoản nhập tay quá hạn.
  createDebt({ agent_id: 2, category: 'Vé đặt bán hộ — ngoài kỳ', amount_due: 1_500_000, due_date: day(-3), note: 'Kế toán nhập tay' });
}
seedDebts();
