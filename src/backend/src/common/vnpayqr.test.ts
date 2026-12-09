import { describe, expect, it } from 'vitest';
import { buildCheckTransBody, buildCreateQrBody, buildRefundBody, checkDate, md5, notifyChecksum, parsePayDate, qrExpDate, refundDate, safeEqualHex, verifyCheckTransResponse, verifyCreateQrResponse, verifyNotify, verifyRefundResponse } from './vnpayqr';

const T0 = new Date('2026-12-09T11:30:00Z'); // 18:30 giờ VN

describe('vnpayqr', () => {
  it('định dạng ngày theo giờ Việt Nam và đọc lại được', () => {
    expect(qrExpDate(T0)).toBe('2612091830');
    expect(checkDate(T0)).toBe('09/12/2026');
    expect(refundDate(T0)).toBe('20261209183000');
    expect(parsePayDate('20261209183000')?.toISOString()).toBe(T0.toISOString());
    expect(parsePayDate('09/12/2026 18:30:00')?.toISOString()).toBe(T0.toISOString());
    expect(parsePayDate('2026-12-09')).toBeNull();
  });

  it('so sánh hex không phân biệt hoa thường', () => {
    expect(safeEqualHex('abCD', 'ABcd')).toBe(true);
    expect(safeEqualHex('abCD', 'abCE')).toBe(false);
    expect(safeEqualHex('ab', 'abc')).toBe(false);
  });

  it('CreateQRCode: checksum đúng công thức, trường rỗng giữ vị trí', () => {
    const b = buildCreateQrBody({ appId: 'MERCHANT', secret: 'k', merchantName: 'HUE NGHIA', merchantCode: '1600609444', terminalId: 'HNGTE111', merchantType: '4789', masterMerCode: 'A000000775', billNumber: 'ABC', amountVnd: 100000, expiresAt: T0 });
    expect(b.checksum).toBe(md5('MERCHANT|HUE NGHIA|03|VN|A000000775|4789|1600609444|HNGTE111|03|||100000||704|2612091830|k'));
    expect(b.billNumber).toBe('ABC');
  });

  it('CreateQRCode: kiểm chữ ký phản hồi thật của sandbox VNPAY (09/12/2026)', () => {
    const j = { code: '00', message: 'Success', url: null, checksum: '4589A9E2199D5727C5549EC13D211DBA', data: '00020101021226280010A0000007750110160060944452044789530370454061000005802VN5909HUE NGHIA6005HANOI62420114TESTQR960030920308HNGTE1110708HNGTE1116304037E' };
    expect(verifyCreateQrResponse(j, 'vnpay@MERCHANT')).toBe(true);
    expect(verifyCreateQrResponse(j, 'sai')).toBe(false);
  });

  it('thông báo thanh toán: ký / kiểm bằng secretKey của Merchant', () => {
    const body = { code: '00', msgType: '1', txnId: '50141', qrTrace: '000098469', bankCode: 'VIETCOMBANK', mobile: '0989511021', accountNo: '', amount: '1000000', payDate: '20180807164732', merchantCode: '0311609355' };
    const checksum = notifyChecksum(body, 'mk');
    expect(checksum).toBe(md5('00|1|50141|000098469|VIETCOMBANK|0989511021||1000000|20180807164732|0311609355|mk'));
    expect(verifyNotify({ ...body, checksum: checksum.toLowerCase() }, 'mk')).toBe(true);
    expect(verifyNotify({ ...body, amount: '1', checksum }, 'mk')).toBe(false);
    expect(verifyNotify(body, 'mk')).toBe(false);
  });

  it('CheckTrans: body + kiểm chữ ký phản hồi', () => {
    const b = buildCheckTransBody({ secret: 's', merchantCode: 'M', terminalId: 'T', txnId: 'X', payDate: T0 });
    expect(b).toMatchObject({ merchantCode: 'M', terminalID: 'T', txnId: 'X', payDate: '09/12/2026' });
    expect(b.checkSum).toBe(md5('09/12/2026|X|M|T|s').toLowerCase());
    const r = { masterMerchantCode: 'A', merchantCode: 'M', terminalID: 'T', txnId: 'X', payDate: '09/12/2026 18:30:00', bankCode: 'VCB', qrTrace: '1', debitAmount: '100', realAmount: '100' };
    expect(verifyCheckTransResponse({ ...r, checkSum: md5('A|M|T|X|09/12/2026 18:30:00|VCB|1|100|100|s') }, 's')).toBe(true);
    expect(verifyCheckTransResponse({ ...r, checkSum: 'x' }, 's')).toBe(false);
  });

  it('Refund: checksum nối liền, secretKey ở đầu; phản hồi nhận cả code/message lẫn resCode/resDesc', () => {
    const b = buildRefundBody({ secret: 'r', merchantCode: 'M', qrTrace: 'Q', payTxnId: 'P', refundTxnId: 'R1', typeRefund: '1', amountVnd: 5000, payDate: T0 });
    expect(b.checkSum).toBe(md5('rMQPR115000' + '20261209183000').toLowerCase());
    expect(b.amount).toBe('5000');
    const sum = md5('00' + 'Refund Success.' + '000000521' + '20170505093009');
    expect(verifyRefundResponse({ code: '00', message: 'Refund Success.', qrTraceRefund: '000000521', refundDate: '20170505093009', checkSum: sum })).toBe(true);
    expect(verifyRefundResponse({ resCode: '00', resDesc: 'Refund Success.', qrTraceRefund: '000000521', refundDate: '20170505093009', checkSum: sum })).toBe(true);
    expect(verifyRefundResponse({ code: '00', message: 'x', qrTraceRefund: '000000521', refundDate: '20170505093009', checkSum: sum })).toBe(false);
  });
});
