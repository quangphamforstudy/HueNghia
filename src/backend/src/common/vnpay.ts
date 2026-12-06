// Adapter VNPAY v2.1.0 (adapter_key = vnpay-v2): chỉ phần THUẦN (ký, dựng URL, kiểm chữ ký, dựng body QueryDr / Refund) — không đụng DB hay mạng, để kiểm bằng test.
// Quy tắc ký theo https://sandbox.vnpayment.vn/apis/docs/ (thanh-toan-pay, truy-van-hoan-tien/querydr&refund): HMAC-SHA512 trên chuỗi tham số vnp_* sắp tăng dần theo tên, giá trị mã hóa URL (khoảng trắng = '+').
import { createHmac, timingSafeEqual } from 'node:crypto';

export type Params = Record<string, string>;

/** yyyyMMddHHmmss theo giờ Việt Nam (UTC+7), định dạng ngày của VNPAY. */
export function vnpDate(d: Date): string {
  const v = new Date(d.getTime() + 7 * 3_600_000).toISOString();
  return `${v.slice(0, 4)}${v.slice(5, 7)}${v.slice(8, 10)}${v.slice(11, 13)}${v.slice(14, 16)}${v.slice(17, 19)}`;
}

/** Ngược lại của vnpDate (giờ VN → Date). Sai định dạng → null. */
export function parseVnpDate(s: string | undefined): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s ?? '');
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const enc = (v: string) => encodeURIComponent(v).replace(/%20/g, '+');

/** Chuỗi dữ liệu để ký / gửi: tham số bỏ chữ ký, sắp theo tên, `k=v` mã hóa nối bằng `&`. Giá trị rỗng bị bỏ (VNPAY không ký tham số rỗng). */
export function signData(p: Params, keepEmpty = false): string {
  return Object.keys(p)
    .filter((k) => k !== 'vnp_SecureHash' && k !== 'vnp_SecureHashType' && p[k] != null && (keepEmpty || p[k] !== ''))
    .sort()
    .map((k) => `${enc(k)}=${enc(String(p[k]))}`)
    .join('&');
}

export const hmac512 = (data: string, secret: string) => createHmac('sha512', secret).update(Buffer.from(data, 'utf-8')).digest('hex');

/** So sánh hai chuỗi hex không rò rỉ thời gian. */
export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a.toLowerCase(), 'utf-8'), y = Buffer.from(b.toLowerCase(), 'utf-8');
  return x.length === y.length && timingSafeEqual(x, y);
}

export interface PayInput {
  baseUrl: string; payPath: string; tmnCode: string; secret: string; version: string; locale: string; orderType: string;
  txnRef: string; amountVnd: number; orderInfo: string; returnUrl: string; ip: string; createdAt: Date; expiresAt: Date;
}

/** URL chuyển khách sang cổng VNPAY (R4). vnp_Amount = VND × 100. */
export function buildPayUrl(i: PayInput): string {
  const p: Params = {
    vnp_Version: i.version, vnp_Command: 'pay', vnp_TmnCode: i.tmnCode, vnp_Amount: String(i.amountVnd * 100), vnp_CreateDate: vnpDate(i.createdAt), vnp_CurrCode: 'VND',
    vnp_IpAddr: i.ip, vnp_Locale: i.locale, vnp_OrderInfo: i.orderInfo, vnp_OrderType: i.orderType, vnp_ReturnUrl: i.returnUrl, vnp_ExpireDate: vnpDate(i.expiresAt), vnp_TxnRef: i.txnRef,
  };
  const data = signData(p);
  return `${i.baseUrl.replace(/\/+$/, '')}${i.payPath}?${data}&vnp_SecureHash=${hmac512(data, i.secret)}`;
}

/** IPN / return URL: chữ ký (vnp_SecureHash) khớp tham số còn lại? */
export function verifyQuery(p: Params, secret: string): boolean {
  const got = p.vnp_SecureHash;
  // Mẫu PHP / Node của VNPAY ký cả tham số rỗng, mẫu Java bỏ chúng: chấp nhận cả hai cách vì chỉ bên VNPAY biết mình ký kiểu nào.
  return !!got && (safeEqualHex(got, hmac512(signData(p), secret)) || safeEqualHex(got, hmac512(signData(p, true), secret)));
}

