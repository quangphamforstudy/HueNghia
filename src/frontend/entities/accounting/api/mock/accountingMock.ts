import { mockApiError } from '@/shared/api';

/**
 * Dữ liệu giả CHO MODULE KẾ TOÁN khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Lưu trong bộ nhớ trang (F5 là về ban đầu);
 * JSON bám hợp đồng ở entities/accounting/api/accountingApi.ts. Mô phỏng các luật chính của Plan/ERD_KeToan: doanh thu chỉ phơi đã đóng
 * băng (K1, K2), duyệt doanh thu từng phơi (K3), yêu cầu chi PENDING → APPROVED / REJECTED / CANCELLED chỉ đi tới, revision (K6), duyệt sinh
 * đúng 1 phiếu chi và người duyệt KHÁC người nhập (K5, K7), phiếu chi không sửa chỉ VOID (K8), công nợ nhà cung cấp tính đã trả / còn nợ
 * từ các dòng chưa hủy (K12). Mock KHÔNG kiểm quyền và phạm vi trạm — backend kiểm (K9, K15). Người đăng nhập giả là "Quản trị viên".
 */

type Row = Record<string, unknown>;
const err = mockApiError;
const bad = (m: string) => err(422, 'VALIDATION_ERROR', m);
const ME = 'Quản trị viên';
const day = (off: number) => new Date(Date.now() + off * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const nowIso = () => new Date().toISOString();
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown) => Number(v);

const STATIONS = [
  { id: 1, name: 'Bến xe Miền Đông' },
  { id: 2, name: 'Bến xe Long Xuyên' },
  { id: 3, name: 'Bến xe Tân Châu' },
];
const VEHICLES = [
  { id: 201, plate: '51B-666.66', type: 'Limousine 11 chỗ' },
  { id: 202, plate: '51B-777.77', type: 'Giường nằm 40 chỗ' },
  { id: 203, plate: '50H-888.88', type: 'Xe 16 chỗ' },
];
const DRIVERS = [
  { id: 101, name: 'Trần Văn Hải' },
  { id: 102, name: 'Lê Quang Vinh' },
];
const station = (id: number) => STATIONS.find((s) => s.id === id)?.name ?? '';
const plateOf = (id: unknown) => VEHICLES.find((v) => v.id === Number(id))?.plate ?? '';

/* ---------- doanh thu ---------- */
const DIRS = ['Miền Đông → Long Xuyên', 'Long Xuyên → Miền Đông', 'Miền Đông → Tân Châu'];
interface MTrip {
  trip_id: number;
  trip_code: string;
  trip_date: string;
  departure_time: string;
  route_name: string;
  direction_name: string;
  plate: string;
  crew: string;
  ticket_count: number;
  total_amount: number;
  cash_amount: number;
  transfer_amount: number;
  unpaid_amount: number;
  agent_ticket_count: number;
  agent_amount: number;
  approved_at: string | null;
  approved_by_name: string;
}
const trips: MTrip[] = Array.from({ length: 12 }, (_, i) => {
  const cash = 1_200_000 + (i % 4) * 300_000;
  const tr = 600_000 + (i % 3) * 200_000;
  const unpaid = i % 5 === 0 ? 400_000 : 0;
  return {
    trip_id: 300 + i,
    trip_code: `PHOI-${300 + i}`,
    trip_date: day(-12 + i),
    departure_time: ['07:30', '13:00', '19:30'][i % 3],
    route_name: ['Bến xe Miền Đông - Bến xe Long Xuyên', 'Bến xe Long Xuyên - Bến xe Miền Đông', 'Bến xe Miền Đông - Bến xe Tân Châu'][i % 3],
    direction_name: DIRS[i % 3],
    plate: VEHICLES[i % 3].plate,
    crew: `${DRIVERS[i % 2].name} / Nguyễn Văn Phụ`,
    ticket_count: 8 + (i % 6),
    total_amount: cash + tr + unpaid,
    cash_amount: cash,
    transfer_amount: tr,
    unpaid_amount: unpaid,
    agent_ticket_count: i % 4 === 0 ? 2 : 0,
    agent_amount: i % 4 === 0 ? 440_000 : 0,
    approved_at: i < 3 ? nowIso() : null,
    approved_by_name: i < 3 ? 'Kế toán trưởng' : '',
  };
});
const UNFROZEN = [{ trip_id: 399, trip_code: 'PHOI-399', trip_date: day(-1) }];

