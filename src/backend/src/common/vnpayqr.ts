// Adapter VNPAY-QR (MMS, adapter_key = vnpay-qr): chỉ phần THUẦN (checksum MD5, dựng body, kiểm chữ ký) — không đụng DB hay mạng, để kiểm bằng test.
// Công thức theo "Tai_lieu_tich_hop_QRCode_Offline" v1.0.2. Trường rỗng giữ vị trí (ra `||`), kết quả MD5 hex; so sánh không phân biệt hoa thường.
import { createHash, timingSafeEqual } from 'node:crypto';

export type Dict = Record<string, unknown>;
const s = (v: unknown) => (v == null ? '' : String(v));
export const md5 = (data: string) => createHash('md5').update(data, 'utf8').digest('hex').toUpperCase();
export const joinPipe = (parts: unknown[]) => parts.map(s).join('|');
export const joinPlain = (parts: unknown[]) => parts.map(s).join('');

/** So sánh hai chuỗi hex không rò rỉ thời gian, không phân biệt hoa thường. */
export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(s(a).toUpperCase(), 'utf8'), y = Buffer.from(s(b).toUpperCase(), 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

const vn = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString();
/** yyMMddHHmm theo giờ Việt Nam (UTC+7): định dạng `expDate` của CreateQRCode. */
export const qrExpDate = (d: Date) => { const v = vn(d); return `${v.slice(2, 4)}${v.slice(5, 7)}${v.slice(8, 10)}${v.slice(11, 13)}${v.slice(14, 16)}`; };
/** dd/MM/yyyy giờ Việt Nam: `payDate` của CheckTrans. */
export const checkDate = (d: Date) => { const v = vn(d); return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`; };
/** yyyyMMddHHmmss giờ Việt Nam: `payDate` của MerchantRefund. */
export const refundDate = (d: Date) => { const v = vn(d); return `${v.slice(0, 4)}${v.slice(5, 7)}${v.slice(8, 10)}${v.slice(11, 13)}${v.slice(14, 16)}${v.slice(17, 19)}`; };
/** Đọc `payDate` của thông báo (yyyyMMddHHmmss giờ VN) hoặc của CheckTrans (dd/MM/yyyy HH:mm:ss); sai định dạng → null. */
export function parsePayDate(v: string | undefined): Date | null {
  const a = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(v ?? '');
  const b = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(v ?? '');
  const p = a ? [a[1], a[2], a[3], a[4], a[5], a[6]] : b ? [b[3], b[2], b[1], b[4], b[5], b[6]] : null;
  if (!p) return null;
  const d = new Date(`${p[0]}-${p[1]}-${p[2]}T${p[3]}:${p[4]}:${p[5]}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------- CreateQRCode ----------
export interface CreateQrInput {
  appId: string; secret: string; merchantName: string; merchantCode: string; terminalId: string; merchantType: string; masterMerCode: string;
  billNumber: string; amountVnd: number; expiresAt: Date; payType?: string; serviceCode?: string; countryCode?: string; ccy?: string; desc?: string;
}
export function buildCreateQrBody(i: CreateQrInput): Dict {
  const d = {
    appId: i.appId, merchantName: i.merchantName, serviceCode: i.serviceCode ?? '03', countryCode: i.countryCode ?? 'VN', masterMerCode: i.masterMerCode, merchantType: i.merchantType,
    merchantCode: i.merchantCode, terminalId: i.terminalId, payType: i.payType ?? '03', productId: '', txnId: '', amount: String(i.amountVnd), tipAndFee: '', ccy: i.ccy ?? '704', expDate: qrExpDate(i.expiresAt),
  };
  const checksum = md5(joinPipe([d.appId, d.merchantName, d.serviceCode, d.countryCode, d.masterMerCode, d.merchantType, d.merchantCode, d.terminalId, d.payType, d.productId, d.txnId, d.amount, d.tipAndFee, d.ccy, d.expDate, i.secret]));
  return { ...d, payloadFormat: '', mobile: '', desc: i.desc ?? '', billNumber: i.billNumber, consumerID: '', purpose: '', checksum };
}
/** `url` = null được VNPAY ghép vào chuỗi ký thành chữ "null" (kiểm trên sandbox 09/12/2026); chấp nhận thêm dạng rỗng cho chắc. */
export const verifyCreateQrResponse = (j: Dict, secret: string) =>
  [j.url == null ? 'null' : s(j.url), s(j.url)].some((u) => safeEqualHex(s(j.checksum), md5(joinPipe([j.code, j.message, j.data, u, secret]))));

// ---------- Thông báo thanh toán (VNPAY → Merchant) ----------
export const notifyChecksum = (b: Dict, secret: string) => md5(joinPipe([b.code, b.msgType, b.txnId, b.qrTrace, b.bankCode, b.mobile, b.accountNo, b.amount, b.payDate, b.merchantCode, secret]));
export const verifyNotify = (b: Dict, secret: string) => !!b.checksum && safeEqualHex(s(b.checksum), notifyChecksum(b, secret));

// ---------- CheckTrans ----------
export interface CheckTransInput { secret: string; merchantCode: string; terminalId: string; txnId: string; payDate: Date }
export function buildCheckTransBody(i: CheckTransInput): Dict {
  const payDate = checkDate(i.payDate);
  return { merchantCode: i.merchantCode, terminalID: i.terminalId, txnId: i.txnId, payDate, checkSum: md5(joinPipe([payDate, i.txnId, i.merchantCode, i.terminalId, i.secret])).toLowerCase() };
}
export const verifyCheckTransResponse = (j: Dict, secret: string) =>
  safeEqualHex(s(j.checkSum), md5(joinPipe([j.masterMerchantCode, j.merchantCode, j.terminalID, j.txnId, j.payDate, j.bankCode, j.qrTrace, j.debitAmount, j.realAmount, secret])));

// ---------- MerchantRefund (checksum nối liền, secretKey ở ĐẦU, khác các API còn lại) ----------
export interface RefundInput { secret: string; merchantCode: string; qrTrace: string; payTxnId: string; refundTxnId: string; typeRefund: '1' | '2'; amountVnd: number; payDate: Date; content?: string }
export function buildRefundBody(i: RefundInput): Dict {
  const payDate = refundDate(i.payDate);
  const checkSum = md5(joinPlain([i.secret, i.merchantCode, i.qrTrace, i.payTxnId, i.refundTxnId, i.typeRefund, i.amountVnd, payDate])).toLowerCase();
  return { merchantCode: i.merchantCode, amount: String(i.amountVnd), refundTxnId: i.refundTxnId, typeRefund: i.typeRefund, qrTrace: i.qrTrace, checkSum, refundContent: i.content ?? '', payTxnId: i.payTxnId, payDate };
}
/** Phản hồi hoàn tiền: tài liệu ghi `resCode/resDesc` nhưng ví dụ dùng `code/message` — chấp nhận cả hai; checksum = MD5(code + desc + qrTraceRefund + refundDate), không secretKey. */
export const refundCode = (j: Dict) => s(j.resCode ?? j.code);
export const verifyRefundResponse = (j: Dict) => {
  const got = s(j.checkSum ?? j.checksum);
  return !!got && safeEqualHex(got, md5(joinPlain([j.resCode ?? j.code, j.resDesc ?? j.message, j.qrTraceRefund, j.refundDate])));
};
