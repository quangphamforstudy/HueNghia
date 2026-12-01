import { parkingBarcodeSvg, type ParkingTicket } from '@/entities/parking';
import { formatDateTime, formatMoney } from '@/shared/lib';

/**
 * In biên lai (khổ nhiệt 80mm) và tem dán (60 × 40mm, có mã vạch Code 39 của mã phiếu) bằng cửa sổ in riêng — như printRecord() của source cũ.
 * Trả false khi trình duyệt chặn cửa sổ bật lên để trang báo người dùng.
 */

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const rows = (list: Array<[string, string]>) =>
  `<dl>${list.map(([label, value]) => `<div class="kv-row"><dt class="kv-label">${esc(label)}:</dt><dd class="kv-val">${esc(value)}</dd></div>`).join('')}</dl>`;

function receiptBody(t: ParkingTicket): string {
  const done = t.checkoutAt !== null;
  const meta: Array<[string, string]> = [
    ['Mã phiếu', t.code],
    ['Ngày in', formatDateTime(Date.now())],
  ];
  const detail: Array<[string, string]> = [['Loại xe', t.vehicleType]];
  if (t.customerName) detail.push(['Khách gửi', t.customerName]);
  detail.push(['Nhận xe', formatDateTime(t.receivedAt)]);
  if (done) {
    detail.push(['Trả xe', formatDateTime(t.checkoutAt)], ['Số ngày tính phí', String(t.chargedDays ?? '')]);
    if (t.discount) detail.push(['Trước giảm', formatMoney(t.subtotal ?? 0)], ['Giảm giá', formatMoney(t.discount)]);
  }
  return `<header class="brand-header"><div class="brand-badge">HN</div><div class="brand-name">NHÀ XE HUỆ NGHĨA</div></header>
    <h1 class="ticket-title">${done ? 'Biên lai giữ xe' : 'Phiếu nhận giữ xe'}</h1>
    <div class="dash-line"></div>${rows(meta)}<div class="dash-line"></div>
    ${t.licensePlate ? `<p class="plate-box"><span class="caption">Biển số</span>${esc(t.licensePlate)}</p>` : ''}
    ${rows(detail)}<div class="dash-line"></div>
    <p class="total-box">${done ? `TỔNG PHÍ GIỮ XE: ${esc(formatMoney(t.total ?? 0))}` : 'CHƯA THU PHÍ'}</p>
    <p class="footer-note">${done ? '<strong>Cảm ơn quý khách đã chọn Nhà xe Huệ Nghĩa!</strong>' : 'Vui lòng giữ phiếu để nhận xe.'}</p>`;
}

function labelBody(t: ParkingTicket): string {
  const barcode = parkingBarcodeSvg(t.code);
  return `<header class="label-header"><strong class="label-brand">HUỆ NGHĨA EXPRESS</strong><span class="label-code">${esc(t.code)}</span></header>
    ${barcode ? `<div class="label-barcode">${barcode}</div>` : ''}
    <h1 class="label-vehicle${t.licensePlate.length > 16 ? ' long-plate' : ''}"><span>Giữ xe${t.licensePlate ? ' · Biển số' : ''}</span>${esc(t.licensePlate || 'Không biển số')}</h1>
    <dl class="label-info"><div><dt>Loại xe</dt><dd>${esc(t.vehicleType)}</dd></div><div><dt>Nhận lúc</dt><dd>${esc(formatDateTime(t.receivedAt))}</dd></div></dl>`;
}

const RECEIPT_CSS = `
  @page { size: 80mm auto; margin: 0; }
  body { margin: 0; color: #111213; font: 12.5px/1.35 Arial, sans-serif; }
  .sheet { width: 76mm; margin: 0 auto; padding: 8px 10px; }
  .brand-header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 6px; }
  .brand-badge { display: inline-block; background: #c20d08; color: #fff; font-weight: 900; font-size: 16px; padding: 2px 8px; border-radius: 4px; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .brand-name { font-size: 17px; font-weight: 900; }
  .ticket-title { font-size: 15px; font-weight: 900; text-align: center; margin: 8px 0 4px; text-transform: uppercase; }
  .dash-line { border-bottom: 1px dashed #000; margin: 6px 0; }
  dl, dd { margin: 0; }
  .kv-row { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px; margin: 2px 0; }
  .kv-label { color: #333; font-weight: 600; }
  .kv-val { font-weight: 700; text-align: right; }
  .plate-box { margin: 6px 0; padding: 5px; text-align: center; font-size: 21px; font-weight: 900; border: 2px solid #000; break-inside: avoid; }
  .caption { display: block; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; }
  .total-box { margin: 6px 0; padding: 5px; text-align: center; font-size: 15px; font-weight: 900; border: 2px solid #000; }
  .footer-note { margin: 6px 0 0; text-align: center; }
`;