/* ---------- danh mục chi ---------- */
interface MGroup {
  group_id: number;
  name: string;
  is_active: boolean;
  categories: Array<{ category_id: number; name: string; is_active: boolean }>;
}
let nextId = 1000;
const groups: MGroup[] = [
  {
    group_id: 1,
    name: 'Chi phí trực tiếp vận hành',
    is_active: true,
    categories: [
      { category_id: 11, name: 'Nhiên liệu (Dầu DIESEL)', is_active: true },
      { category_id: 12, name: 'Bến bãi và BOT', is_active: true },
      { category_id: 13, name: 'Rửa xe', is_active: true },
    ],
  },
  {
    group_id: 2,
    name: 'Chi phí cố định',
    is_active: true,
    categories: [
      { category_id: 21, name: 'Bảo hiểm xe', is_active: true },
      { category_id: 22, name: 'Thuê văn phòng bến bãi', is_active: true },
    ],
  },
  {
    group_id: 3,
    name: 'Chi phí khác',
    is_active: true,
    categories: [
      { category_id: 31, name: 'Phạt vi phạm giao thông', is_active: true },
      { category_id: 32, name: 'Lương nhân viên văn phòng (cũ)', is_active: false },
    ],
  },
];
const catInfo = (id: number) => {
  for (const g of groups) {
    const c = g.categories.find((x) => x.category_id === id);
    if (c) return { group: g.name, name: c.name };
  }
  return { group: '', name: '' };
};

/* ---------- yêu cầu / phiếu chi ---------- */
interface MReq extends Row {
  request_id: number;
  request_code: string;
  requested_at: string;
  requester_name: string;
  station_id: number;
  category_id: number;
  vehicle_id: number | null;
  payee: string;
  amount: number;
  reason: string;
  status: string;
  revision: number;
  decided_by_name: string;
  decided_at: string | null;
  reject_reason: string;
  cancelled_by_name: string;
  cancel_reason: string;
  voucher_code: string;
}
interface MVoucher extends Row {
  voucher_id: number;
  voucher_code: string;
  source: string;
  request_code: string;
  station_id: number;
  category_id: number;
  vehicle_id: number | null;
  payee: string;
  amount: number;
  voucher_date: string;
  payment_method: string;
  note: string;
  created_by_name: string;
  status: string;
  void_by_name: string;
  void_reason: string;
  debt_payment_id?: number;
}
const mkReq = (id: number, requester: string, status: string, over: Partial<MReq> = {}): MReq => ({
  request_id: id,
  request_code: `YCC-${String(id).padStart(4, '0')}`,
  requested_at: nowIso(),
  requester_name: requester,
  station_id: 1,
  category_id: 11,
  vehicle_id: 201,
  payee: 'Cây xăng Petrolimex',
  amount: 2_500_000,
  reason: 'Đổ dầu xe tuyến',
  status,
  revision: 1,
  decided_by_name: '',
  decided_at: null,
  reject_reason: '',
  cancelled_by_name: '',
  cancel_reason: '',
  voucher_code: '',
  ...over,
});
const requests: MReq[] = [
  mkReq(1, 'Nguyễn Thị Thu Ngân', 'PENDING'),
  mkReq(2, 'Nguyễn Thị Thu Ngân', 'PENDING', { category_id: 13, vehicle_id: 202, payee: 'Tiệm rửa xe Sáu Hùng', amount: 350_000, reason: 'Rửa xe cuối tuần' }),
  mkReq(3, ME, 'PENDING', { category_id: 12, station_id: 2, payee: 'Trạm BOT', amount: 1_200_000, reason: 'Phí BOT tháng này' }),
  mkReq(4, 'Nguyễn Thị Thu Ngân', 'REJECTED', {
    category_id: 31,
    payee: 'CSGT',
    amount: 800_000,
    reason: 'Nộp phạt',
    decided_by_name: 'Kế toán trưởng',
    reject_reason: 'Thiếu biên bản',
  }),
];
const vouchers: MVoucher[] = [
  {
    voucher_id: 1,
    voucher_code: 'CHI-0001',
    source: 'DIRECT',
    request_code: '',
    station_id: 1,
    category_id: 22,
    vehicle_id: null,
    payee: 'Chủ nhà bến',
    amount: 12_000_000,
    voucher_date: day(-5),
    payment_method: 'Chuyển khoản',
    note: 'Thuê văn phòng',
    created_by_name: ME,
    status: 'PAID',
    void_by_name: '',
    void_reason: '',
  },
  {
    voucher_id: 2,
    voucher_code: 'CHI-0002',
    source: 'DIRECT',
    request_code: '',
    station_id: 2,
    category_id: 11,
    vehicle_id: 202,
    payee: 'Cây xăng An Giang',
    amount: 4_200_000,
    voucher_date: day(-3),
    payment_method: 'Tiền mặt',
    note: '',
    created_by_name: ME,
    status: 'PAID',
    void_by_name: '',
    void_reason: '',
  },
];
let nextReq = 5;
let nextVoucher = 3;

