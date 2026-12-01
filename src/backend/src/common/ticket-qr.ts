// QR của tờ vé (ERD_DatVe B31): chữ gồm các thông tin in trên vé xe, kèm chữ ký HMAC để máy quét biết là vé thật.
// Dạng: `HN1|<JSON gọn>|<16 ký tự hex>`. JSON chỉ có khóa khác rỗng. Chữ ký = HMAC-SHA256(secret, "HN1|<JSON>") cắt 16 hex.
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface QrTicket {
  ticketNo: string;
  seat: string;
  name: string | null;
  /** SĐT thật; QR chỉ chứa bản che (cùng quy tắc tờ vé in: 3 số đầu + **** + 3 số cuối). */
  phone: string | null;
  route: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time: string;
  plate: string | null;
  firstStop: string;
  lastStop: string;
  guestType: string;
  pickupAddress: string | null;
  dropoffAddress: string | null;
  luggage: string | null;
  unitPrice: number;
}

export const QR_PREFIX = 'HN1';
// ponytail: secret dev mặc định, bắt buộc đặt QR_SECRET ở production
const secret = () => process.env.QR_SECRET || 'huenghia-dev-qr-secret';

export const maskPhone = (p: string) => {
  const v = p.trim();
  return v.length <= 6 ? v : `${v.slice(0, 3)}****${v.slice(-3)}`;
};

const KEYS = { ticketNo: 't', seat: 's', name: 'n', phone: 'p', route: 'r', date: 'd', time: 'h', plate: 'b', firstStop: 'f', lastStop: 'l', guestType: 'g', pickupAddress: 'pa', dropoffAddress: 'da', luggage: 'lg', unitPrice: 'u' } as const;

const sign = (body: string) => createHmac('sha256', secret()).update(body).digest('hex').slice(0, 16);

/** Chữ của mã QR cho MỘT ghế của vé. Địa chỉ đón / trả chỉ có với khách Trung chuyển (như tờ vé in). */
export function buildQr(t: QrTicket): string {
  const tc = t.guestType === 'Trung chuyển';
  const v: Record<string, string | number> = {};
  const put = (k: keyof QrTicket, x: string | number | null | undefined) => {
    if (x !== null && x !== undefined && String(x).trim() !== '') v[KEYS[k]] = typeof x === 'number' ? x : x.trim();
  };
  put('ticketNo', t.ticketNo); put('seat', t.seat); put('name', t.name); put('phone', t.phone ? maskPhone(t.phone) : null); put('route', t.route); put('date', t.date); put('time', t.time);
  put('plate', t.plate); put('firstStop', t.firstStop); put('lastStop', t.lastStop); put('guestType', t.guestType);
  if (tc) { put('pickupAddress', t.pickupAddress); put('dropoffAddress', t.dropoffAddress); }
  put('luggage', t.luggage); put('unitPrice', t.unitPrice);
  const body = `${QR_PREFIX}|${JSON.stringify(v)}`;
  return `${body}|${sign(body)}`;
}

/** Đọc ngược + kiểm chữ ký; sai định dạng / sai chữ ký → null. SĐT trả về là bản đã che. */
export function parseQr(text: string): Partial<Record<keyof QrTicket, string | number>> | null {
  if (typeof text !== 'string' || text.length > 4000) return null;
  const cut = text.lastIndexOf('|');
  if (cut < 0 || !text.startsWith(`${QR_PREFIX}|`)) return null;
  const body = text.slice(0, cut);
  const a = Buffer.from(text.slice(cut + 1));
  const b = Buffer.from(sign(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let raw: Record<string, string | number>;
  try {
    raw = JSON.parse(body.slice(QR_PREFIX.length + 1));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const out: Partial<Record<keyof QrTicket, string | number>> = {};
  for (const [name, k] of Object.entries(KEYS)) if (raw[k] !== undefined) out[name as keyof QrTicket] = raw[k];
  return out.ticketNo && out.seat ? out : null;
}
