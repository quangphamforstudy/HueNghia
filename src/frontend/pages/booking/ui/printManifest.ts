import { advanceShortfall, pivotDenominations } from '@/entities/closing';
import type { Advance, TripManifest, TripSummary } from '@/entities/closing';
import { formatDate, formatDateTime, formatMoney } from '@/shared/lib';

/**
 * In phơi (buildManifestPrintHtml của bản cũ ticketstaff-manifest-ui.js): mẫu phơi giấy khổ A4 dọc, chữ có chân, viền đen rõ, bảng lặp tiêu đề khi
 * sang trang. CÙNG số liệu với màn Xem phơi (đọc từ TripManifest), không tự tính lại. Khác bản cũ ở phần ERD_KetPhoi: ô "Tiền ứng cho tài xế"
 * (thay "Tiền rước đường dự kiến"), cột ĐẠI LÝ không cộng vào TỔNG (P3), thêm "Vé đại lý" và trạng thái kết phơi.
 */

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** 2.540.000 → "2.540" — ghi theo nghìn đồng như tờ phơi viết tay (tsFormatMoneyShort của bản cũ); chỉ dùng cho bảng in. */
const thousands = (n: number) => Math.round((Number(n) || 0) / 1000).toLocaleString('vi-VN');
const unknown = 'Chưa rõ';

const STYLE = `
  * { box-sizing: border-box; }
  body { font-family: 'Noto Serif', 'Times New Roman', Georgia, serif; margin: 0; padding: 26px; color: #111; line-height: 1.5; }
  .pm-page { max-width: 820px; margin: 0 auto; }
  .pm-company { text-align: center; font-size: 13px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #000; }
  .pm-title { text-align: center; font-size: 23px; font-weight: 700; letter-spacing: 1.5px; margin: 6px 0 20px; padding-bottom: 12px; border-bottom: 3px double #000; }
  .pm-stamp { text-align: center; font-size: 13px; font-weight: 700; margin: -10px 0 16px; color: #000; }
  .pm-section-title { font-size: 13.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .5px; color: #000; margin: 22px 0 8px; }
  .pm-section-title:first-of-type { margin-top: 0; }
  .pm-meta-box { display: grid; grid-template-columns: 1fr 1fr; gap: 7px 28px; border: 1px solid #000; border-radius: 4px; padding: 12px 18px; margin-bottom: 4px; font-size: 14px; }
  .pm-meta-box .pm-meta-item { display: flex; justify-content: space-between; gap: 10px; }
  .pm-meta-box .pm-meta-label { color: #000; }
  .pm-meta-box b { font-weight: 700; }
  .pm-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .pm-table th, .pm-table td { border: 1px solid #000; padding: 7px 6px; text-align: center; }
  .pm-table thead { display: table-header-group; }
  .pm-table thead th { background: #e8e8e8; font-weight: 700; letter-spacing: .3px; }
  .pm-table tbody tr { page-break-inside: avoid; }
  .pm-station-cell { font-weight: 700; background: #f4f4f4; font-size: 13.5px; }
  .pm-row-amount td { color: #000; font-style: italic; font-size: 11.5px; }
  .pm-station-group:nth-of-type(odd) .pm-station-cell { background: #ececec; }
  .pm-summary-box { border: 1px solid #000; border-radius: 4px; overflow: hidden; font-size: 14px; }
  .pm-summary-grid { display: grid; grid-template-columns: 1fr 1fr; }
  .pm-summary-item { display: flex; justify-content: space-between; gap: 10px; padding: 8px 16px; border-bottom: 1px solid #ddd; }
  .pm-summary-item:nth-child(odd) { border-right: 1px solid #ddd; }
  .pm-summary-item .pm-meta-label { color: #000; }
  .pm-summary-item b { font-weight: 700; }
  .pm-summary-grand { display: flex; justify-content: space-between; align-items: center; padding: 10px 16px; background: #f4f4f4; }
  .pm-summary-grand span { font-weight: 700; font-size: 15px; }
  .pm-summary-grand b { font-weight: 800; font-size: 18px; }
  .pm-roadside-table th:nth-child(1), .pm-roadside-table td:nth-child(1) { width: 6%; }
  .pm-roadside-table th:nth-child(6), .pm-roadside-table td:nth-child(6) { width: 18%; }
  .pm-roadside-table td:nth-child(2), .pm-roadside-table td:nth-child(4),
  .pm-roadside-table td:nth-child(5), .pm-roadside-table td:nth-child(6) { text-align: left; }
  .pm-roadside-table td:nth-child(9) { text-align: right; }
  .pm-empty-note { font-size: 13px; color: #222; font-style: italic; margin: 0; }
  @page { size: A4 portrait; margin: 16mm 14mm; }
  @media print { body { padding: 0; } }
`;