/* ---------- sổ nghiệp vụ ---------- */
const fuel: Row[] = [
  {
    fuel_log_id: 1,
    log_date: day(-4),
    plate: '51B-666.66',
    driver_name: 'Trần Văn Hải',
    trip_code: 'PHOI-301',
    distance_km: 330,
    fuel_liters: 82,
    standard_l_per_100km: 22,
    actual_l_per_100km: 24.85,
    fuel_cost: 1_886_000,
    fuel_station: 'Petrolimex Long An',
    note: '',
  },
  {
    fuel_log_id: 2,
    log_date: day(-2),
    plate: '51B-777.77',
    driver_name: 'Lê Quang Vinh',
    trip_code: 'PHOI-304',
    distance_km: 400,
    fuel_liters: 84,
    standard_l_per_100km: 22,
    actual_l_per_100km: 21,
    fuel_cost: 1_932_000,
    fuel_station: '',
    note: '',
  },
];
const assets: Row[] = [
  {
    fixed_asset_id: 1,
    asset_code: 'XE-51B66666',
    name: 'Xe Limousine 51B-666.66',
    category: 'Phương tiện vận tải',
    original_value: 1_800_000_000,
    useful_months: 120,
    in_service_date: day(-400),
    status: 'Đang hoạt động',
    monthly_dep: 15_000_000,
    months_used: 13,
    accumulated_dep: 195_000_000,
    remaining_value: 1_605_000_000,
  },
];
interface MPay {
  payment_id: number;
  paid_at: string;
  amount: number;
  method: string;
  voucher_code: string;
  note: string;
  voided_at: string | null;
  void_reason: string;
}
interface MDebt {
  debt_id: number;
  debt_code: string;
  direction: string;
  partner_name: string;
  category: string;
  total_amount: number;
  due_date: string;
  status: string;
  note: string;
  payments: MPay[];
}
const debts: MDebt[] = [
  {
    debt_id: 1,
    debt_code: 'CN-001',
    direction: 'PAYABLE',
    partner_name: 'Cây xăng Petrolimex',
    category: 'Tiền dầu nợ gối đầu',
    total_amount: 20_000_000,
    due_date: day(10),
    status: 'OPEN',
    note: '',
    payments: [{ payment_id: 1, paid_at: day(-3), amount: 5_000_000, method: 'Chuyển khoản', voucher_code: '', note: '', voided_at: null, void_reason: '' }],
  },
  {
    debt_id: 2,
    debt_code: 'CN-002',
    direction: 'RECEIVABLE',
    partner_name: 'Công ty Du lịch Á Châu',
    category: 'Thuê xe hợp đồng',
    total_amount: 9_000_000,
    due_date: day(-2),
    status: 'OPEN',
    note: '',
    payments: [],
  },
];
let nextDebt = 3;
const compliance = new Map<number, Row>(
  VEHICLES.map((v, i) => [
    v.id,
    {
      vehicle_id: v.id,
      plate: v.plate,
      vehicle_type_name: v.type,
      inspection_due_date: day([-3, 20, 200][i]),
      compulsory_insurance_due_date: day([100, 15, 300][i]),
      hull_insurance_due_date: day(150),
      badge_due_date: day(250),
      note: '',
    },
  ]),
);

