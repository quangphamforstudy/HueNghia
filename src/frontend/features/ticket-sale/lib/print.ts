import type { BookingTrip, PayMethod, Ticket } from '@/entities/ticket';
import type { TicketSheet } from '@/entities/transship';
import type { Station } from '@/entities/network';
import { networkQueries } from '@/entities/network';
import { queryClient } from '@/shared/api';
import { formatDateTime, formatMoney } from '@/shared/lib';
import { qrSvg } from './qr';

/**
 * In vé / in danh sách (printTicketsSeparately, printRoadsideList… của source cũ): mở cửa sổ in với HTML dựng sẵn.
 * Mỗi GHẾ một tờ vé (B31). Mã QR lên xe vẽ từ `qr_text` của ghế (backend ký HMAC, frontend không tự tạo) ngay trong trình duyệt, không gọi
 * dịch vụ ngoài; chưa có `qr_text` thì in ô giữ chỗ.
 */

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** SĐT in trên vé che 4 số giữa, giữ 3 đầu + 3 cuối: 0327234145 → 032****145 (maskPhoneForPrint của bản cũ). */
export const maskPhone = (p: string) => {
  const v = p.trim();
  return v.length <= 6 ? v : `${v.slice(0, 3)}****${v.slice(-3)}`;
};

function openPrint(title: string, body: string, css: string) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return false;
  w.document.write(
    `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      body{font-family:Arial,sans-serif;margin:0;color:#111}${css}
      @media print{.page{page-break-after:always}}
    </style></head><body>${body}<script>window.onload=function(){window.print();}</script></body></html>`,
  );
  w.document.close();
  return true;
}

/** Khổ giấy in nhiệt 80mm — y hệt TICKET_PRINT_STYLE của bản cũ. */
const TICKET_PRINT_STYLE = `
  @page { size: 80mm auto; margin: 0; }
  body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; color: #111213; background: #fff; font-size: 11.5px; line-height: 1.2; }
  .ticket-page { width: 76mm; margin: 0 auto; padding: 3px 4px; }
  .ticket-page + .ticket-page { page-break-before: always; }
  .brand-name { font-size: 13px; font-weight: 900; text-align: center; color: #000; }
  .ticket-title { font-size: 13px; font-weight: 900; text-align: center; margin: 1px 0 2px; text-transform: uppercase; }
  .dash-line { border-bottom: 1px dashed #000; margin: 2px 0; }
  .kv-row { display: flex; justify-content: space-between; gap: 6px; font-size: 11.5px; margin: 1px 0; }
  .kv-label { color: #333; font-weight: 600; white-space: nowrap; }
  .kv-val { font-weight: 700; text-align: right; }
  .phone-row { align-items: baseline; margin: 2px 0; }
  .phone-row .kv-val { font-size: 17px; font-weight: 900; letter-spacing: 0.3px; }
  .seat-box { font-size: 16px; font-weight: 900; text-align: center; border: 2px solid #000; border-radius: 6px; padding: 2px; margin: 3px 0; background: #fff; }
  .info-box { flex: 1; display: flex; flex-direction: column; justify-content: center; border: 2px solid #000; border-radius: 6px; padding: 1px 3px 2px; background: #fff; text-align: center; font-weight: 900; overflow: visible; }
  .info-head { display: flex; align-items: center; gap: 5px; font-size: 10px; line-height: 1.2; }
  .info-head::before, .info-head::after { content: ''; flex: 1; border-top: 1px solid #000; }
  .info-val { white-space: nowrap; line-height: 0.95; letter-spacing: 0.3px; }
  .seat-val { font-size: 28px; }
  .plate-val { font-size: 24px; }
  .total-price-box { text-align: center; font-size: 13px; font-weight: 900; margin: 3px 0; padding: 2px; border: 2px solid #000; border-radius: 6px; background: #fff; }
  .top-row { display: flex; gap: 6px; align-items: stretch; margin: 2px 0; }
  .top-left { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .top-qr { flex: none; text-align: center; }
  .qr-caption { font-weight: 800; font-size: 9px; }
  .qr-img { width: 76px; height: 76px; display: flex; align-items: center; justify-content: center; margin: 0 auto 2px; border: 1px solid #ccc; padding: 2px; background: #fff; color: #999; font-weight: 800; box-sizing: border-box; }
  .qr-img.qr-real { border: none; padding: 0; }
  .qr-img svg { width: 100%; height: 100%; display: block; }
  .footer-note { text-align: center; font-size: 10px; margin-top: 3px; line-height: 1.25; color: #333; }
  .hotline { font-size: 11.5px; font-weight: 800; margin-top: 2px; }
`;