/** Kết quả thanh toán trong IPN / return / QueryDr: thành công khi vnp_ResponseCode = 00 và vnp_TransactionStatus (nếu có) = 00. */
export const isPaid = (p: Params) => p.vnp_ResponseCode === '00' && (p.vnp_TransactionStatus === undefined || p.vnp_TransactionStatus === '00');

// ---------- QueryDr / Refund (JSON, ký bằng chuỗi nối `|` theo thứ tự cố định) ----------

const join = (p: Params, keys: string[]) => keys.map((k) => p[k] ?? '').join('|');

const QUERY_REQ = ['vnp_RequestId', 'vnp_Version', 'vnp_Command', 'vnp_TmnCode', 'vnp_TxnRef', 'vnp_TransactionDate', 'vnp_CreateDate', 'vnp_IpAddr', 'vnp_OrderInfo'];
const QUERY_RES = ['vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode', 'vnp_TxnRef', 'vnp_Amount', 'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo', 'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo', 'vnp_PromotionCode', 'vnp_PromotionAmount'];
const REFUND_REQ = ['vnp_RequestId', 'vnp_Version', 'vnp_Command', 'vnp_TmnCode', 'vnp_TransactionType', 'vnp_TxnRef', 'vnp_Amount', 'vnp_TransactionNo', 'vnp_TransactionDate', 'vnp_CreateBy', 'vnp_CreateDate', 'vnp_IpAddr', 'vnp_OrderInfo'];
const REFUND_RES = ['vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode', 'vnp_TxnRef', 'vnp_Amount', 'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo', 'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo'];

export interface QueryInput { requestId: string; version: string; tmnCode: string; secret: string; txnRef: string; transactionDate: Date; ip: string; now: Date }
export function buildQueryBody(i: QueryInput): Params {
  const p: Params = {
    vnp_RequestId: i.requestId, vnp_Version: i.version, vnp_Command: 'querydr', vnp_TmnCode: i.tmnCode, vnp_TxnRef: i.txnRef, vnp_OrderInfo: `Tra cuu giao dich ${i.txnRef}`,
    vnp_TransactionDate: vnpDate(i.transactionDate), vnp_CreateDate: vnpDate(i.now), vnp_IpAddr: i.ip,
  };
  return { ...p, vnp_SecureHash: hmac512(join(p, QUERY_REQ), i.secret) };
}

export interface RefundInput extends QueryInput { amountVnd: number; transactionNo: string; createBy: string; reason: string }
/** Hoàn TOÀN BỘ (vnp_TransactionType = 02) về nguồn thanh toán gốc (R7). */
export function buildRefundBody(i: RefundInput): Params {
  const p: Params = {
    vnp_RequestId: i.requestId, vnp_Version: i.version, vnp_Command: 'refund', vnp_TmnCode: i.tmnCode, vnp_TransactionType: '02', vnp_TxnRef: i.txnRef, vnp_Amount: String(i.amountVnd * 100),
    vnp_OrderInfo: i.reason.slice(0, 200), vnp_TransactionNo: i.transactionNo, vnp_TransactionDate: vnpDate(i.transactionDate), vnp_CreateBy: i.createBy, vnp_CreateDate: vnpDate(i.now), vnp_IpAddr: i.ip,
  };
  return { ...p, vnp_SecureHash: hmac512(join(p, REFUND_REQ), i.secret) };
}

/** Phản hồi QueryDr / Refund có chữ ký hợp lệ không (chuỗi nối `|` theo thứ tự tài liệu). */
export function verifyApiResponse(kind: 'query' | 'refund', p: Params, secret: string): boolean {
  const got = p.vnp_SecureHash;
  return !!got && safeEqualHex(got, hmac512(join(p, kind === 'query' ? QUERY_RES : REFUND_RES), secret));
}
// Dùng cho test dựng phản hồi giả có chữ ký.
export const signApiResponse = (kind: 'query' | 'refund', p: Params, secret: string) => hmac512(join(p, kind === 'query' ? QUERY_RES : REFUND_RES), secret);