const paidOf = (d: MDebt) => d.payments.filter((p) => !p.voided_at).reduce((t, p) => t + p.amount, 0);
const debtView = (d: MDebt): Row => ({ ...d, payments: undefined, paid_amount: paidOf(d), remaining_amount: d.total_amount - paidOf(d) });
const find = <T>(list: T[], pred: (x: T) => boolean, msg: string): T => {
  const x = list.find(pred);
  if (!x) throw err(404, 'NOT_FOUND', msg);
  return x;
};
const complianceStatus = (r: Row) => {
  const dues = ['inspection_due_date', 'compulsory_insurance_due_date', 'hull_insurance_due_date', 'badge_due_date']
    .map((k) => String(r[k] ?? ''))
    .filter(Boolean);
  const min = dues.sort()[0];
  if (!min) return 'Safe';
  const d = (Date.parse(min) - Date.parse(day(0))) / 86_400_000;
  return d < 0 ? 'Expired' : d <= 30 ? 'Warning' : 'Safe';
};
const inRange = (d: string, from: string | null, to: string | null) => (!from || d >= from) && (!to || d <= to);

function reqView(r: MReq): Row {
  const c = catInfo(r.category_id);
  return { ...r, station_name: station(r.station_id), group_name: c.group, category_name: c.name, plate: plateOf(r.vehicle_id) };
}
function voucherView(v: MVoucher): Row {
  const c = catInfo(v.category_id);
  return { ...v, station_name: station(v.station_id), group_name: c.group, category_name: c.name, plate: plateOf(v.vehicle_id) };
}
function checkRequest(b: Row) {
  if (!num(b.station_id)) throw bad('Chọn trạm xe.');
  if (!num(b.category_id)) throw bad('Chọn hạng mục chi.');
  const cat = groups.flatMap((g) => g.categories).find((c) => c.category_id === num(b.category_id));
  if (!cat || !cat.is_active) throw bad('Hạng mục không còn sử dụng.');
  if (!str(b.payee) || !str(b.reason)) throw bad('Nhập người nhận và lý do.');
  if (!Number.isInteger(num(b.amount)) || num(b.amount) <= 0) throw bad('Số tiền phải lớn hơn 0.');
}