/**
 * Vé lên xe (buildTicketPageHtml + buildMultiTicketPrintHtml của bản cũ): mỗi ghế một tờ, gộp chung một cửa sổ in.
 * `method` = phương thức vừa thu khi bán; in lại vé không biết phương thức → bỏ dòng "Thanh toán".
 */
/** Một tờ vé: ghế + vé, kèm chữ QR của vé trên ghế đó (seatQrText); không có thì tờ vé in ô giữ chỗ. */
export type TicketPrintRow = { seatCode: string; ticket: Ticket; qrText?: string | null };

/** Ô QR trên vé: có chữ QR thì vẽ mã thật, không thì ô giữ chỗ (vé in trước khi backend có QR, hoặc đọc sơ đồ ghế lỗi). */
function qrBox(qrText: string | null | undefined): string {
  if (!qrText) return '<div class="qr-img">QR</div>';
  try {
    return `<div class="qr-img qr-real">${qrSvg(qrText)}</div>`;
  } catch {
    return '<div class="qr-img">QR</div>'; // chữ quá dài cho mã QR — vẫn in vé
  }
}

export function printTickets(trip: BookingTrip, rows: TicketPrintRow[], method?: PayMethod): boolean {
  void warmStationHotlines(); // lần in sau chắc chắn có số (lần này dùng bộ đệm hiện có)
  const nowStr = nowLabel();
  const kv = kvRow;
  const pages = rows
    .map(
      ({ seatCode, ticket: t, qrText }) => `<div class="ticket-page">
    <div class="brand-name">NHÀ XE HUỆ NGHĨA</div>
    <div class="ticket-title">VÉ XE KHÁCH</div>
    <div class="dash-line"></div>
    ${kv('Mã vé:', t.ticketNo)}
    ${kv('Ngày in:', t.soldByCode ? `${t.soldByCode} - ${nowStr}` : nowStr)}
    <div class="dash-line"></div>
    <div class="top-row">
      <div class="top-left">
        <div class="info-box">
          <div class="info-head"><span class="info-label">SỐ GHẾ</span></div>
          <div class="info-val seat-val">${esc(seatCode)}</div>
        </div>
        <div class="info-box">
          <div class="info-head"><span class="info-label">BIỂN SỐ</span></div>
          <div class="info-val plate-val">${esc(trip.plate?.trim() || '—')}</div>
        </div>
      </div>
      <div class="top-qr">
        ${qrBox(qrText)}
        <div class="qr-caption">MÃ QR LÊN XE</div>
      </div>
    </div>
    ${kv('Hành khách:', [t.customerName || 'Khách lẻ', ...phonesOf(t).map(maskPhone)].join(' - '))}
    ${kv('Tuyến xe:', [trip.departTime, trip.routeLabel || trip.name].filter(Boolean).join(' - '))}
    ${kv('Trạm đi:', t.firstStop || '—')}
    ${kv('Trạm đến:', t.lastStop || '—')}
    ${t.guestType === 'Trung chuyển' && (t.pickupAddress ?? '').trim() ? kv('Trung chuyển đi:', t.pickupAddress) : ''}
    ${t.guestType === 'Trung chuyển' && (t.dropoffAddress ?? '').trim() ? kv('Trung chuyển đến:', t.dropoffAddress) : ''}
    ${t.hasLuggage ? kv('Baga:', (t.luggageNote ?? '').trim() || 'Có') : ''}
    <div class="dash-line"></div>
    <div class="total-price-box">TỔNG TIỀN: ${esc(formatMoney(t.unitPrice))}${method === 'Chuyển khoản' ? ' (CK)' : ''}</div>
    ${footerNote(stationHotlines(t))}
  </div>`,
    )
    .join('');
  // Vừa BÁN vé (có `method`): vé có điểm trả (mọi loại khách) thì in kèm vé TRẢ KHÁCH ngay sau các vé xe (TC-23); in lại vé thì không.
  const dropoff = method ? dropoffSheets(trip, rows) : [];
  const first = rows[0]?.ticket.ticketNo ?? '';
  return openTicketWindow(`In Vé Xe Huệ Nghĩa - ${first}${rows.length > 1 ? ` (+${rows.length - 1})` : ''}`, pages + dropoff.map(transshipPage).join(''));
}

