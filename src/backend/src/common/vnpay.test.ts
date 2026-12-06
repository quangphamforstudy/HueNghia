import { describe, expect, it } from 'vitest';
import { buildPayUrl, buildQueryBody, buildRefundBody, hmac512, isPaid, parseVnpDate, signApiResponse, signData, verifyApiResponse, verifyQuery, vnpDate, type Params } from './vnpay';

const SECRET = 'test-secret';
const T0 = new Date('2026-12-03T03:04:05Z'); // 10:04:05 giờ VN

describe('vnpay', () => {
  it('ngày theo giờ Việt Nam và đọc lại được', () => {
    expect(vnpDate(T0)).toBe('20261203100405');
    expect(parseVnpDate('20261203100405')?.toISOString()).toBe(T0.toISOString());
    expect(parseVnpDate('2026-12-03')).toBeNull();
  });

  it('chuỗi ký sắp theo tên, bỏ chữ ký và giá trị rỗng, khoảng trắng thành +', () => {
    expect(signData({ vnp_B: 'b c', vnp_A: '1', vnp_Empty: '', vnp_SecureHash: 'x' })).toBe('vnp_A=1&vnp_B=b+c');
  });

  it('URL thanh toán: số tiền × 100, chữ ký kiểm lại được, sửa tham số thì hỏng', () => {
    const url = new URL(buildPayUrl({
      baseUrl: 'https://sandbox.vnpayment.vn/', payPath: '/paymentv2/vpcpay.html', tmnCode: 'TMN', secret: SECRET, version: '2.1.0', locale: 'vn', orderType: 'other',
      txnRef: 'ABC123T1', amountVnd: 350_000, orderInfo: 'Thanh toan don ABC123', returnUrl: 'https://x.vn/api/payments/vnpay/return', ip: '1.2.3.4', createdAt: T0, expiresAt: new Date(T0.getTime() + 900_000),
    }));
    const p: Params = Object.fromEntries(url.searchParams);
    expect(url.origin + url.pathname).toBe('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html');
    expect(p.vnp_Amount).toBe('35000000');
    expect(p.vnp_ExpireDate).toBe('20261203101905');
    expect(verifyQuery(p, SECRET)).toBe(true);
    expect(verifyQuery(p, 'khac')).toBe(false);
    expect(verifyQuery({ ...p, vnp_Amount: '1' }, SECRET)).toBe(false);
    expect(verifyQuery({ vnp_TxnRef: 'x' }, SECRET)).toBe(false);
    // Chữ ký tính cả tham số rỗng (kiểu mẫu PHP / Node) vẫn được chấp nhận.
    const q: Params = { vnp_TxnRef: 'x', vnp_CardType: '' };
    expect(verifyQuery({ ...q, vnp_SecureHash: hmac512(signData(q, true), SECRET) }, SECRET)).toBe(true);
    expect(verifyQuery({ ...q, vnp_SecureHash: hmac512(signData(q), SECRET) }, SECRET)).toBe(true);
  });

  it('IPN: chữ ký đúng và kết quả thanh toán', () => {
    const p: Params = { vnp_TxnRef: 'ABC', vnp_Amount: '100', vnp_ResponseCode: '00', vnp_TransactionStatus: '00', vnp_TransactionNo: '14' };
    const signed = { ...p, vnp_SecureHash: hmac512(signData(p), SECRET), vnp_SecureHashType: 'HmacSHA512' };
    expect(verifyQuery(signed, SECRET)).toBe(true); // vnp_SecureHashType không nằm trong chuỗi ký
    expect(isPaid(p)).toBe(true);
    expect(isPaid({ ...p, vnp_ResponseCode: '24' })).toBe(false);
    expect(isPaid({ ...p, vnp_TransactionStatus: '02' })).toBe(false);
  });

  it('QueryDr / Refund: body có chữ ký, phản hồi giả ký được và kiểm được', () => {
    const base = { requestId: 'r1', version: '2.1.0', tmnCode: 'TMN', secret: SECRET, txnRef: 'ABC', transactionDate: T0, ip: '1.2.3.4', now: T0 };
    expect(buildQueryBody(base).vnp_SecureHash).toHaveLength(128);
    const r = buildRefundBody({ ...base, amountVnd: 10_000, transactionNo: '99', createBy: 'system', reason: 'Thu muon' });
    expect(r.vnp_TransactionType).toBe('02');
    expect(r.vnp_Amount).toBe('1000000');
    const res: Params = { vnp_ResponseId: 'x', vnp_Command: 'refund', vnp_ResponseCode: '00', vnp_Message: 'ok', vnp_TmnCode: 'TMN', vnp_TxnRef: 'ABC', vnp_Amount: '1000000', vnp_TransactionNo: '99' };
    const signed = { ...res, vnp_SecureHash: signApiResponse('refund', res, SECRET) };
    expect(verifyApiResponse('refund', signed, SECRET)).toBe(true);
    expect(verifyApiResponse('refund', { ...signed, vnp_ResponseCode: '99' }, SECRET)).toBe(false);
  });
});