function profitLoss(period: string, date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  let from = date;
  let to = date;
  if (period === 'week') {
    const f = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000);
    from = iso(f);
    to = iso(new Date(f.getTime() + 6 * 86_400_000));
  } else if (period === 'month') [from, to] = [iso(new Date(Date.UTC(y, m, 1))), iso(new Date(Date.UTC(y, m + 1, 0)))];
  else if (period === 'quarter') [from, to] = [iso(new Date(Date.UTC(y, Math.floor(m / 3) * 3, 1))), iso(new Date(Date.UTC(y, Math.floor(m / 3) * 3 + 3, 0)))];
  else if (period === 'year') [from, to] = [`${y}-01-01`, `${y}-12-31`];
  const ticketRevenue = trips.filter((t) => inRange(t.trip_date, from, to)).reduce((s, t) => s + t.cash_amount + t.transfer_amount, 0);
  const lines = vouchers
    .filter((v) => v.status === 'PAID' && inRange(v.voucher_date, from, to))
    .map((v) => ({ group_name: catInfo(v.category_id).group, category_name: catInfo(v.category_id).name, amount: v.amount }));
  const advanceSpent = 600_000;
  const totalIncome = ticketRevenue;
  const totalExpense = lines.reduce((s, l) => s + l.amount, 0) + advanceSpent;
  return {
    from,
    to,
    ticket_revenue: ticketRevenue,
    agent_paid: 3_500_000,
    expense_lines: lines,
    advance_spent: advanceSpent,
    depreciation_month: 15_000_000,
    total_income: totalIncome + 3_500_000,
    total_expense: totalExpense,
    profit: totalIncome + 3_500_000 - totalExpense,
    unfrozen_count: UNFROZEN.length,
    advance_missing_count: 1,
  };
}