/** Mỗi vé có địa chỉ trả (TC-12, mọi loại khách — khớp bảng Trung chuyển trả) một tờ TRẢ KHÁCH, ghi số lượng khách của các ghế vé có trong lần in. */
function dropoffSheets(trip: BookingTrip, rows: Array<{ seatCode: string; ticket: Ticket }>): TicketSheet[] {
  const byTicket = new Map<string, { ticket: Ticket; seats: string[] }>();
  for (const { seatCode, ticket: t } of rows) {
    if (!(t.dropoffAddress ?? '').trim()) continue;
    const e = byTicket.get(t.ticketNo) ?? { ticket: t, seats: [] };
    e.seats.push(seatCode);
    byTicket.set(t.ticketNo, e);
  }
  return [...byTicket.values()].map(({ ticket: t, seats }) => ({
    leg: 'dropoff' as const,
    ticketNo: t.ticketNo,
    customerName: t.customerName,
    phone: t.phone,
    phoneExtra: t.phoneExtra,
    route: trip.routeLabel || trip.name,
    time: trip.departTime,
    guestCount: seats.length * (t.isDoubleSeat ? 2 : 1),
    address: t.dropoffAddress,
  }));
}

/** `intro` = các dòng chữ in giữa dòng phụ và bảng (vd lộ trình của phơi). */
export function printTable(title: string, sub: string, headers: string[], rows: Array<Array<string | number>>, intro: readonly string[] = []): boolean {
  const introHtml = intro.filter(Boolean).map((l) => `<div class="intro">${esc(l)}</div>`).join('');
  const body = `<h2>${esc(title)}</h2><div class="sub">${esc(sub)}</div>${introHtml}<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
    rows.length
      ? rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${headers.length}" style="text-align:center">Không có dữ liệu</td></tr>`
  }</tbody></table>`;
  const css = `body{padding:20px}h2{margin:0 0 4px}.sub{color:#222;margin-bottom:12px;font-size:13px}
    table{width:100%;border-collapse:collapse;font-size:12px}.intro{margin:0 0 6px;font-size:13px;font-weight:700}th,td{border:1px solid #999;padding:5px 6px}th{background:#eee}`;
  return openPrint(title, body, css);
}

const nowLabel = () => {
  const [date, time] = formatDateTime(new Date()).split(' ');
  return `${time} - ${date}`;
};
/**
 * Tổng đài in trên VÉ XE KHÁCH theo trạm của vé: số đặt vé (hotlineTicket) của trạm đi và trạm đến; trạm chưa có số thì không in gì,
 * hai trạm trùng số thì in một dòng. Vé trung chuyển / rước đường không in tổng đài. Danh sách trạm lấy từ bộ đệm truy vấn mạng lưới
 * (printSoldTickets gọi warmStationHotlines trước khi in; màn gọi printTickets trực tiếp — BookingPage, TransshipPage — nạp sẵn bằng useQuery(networkQueries.stations())).
 */
const STATIONS_KEY = networkQueries.stations().queryKey;
export const warmStationHotlines = (): Promise<unknown> => queryClient.prefetchQuery(networkQueries.stations()).catch(() => undefined);

const hotlineOf = (id: number | null, name: string): string => {
  const list = queryClient.getQueryData<Station[]>(STATIONS_KEY) ?? [];
  const key = name.trim().toLowerCase();
  const st = (id != null ? list.find((x) => x.id === id) : undefined) ?? (key ? list.find((x) => x.name.trim().toLowerCase() === key) : undefined);
  return st?.hotlineTicket.trim() ?? '';
};

/** Dòng tổng đài của vé: trạm đi / trạm đến, bỏ trạm chưa có số, gộp khi trùng số. */
export function stationHotlines(t: Pick<Ticket, 'fromStationId' | 'toStationId' | 'firstStop' | 'lastStop'>): Array<{ label: string; phone: string }> {
  const from = hotlineOf(t.fromStationId, t.firstStop);
  const to = hotlineOf(t.toStationId, t.lastStop);
  if (from && to && from === to) return [{ label: 'Tổng đài', phone: from }];
  return [from && { label: 'Tổng đài trạm đi', phone: from }, to && { label: 'Tổng đài trạm đến', phone: to }].filter((x): x is { label: string; phone: string } => !!x);
}

const footerNote = (hotlines: ReadonlyArray<{ label: string; phone: string }> = []) => `<div class="footer-note">
      <b>Cảm ơn quý khách đã chọn Nhà Xe Huệ Nghĩa!</b>
      ${hotlines.map((h) => `<div class="hotline">${esc(h.label)}: ${esc(h.phone)}</div>`).join('')}
    </div>`;
/** SĐT chính + mọi SĐT phụ (bỏ trùng, bỏ rỗng). */
const phonesOf = (x: { phone: string; phoneExtra?: readonly string[] }): string[] =>
  [...new Set([x.phone, ...(x.phoneExtra ?? [])].map((p) => p.trim()).filter(Boolean))];
/** Mỗi số một dòng (số đầu "Điện thoại:", các số sau "SĐT phụ:"); `mask` = che 4 số giữa. Không có số nào → "—". SĐT in to đậm để tài xế đọc / gọi nhanh. */
const phoneRows = (phones: readonly string[], mask: boolean): string =>
  phones.length
    ? phones.map((p, i) => kvRow(i === 0 ? 'Điện thoại:' : 'SĐT phụ:', mask ? maskPhone(p) : p, 'phone-row')).join('')
    : kvRow('Điện thoại:', '—', 'phone-row');
const kvRow = (k: string, v: string, cls = '') =>
  `<div class="kv-row${cls ? ` ${cls}` : ''}"><span class="kv-label">${esc(k)}</span><span class="kv-val">${esc(v)}</span></div>`;

/** Một tờ vé rước đường: cùng dữ liệu với tờ vé trung chuyển chặng đón (không có chặng). */
export type RoadsideTicketSheet = Omit<TicketSheet, 'leg'>;

/** Dữ liệu tờ vé rước đường của một vé guest_type = Rước đường: số khách = số ghế (ghế đôi ×2), địa chỉ = điểm rước. */
export const roadsideSheetOf = (trip: Pick<BookingTrip, 'name' | 'departTime'>, t: Ticket, seatCount = t.seatCodes.length): RoadsideTicketSheet => ({
  ticketNo: t.ticketNo,
  customerName: t.customerName,
  phone: t.phone,
  phoneExtra: t.phoneExtra,
  route: trip.name,
  time: trip.departTime,
  guestCount: seatCount * (t.isDoubleSeat ? 2 : 1),
  address: t.pickupAddress,
});

/** Một tờ vé trung chuyển (buildTransshipTicketPageHtml của bản cũ). */
function transshipPage(d: TicketSheet): string {
  return shuttlePage(d, 'VÉ TRUNG CHUYỂN', d.leg === 'dropoff' ? 'TRẢ KHÁCH' : 'ĐÓN KHÁCH', phoneRows(phonesOf(d), d.leg !== 'pickup'));
}

/** Một tờ vé rước đường — y mẫu vé trung chuyển chặng đón, chỉ khác tên vé. */
const roadsidePage = (d: RoadsideTicketSheet) => shuttlePage(d, 'VÉ RƯỚC ĐƯỜNG', 'ĐÓN KHÁCH', phoneRows(phonesOf(d), false));

/** Khung chung của vé trung chuyển / vé rước đường (khổ 80mm, không QR, không giá). */
function shuttlePage(d: RoadsideTicketSheet, title: string, box: string, phoneHtml: string): string {
  return `<div class="ticket-page">
    <div class="brand-name">NHÀ XE HUỆ NGHĨA</div>
    <div class="ticket-title">${esc(title)}</div>
    <div class="dash-line"></div>
    ${kvRow('Mã vé:', d.ticketNo)}
    ${kvRow('Ngày in:', nowLabel())}
    <div class="dash-line"></div>
    <div class="seat-box">${esc(box)}</div>
    ${kvRow('Hành khách:', d.customerName || 'Khách')}
    ${phoneHtml}
    ${kvRow('Tuyến xe:', d.route)}
    ${kvRow('Giờ xuất bến:', d.time)}
    ${kvRow('Số lượng:', `${d.guestCount} khách`)}
    ${kvRow('Địa chỉ:', d.address || '—')}
    <div class="dash-line"></div>
    ${footerNote()}
  </div>`;
}

/** Mở cửa sổ in khổ 80mm cho các trang vé đã dựng sẵn. */
function openTicketWindow(title: string, pages: string): boolean {
  const w = window.open('', '_blank', 'width=450,height=600');
  if (!w) return false;
  w.document.write(
    `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
    <style>${TICKET_PRINT_STYLE}</style></head><body>${pages}
    <script>window.onload=function(){setTimeout(function(){window.print();},400);};</script></body></html>`,
  );
  w.document.close();
  return true;
}

/**
 * Vé trung chuyển (buildTransshipTicketPageHtml + buildTransshipMultiTicketPrintHtml của bản cũ): cùng khổ 80mm và kiểu dáng vé lên xe,
 * tiêu đề "VÉ TRUNG CHUYỂN", ô nổi bật ghi chặng ĐÓN / TRẢ KHÁCH, có địa chỉ đón / trả cho tài xế, KHÔNG có mã QR và không in giá.
 * Mỗi khách mỗi chặng một tờ, gộp chung một cửa sổ in.
 */
export function printTransshipTickets(rows: readonly TicketSheet[]): boolean {
  if (!rows.length) return false;
  return openTicketWindow(
    `In Vé Trung Chuyển Huệ Nghĩa${rows[0].ticketNo ? ` - ${rows[0].ticketNo}` : ''}${rows.length > 1 ? ` (+${rows.length - 1})` : ''}`,
    rows.map(transshipPage).join(''),
  );
}

/**
 * Vé rước đường (tab "Rước đường" của màn Đặt vé, chọn khách → "In vé rước đường"): y mẫu vé trung chuyển chặng đón — khổ 80mm, ô "ĐÓN KHÁCH",
 * SĐT in đủ, địa chỉ = điểm rước, không QR, không giá — chỉ khác tiêu đề "VÉ RƯỚC ĐƯỜNG". Mỗi khách (vé) một tờ, gộp chung một cửa sổ in.
 */
export function printRoadsideTickets(rows: readonly RoadsideTicketSheet[]): boolean {
  if (!rows.length) return false;
  return openTicketWindow(
    `In Vé Rước Đường Huệ Nghĩa${rows[0].ticketNo ? ` - ${rows[0].ticketNo}` : ''}${rows.length > 1 ? ` (+${rows.length - 1})` : ''}`,
    rows.map(roadsidePage).join(''),
  );
}