export interface PrintManifestOptions {
  /** In kèm "Danh sách rước đường" (mặc định không in, như ô tick của bản cũ). */
  includeRoadside?: boolean;
}

/** Dữ liệu một tờ phơi: phơi đã khởi hành (có thể đã kết) hoặc bản xem trước khi khởi hành. */
interface Sheet {
  tripLabel: string;
  plate: string;
  driverName: string;
  helperName: string;
  departDate: string;
  departTime: string;
  createdAt: number | null;
  advanceGiven: number;
  advance: Advance;
  frozen: boolean;
  summary: TripSummary;
}

const fromManifest = (m: TripManifest): Sheet => ({
  tripLabel: m.tripLabel,
  plate: m.plate,
  driverName: m.driverName,
  helperName: m.helperName,
  departDate: m.departDate,
  departTime: m.departTime,
  createdAt: m.departedAt,
  advanceGiven: m.advance.givenAmount,
  advance: m.advance,
  frozen: m.frozenAt != null,
  summary: m.summary,
});

export function buildManifestPrintHtml(m: TripManifest, opts: PrintManifestOptions = {}): string {
  const sh = fromManifest(m);
  const t = sh.summary.totals;
  const grid = pivotDenominations(sh.summary.denominations);
  const hasAgent = grid.rows.some((r) => r.agent.count > 0);
  const headCols = ['TRẠM', 'RƯỚC', 'FREE', ...grid.prices.map(thousands), ...(hasAgent ? ['ĐẠI LÝ'] : []), 'TỔNG'];
  const numCell = (n: number | undefined) => `<td>${n || 0}</td>`;
  const moneyCell = (n: number | undefined) => `<td>${n ? thousands(n) : 0}</td>`;

  const stationGroups = grid.rows
    .map((r) => {
      const cells = [r.roadside, r.free, ...grid.prices.map((p) => r.byPrice[p]), ...(hasAgent ? [r.agent] : []), r.total];
      return `
      <tbody class="pm-station-group">
        <tr class="pm-row-count"><td rowspan="2" class="pm-station-cell">${esc(r.stationName)}</td>${cells.map((c) => numCell(c?.count)).join('')}</tr>
        <tr class="pm-row-amount">${cells.map((c) => moneyCell(c?.amount)).join('')}</tr>
      </tbody>`;
    })
    .join('');

  const item = (label: string, value: string | number) =>
    `<div class="pm-summary-item"><span class="pm-meta-label">${esc(label)}</span><b>${esc(value)}</b></div>`;
  const summaryItems = [
    item('Số vé', t.ticketCount),
    item('Chưa thu', formatMoney(t.unpaidAmount)),
    item('Khách rước đường', t.roadsidePassengerCount),
    item('Đã thu', formatMoney(t.paidAmount)),
    item('Vé trạm', t.stationTicketCount),
    item('Tiền mặt (ròng)', formatMoney(t.cashAmount)),
    item('Vé đại lý', `${t.agentTicketCount} • ${formatMoney(t.agentAmount)}`),
    item('Chuyển khoản (ròng)', formatMoney(t.transferAmount)),
  ];
  // Tiền ứng cho tài xế là bảng RIÊNG, không cộng / trừ vào Tổng tiền thật ở trên. Nhận lại (toàn bộ hoặc một phần): chỉ in khi đã nhận lại.
  const advanceItems = [item('Đã đưa tài xế', formatMoney(sh.advanceGiven))];
  const ret = sh.advance.returned;
  if (ret) {
    advanceItems.push(item('Tài xế giao lại', formatMoney(ret.returnedAmount)));
    advanceItems.push(item('Thiếu (chi thực của phơi)', formatMoney(advanceShortfall(sh.advance))));
    if (ret.shortfallReason) advanceItems.push(item('Lý do thiếu', ret.shortfallReason));
  }

  const guests = sh.summary.roadside;
  const roadsideHtml = guests.length
    ? `<table class="pm-table pm-roadside-table">
        <thead><tr><th>STT</th><th>Họ và tên</th><th>SDT</th><th>Trạm đi</th><th>Trạm đến</th><th>Điểm rước</th><th>SL</th><th>Số ghế</th><th>Thành tiền</th></tr></thead>
        <tbody>${guests
          .map(
            (g, i) => `<tr>
            <td>${i + 1}</td><td>${esc(g.customerName || unknown)}</td><td>${esc(g.phone || unknown)}</td>
            <td>${esc(g.firstStop || unknown)}</td><td>${esc(g.lastStop || unknown)}</td><td>${esc(g.pickupLocation || unknown)}</td>
            <td>${g.seatCount || 1}</td><td>${esc(g.seatCodes.join(', ') || unknown)}</td><td>${formatMoney(g.amount)}${g.isAgentTicket ? ' (đại lý)' : ''}</td>
          </tr>`,
          )
          .join('')}</tbody>
      </table>`
    : '<p class="pm-empty-note">Chưa có khách rước đường.</p>';

  const meta = (k: string, v: string) => `<div class="pm-meta-item"><span class="pm-meta-label">${esc(k)}</span><b>${esc(v)}</b></div>`;
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<title>Phơi xe ${esc(sh.tripLabel || m.tripId)}</title>
<style>${STYLE}</style>
</head>
<body>
  <div class="pm-page">
    <div class="pm-company">Trạm điều hành Huệ Nghĩa</div>
    <div class="pm-title">PHƠI XE GIAO THEO CHUYẾN</div>
    ${sh.frozen ? '<div class="pm-stamp">ĐÃ KẾT PHƠI</div>' : ''}
    <div class="pm-section-title">Thông tin chuyến</div>
    <div class="pm-meta-box">
      ${meta('Ngày', formatDate(sh.departDate))}
      ${meta('Tài xế', sh.driverName || unknown)}
      ${meta('Giờ xuất bến', sh.departTime ? sh.departTime.replace(':', 'H') : unknown)}
      ${meta('Phụ xe', sh.helperName || unknown)}
      ${meta('Xe số', sh.plate || unknown)}
      ${meta('Tạo phơi lúc', sh.createdAt ? formatDateTime(sh.createdAt) : unknown)}
    </div>
    <div class="pm-section-title">Chi tiết mệnh giá</div>
    <table class="pm-table">
      <thead><tr>${headCols.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      ${stationGroups}
    </table>
    <div class="pm-section-title">Tóm tắt</div>
    <div class="pm-summary-box">
      <div class="pm-summary-grid">${summaryItems.join('')}</div>
      <div class="pm-summary-grand"><span>Tổng tiền</span><b>${formatMoney(t.totalAmount)}</b></div>
    </div>
    <div class="pm-section-title">Tiền ứng cho tài xế (không tính vào Tổng tiền)</div>
    <div class="pm-summary-box"><div class="pm-summary-grid">${advanceItems.join('')}</div></div>
    ${opts.includeRoadside ? `<div class="pm-section-title">Danh sách rước đường</div>${roadsideHtml}` : ''}
  </div>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 400); };</script>
</body>
</html>`;
}

/** Mở cửa sổ mới rồi in — không in nguyên trang web (không thanh trên / modal), cùng quy ước in vé. false = trình duyệt chặn cửa sổ bật lên. */
export function printManifest(m: TripManifest, opts: PrintManifestOptions = {}): boolean {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return false;
  w.document.open();
  w.document.write(buildManifestPrintHtml(m, opts));
  w.document.close();
  return true;
}