export function handleAccountingMock(path: string, method: string, body: unknown): unknown {
  if (!path.startsWith('/accounting/')) return undefined;
  const [pathname, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const b = (body ?? {}) as Row;
  let m: RegExpExecArray | null;

  if (pathname === '/accounting/options')
    return { stations: STATIONS, vehicles: VEHICLES.map((v) => ({ id: v.id, plate: v.plate })), drivers: DRIVERS, default_station_id: 1 };

  if (pathname === '/accounting/revenue') {
    const from = q.get('from');
    const to = q.get('to');
    return { trips: trips.filter((t) => inRange(t.trip_date, from, to)), unfrozen: UNFROZEN.filter((t) => inRange(t.trip_date, from, to)) };
  }
  if (pathname === '/accounting/revenue/approve') {
    return ((b.trip_ids as number[]) ?? []).map((id) => {
      const t = trips.find((x) => x.trip_id === id);
      if (!t) return { trip_id: id, ok: false, message: 'Phơi chưa đóng băng hoặc không tồn tại.' };
      if (t.approved_at) return { trip_id: id, ok: false, message: 'Đã duyệt trước đó — bỏ qua.' };
      t.approved_at = nowIso();
      t.approved_by_name = ME;
      return { trip_id: id, ok: true, message: '' };
    });
  }

  if (pathname === '/accounting/expense-groups') {
    if (method === 'GET') return groups;
    if (!str(b.name)) throw bad('Nhập tên nhóm.');
    if (groups.some((g) => g.name.toLowerCase() === str(b.name).toLowerCase())) throw err(409, 'NAME_TAKEN', 'Tên nhóm đã tồn tại.');
    groups.push({ group_id: nextId++, name: str(b.name), is_active: true, categories: [] });
    return null;
  }
  if ((m = /^\/accounting\/expense-groups\/(\d+)$/.exec(pathname))) {
    const g = find(groups, (x) => x.group_id === Number(m![1]), 'Không tìm thấy nhóm.');
    if (!str(b.name)) throw bad('Nhập tên nhóm.');
    if (groups.some((x) => x !== g && x.name.toLowerCase() === str(b.name).toLowerCase())) throw err(409, 'NAME_TAKEN', 'Tên nhóm đã tồn tại.');
    g.name = str(b.name);
    g.is_active = b.is_active !== false;
    return null;
  }
  if (pathname === '/accounting/expense-categories') {
    const g = find(groups, (x) => x.group_id === num(b.group_id), 'Không tìm thấy nhóm.');
    if (!str(b.name)) throw bad('Nhập tên hạng mục.');
    if (g.categories.some((c) => c.name.toLowerCase() === str(b.name).toLowerCase())) throw err(409, 'NAME_TAKEN', 'Hạng mục đã tồn tại trong nhóm.');
    g.categories.push({ category_id: nextId++, name: str(b.name), is_active: true });
    return null;
  }
  if ((m = /^\/accounting\/expense-categories\/(\d+)$/.exec(pathname))) {
    const c = groups.flatMap((g) => g.categories).find((x) => x.category_id === Number(m![1]));
    if (!c) throw err(404, 'NOT_FOUND', 'Không tìm thấy hạng mục.');
    if (!str(b.name)) throw bad('Nhập tên hạng mục.');
    c.name = str(b.name);
    c.is_active = b.is_active !== false;
    return null;
  }

  if (pathname === '/accounting/expense-requests') {
    if (method === 'GET') {
      const scope = q.get('scope');
      const [status, from, to, st, cat] = ['status', 'from', 'to', 'station_id', 'category_id'].map((k) => q.get(k));
      return requests
        .filter(
          (r) =>
            (scope === 'all' || r.requester_name === ME) &&
            (!status || r.status === status) &&
            inRange(String(r.requested_at).slice(0, 10), from, to) &&
            (!st || r.station_id === Number(st)) &&
            (!cat || r.category_id === Number(cat)),
        )
        .map(reqView)
        .reverse();
    }
    checkRequest(b);
    requests.push(
      mkReq(nextReq++, ME, 'PENDING', {
        station_id: num(b.station_id),
        category_id: num(b.category_id),
        vehicle_id: b.vehicle_id == null ? null : num(b.vehicle_id),
        payee: str(b.payee),
        amount: num(b.amount),
        reason: str(b.reason),
      }),
    );
    return null;
  }
  if ((m = /^\/accounting\/expense-requests\/(\d+)(?:\/(cancel|approve|reject))?$/.exec(pathname))) {
    const r = find(requests, (x) => x.request_id === Number(m![1]), 'Không tìm thấy yêu cầu.');
    const act = m[2];
    if (r.status !== 'PENDING') throw err(409, 'NOT_PENDING', 'Yêu cầu không còn ở trạng thái chờ duyệt.');
    if (act === 'cancel') {
      if (!str(b.reason)) throw bad('Nhập lý do hủy.');
      Object.assign(r, { status: 'CANCELLED', cancelled_by_name: ME, cancel_reason: str(b.reason) });
      return null;
    }
    if (act === 'approve' || act === 'reject') {
      if (num(b.revision) !== r.revision) throw err(409, 'STALE', 'Yêu cầu vừa được sửa — hãy tải lại rồi duyệt.');
      if (r.requester_name === ME) throw err(403, 'SELF_APPROVE', 'Người duyệt phải khác người nhập yêu cầu.');
      if (act === 'reject') {
        if (!str(b.reason)) throw bad('Nhập lý do từ chối.');
        Object.assign(r, { status: 'REJECTED', decided_by_name: ME, decided_at: nowIso(), reject_reason: str(b.reason) });
        return null;
      }
      const code = `CHI-${String(nextVoucher).padStart(4, '0')}`;
      vouchers.push({
        voucher_id: nextVoucher++,
        voucher_code: code,
        source: 'REQUEST',
        request_code: r.request_code,
        station_id: r.station_id,
        category_id: r.category_id,
        vehicle_id: r.vehicle_id,
        payee: r.payee,
        amount: r.amount,
        voucher_date: day(0),
        payment_method: str(b.payment_method) || 'Tiền mặt',
        note: '',
        created_by_name: ME,
        status: 'PAID',
        void_by_name: '',
        void_reason: '',
      });
      Object.assign(r, { status: 'APPROVED', decided_by_name: ME, decided_at: nowIso(), voucher_code: code });
      return null;
    }
    // sửa (PATCH)
    if (r.requester_name !== ME) throw err(403, 'FORBIDDEN', 'Chỉ sửa được yêu cầu của chính mình.');
    if (num(b.revision) !== r.revision) throw err(409, 'STALE', 'Yêu cầu đã thay đổi — hãy tải lại.');
    checkRequest(b);
    Object.assign(r, {
      station_id: num(b.station_id),
      category_id: num(b.category_id),
      vehicle_id: b.vehicle_id == null ? null : num(b.vehicle_id),
      payee: str(b.payee),
      amount: num(b.amount),
      reason: str(b.reason),
      revision: r.revision + 1,
    });
    return null;
  }

  if (pathname === '/accounting/expense-vouchers') {
    if (method === 'GET') {
      const [status, from, to, st, cat] = ['status', 'from', 'to', 'station_id', 'category_id'].map((k) => q.get(k));
      return vouchers
        .filter(
          (v) =>
            (!status || v.status === status) &&
            inRange(v.voucher_date, from, to) &&
            (!st || v.station_id === Number(st)) &&
            (!cat || v.category_id === Number(cat)),
        )
        .map(voucherView)
        .reverse();
    }
    checkRequest({ ...b, reason: 'x' });
    if (!str(b.voucher_date)) throw bad('Chọn ngày chi.');
    vouchers.push({
      voucher_id: nextVoucher,
      voucher_code: `CHI-${String(nextVoucher++).padStart(4, '0')}`,
      source: 'DIRECT',
      request_code: '',
      station_id: num(b.station_id),
      category_id: num(b.category_id),
      vehicle_id: b.vehicle_id == null ? null : num(b.vehicle_id),
      payee: str(b.payee),
      amount: num(b.amount),
      voucher_date: str(b.voucher_date),
      payment_method: str(b.payment_method) || 'Tiền mặt',
      note: str(b.note),
      created_by_name: ME,
      status: 'PAID',
      void_by_name: '',
      void_reason: '',
    });
    return null;
  }
  if ((m = /^\/accounting\/expense-vouchers\/(\d+)\/void$/.exec(pathname))) {
    const v = find(vouchers, (x) => x.voucher_id === Number(m![1]), 'Không tìm thấy phiếu.');
    if (v.status === 'VOID') throw err(409, 'ALREADY_VOID', 'Phiếu đã hủy.');
    if (!str(b.reason)) throw bad('Nhập lý do hủy phiếu.');
    Object.assign(v, { status: 'VOID', void_by_name: ME, void_reason: str(b.reason) });
    return null;
  }

  if (pathname === '/accounting/reports/profit-loss') return profitLoss(q.get('period') ?? 'month', q.get('date') || day(0));

  if (pathname === '/accounting/fuel-logs') {
    if (method === 'GET') return [...fuel].reverse();
    const km = num(b.distance_km);
    const liters = num(b.fuel_liters);
    if (!str(b.log_date) || !num(b.vehicle_id) || !(km > 0) || !(liters > 0)) throw bad('Nhập ngày, xe, quãng đường và số lít (lớn hơn 0).');
    fuel.push({
      fuel_log_id: nextId++,
      log_date: str(b.log_date),
      plate: plateOf(b.vehicle_id),
      driver_name: DRIVERS.find((d) => d.id === num(b.driver_id))?.name ?? '',
      trip_code: str(b.trip_code),
      distance_km: km,
      fuel_liters: liters,
      standard_l_per_100km: num(b.standard_l_per_100km),
      actual_l_per_100km: Math.round((liters / km) * 10_000) / 100,
      fuel_cost: num(b.fuel_cost),
      fuel_station: str(b.fuel_station),
      note: str(b.note),
    });
    return null;
  }
  if (pathname === '/accounting/fixed-assets') {
    if (method === 'GET') return assets;
    const v = num(b.original_value);
    const months = num(b.useful_months);
    if (!str(b.asset_code) || !str(b.name) || !(v > 0) || !(months > 0) || !str(b.in_service_date))
      throw bad('Nhập đủ mã, tên, nguyên giá, số tháng và ngày bắt đầu.');
    if (assets.some((a) => a.asset_code === str(b.asset_code))) throw err(409, 'CODE_TAKEN', 'Mã tài sản đã tồn tại.');
    const used = Math.min(months, Math.max(0, Math.floor((Date.now() - Date.parse(str(b.in_service_date))) / (30.44 * 86_400_000))));
    const dep = Math.round(v / months);
    assets.push({
      fixed_asset_id: nextId++,
      asset_code: str(b.asset_code),
      name: str(b.name),
      category: str(b.category),
      original_value: v,
      useful_months: months,
      in_service_date: str(b.in_service_date),
      status: str(b.status) || 'Đang sử dụng',
      monthly_dep: dep,
      months_used: used,
      accumulated_dep: Math.min(v, dep * used),
      remaining_value: Math.max(0, v - dep * used),
    });
    return null;
  }

  if (pathname === '/accounting/partner-debts') {
    if (method === 'GET') {
      const [from, to] = [q.get('from'), q.get('to')];
      return debts
        .filter(
          (d) =>
            (!q.get('direction') || d.direction === q.get('direction')) && (!from || d.due_date.slice(0, 10) >= from) && (!to || d.due_date.slice(0, 10) <= to),
        )
        .map(debtView);
    }
    if (!str(b.partner_name) || !str(b.category) || !(num(b.total_amount) > 0)) throw bad('Nhập đối tác, hạng mục và tổng nợ lớn hơn 0.');
    debts.push({
      debt_id: nextDebt,
      debt_code: `CN-${String(nextDebt++).padStart(3, '0')}`,
      direction: str(b.direction) || 'PAYABLE',
      partner_name: str(b.partner_name),
      category: str(b.category),
      total_amount: num(b.total_amount),
      due_date: str(b.due_date),
      status: 'OPEN',
      note: str(b.note),
      payments: [],
    });
    return null;
  }
  if ((m = /^\/accounting\/partner-debts\/(\d+)(?:\/(payments|cancel)(?:\/(\d+)\/void)?)?$/.exec(pathname))) {
    const d = find(debts, (x) => x.debt_id === Number(m![1]), 'Không tìm thấy khoản nợ.');
    if (!m[2]) return { ...debtView(d), payments: d.payments };
    if (d.status === 'CANCELLED') throw err(409, 'CANCELLED', 'Khoản nợ đã hủy.');
    if (m[2] === 'cancel') {
      if (paidOf(d) > 0) throw err(409, 'HAS_PAYMENT', 'Khoản nợ đã có tiền thanh toán — không hủy được.');
      d.status = 'CANCELLED';
      return null;
    }
    if (m[3]) {
      const p = find(d.payments, (x) => x.payment_id === Number(m![3]), 'Không tìm thấy dòng thanh toán.');
      if (!str(b.reason)) throw bad('Nhập lý do hủy dòng thanh toán.');
      p.voided_at = nowIso();
      p.void_reason = str(b.reason);
    } else {
      const amount = num(b.amount);
      if (!Number.isInteger(amount) || amount <= 0) throw bad('Số tiền phải lớn hơn 0.');
      if (amount > d.total_amount - paidOf(d)) throw bad('Số tiền vượt quá số còn nợ.');
      d.payments.push({
        payment_id: nextId++,
        paid_at: str(b.paid_at) || day(0),
        amount,
        method: str(b.method) || 'Tiền mặt',
        voucher_code: '',
        note: str(b.note),
        voided_at: null,
        void_reason: '',
      });
    }
    d.status = paidOf(d) >= d.total_amount ? 'SETTLED' : 'OPEN';
    return null;
  }

  if (pathname === '/accounting/vehicle-compliance') return [...compliance.values()].map((r) => ({ ...r, status: complianceStatus(r) }));
  if ((m = /^\/accounting\/vehicle-compliance\/(\d+)$/.exec(pathname))) {
    const r = find([...compliance.values()], (x) => x.vehicle_id === Number(m![1]), 'Không tìm thấy xe.');
    Object.assign(r, {
      inspection_due_date: b.inspection_due_date ?? '',
      compulsory_insurance_due_date: b.compulsory_insurance_due_date ?? '',
      hull_insurance_due_date: b.hull_insurance_due_date ?? '',
      badge_due_date: b.badge_due_date ?? '',
      note: str(b.note),
    });
    return null;
  }
  return undefined;
}