const LABEL_CSS = `
  @page { size: 60mm 40mm; margin: 0; }
  body { margin: 0; color: #111; font: 11px/1.15 Arial, sans-serif; }
  .sheet { width: 58mm; max-width: 100%; margin: .75mm auto 0; padding: 1.15mm; border: 1px solid #111; border-radius: 2mm; display: grid; gap: .7mm; break-inside: avoid; }
  .label-header { display: flex; justify-content: space-between; align-items: center; gap: 4px; padding-bottom: 3px; border-bottom: 1.5px solid #111; }
  .label-brand { font-size: 9px; font-weight: 800; }
  .label-code { padding: 2px 4px; border: 1px solid #777; border-radius: 3px; font: bold 10px monospace; }
  .label-barcode { padding: 2px 0; border: 1px dashed #777; border-radius: 3px; }
  .label-barcode svg { display: block; width: 100%; height: 8.5mm; }
  .label-vehicle { margin: 0; text-align: center; font-size: 16px; }
  .label-vehicle.long-plate { font-size: 12px; }
  .label-vehicle span, .label-info dt { display: block; font-size: 9px; font-weight: 700; text-transform: uppercase; }
  .label-info { display: grid; grid-template-columns: 2fr 3fr; gap: 4px; margin: 0; }
  .label-info div { min-width: 0; border: 1px solid #999; border-radius: 3px; padding: 2px 4px; }
  .label-info dd { margin: 1px 0 0; font-weight: 700; }
`;

/** Mỗi phiếu một tờ riêng (ngắt trang giữa các phiếu): tem 60 × 40mm / biên lai 80mm ra đúng số tờ đã chọn. */
function openPrint(title: string, bodies: string[], css: string, buttonLabel: string): boolean {
  const w = window.open('', '_blank', 'popup,width=540,height=700');
  if (!w) return false;
  w.opener = null;
  const sheets = bodies.map((body) => `<article class="sheet">${body}</article>`).join('');
  w.document.open();
  w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>
    * { box-sizing: border-box; } article { overflow-wrap: anywhere; }
    ${css}
    @media screen { body { background: #f1f2f4; padding: 16px; } .sheet { margin: 16px auto; background: #fff; box-shadow: 0 1px 4px #0003; } button { display: block; margin: 0 auto; padding: 8px 16px; font: inherit; cursor: pointer; } }
    @media print { button { display: none; } .sheet { break-after: page; } .sheet:last-of-type { break-after: auto; } }
  </style></head><body><button type="button" onclick="window.print()">${esc(buttonLabel)}${bodies.length > 1 ? ` (${bodies.length})` : ''}</button>${sheets}</body></html>`);
  w.document.close();
  return true;
}

const receiptTitle = (t: ParkingTicket) => (t.checkoutAt === null ? 'Phiếu nhận giữ xe' : 'Biên lai giữ xe');

/** In biên lai / phiếu nhận của một hay nhiều phiếu (mỗi phiếu một tờ). Danh sách rỗng → false. */
export const printReceipts = (list: readonly ParkingTicket[]): boolean =>
  list.length > 0 && openPrint(list.length === 1 ? `${receiptTitle(list[0])} ${list[0].code}` : `In ${list.length} biên lai giữ xe`, list.map(receiptBody), RECEIPT_CSS, 'In phiếu');

/** In tem dán của một hay nhiều phiếu (mỗi phiếu một tem). Danh sách rỗng → false. */
export const printLabels = (list: readonly ParkingTicket[]): boolean =>
  list.length > 0 && openPrint(list.length === 1 ? `Tem dán xe ${list[0].code}` : `In ${list.length} tem dán xe`, list.map(labelBody), LABEL_CSS, 'In tem');

export const printReceipt = (t: ParkingTicket): boolean => printReceipts([t]);

export const printLabel = (t: ParkingTicket): boolean => printLabels([t]);
