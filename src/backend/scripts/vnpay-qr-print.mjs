// In QR VNPAY-QR (sandbox) để quét thử bằng app ví test của VNPAY, rồi hỏi CheckTrans cho tới khi thấy đã trả.
// Không đụng DB, không cần API chạy: gọi thẳng CreateQRCode của VNPAY bằng khóa trong .env (VNPAYQR_SANDBOX_*).
//   npm run build            (cần dist/ để dùng chung công thức checksum với API)
//   node scripts/vnpay-qr-print.mjs [số tiền VND, mặc định 10000]
// Mở trang HTML có QR trong trình duyệt; quét bằng app test, nhập OTP 123456; script báo "ĐÃ THANH TOÁN" khi CheckTrans thấy giao dịch.
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const qrcode = createRequire(join(root, '..', 'frontend', 'package.json'))('qrcode-generator'); // thư viện có sẵn ở frontend, không thêm phụ thuộc cho backend
const qr = await import(pathToFileURL(join(root, 'dist', 'common', 'vnpayqr.js')).href);

const env = Object.fromEntries(readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
const E = (k) => process.env[`VNPAYQR_SANDBOX_${k}`] ?? env[`VNPAYQR_SANDBOX_${k}`];
const BASE = 'https://doitac-tran.vnpaytest.vn';
const MERCHANT = '1600609444', TERMINAL = 'HNGTE111';
const amount = Number(process.argv[2] ?? 10000);
if (!E('APP_ID') || !E('CREATE_SECRET') || !E('CHECK_SECRET')) { console.log('Thiếu VNPAYQR_SANDBOX_APP_ID / CREATE_SECRET / CHECK_SECRET trong .env'); process.exit(1); }
if (!Number.isInteger(amount) || amount < 1000) { console.log('Số tiền phải là số nguyên ≥ 1000'); process.exit(1); }

const bill = `QRT${Date.now().toString().slice(-9)}`; // ≤ 20 ký tự, duy nhất mỗi lần chạy
const expiresAt = new Date(Date.now() + 15 * 60_000);
const body = qr.buildCreateQrBody({ appId: E('APP_ID'), secret: E('CREATE_SECRET'), merchantName: 'HUE NGHIA', merchantCode: MERCHANT, terminalId: TERMINAL, merchantType: '4789', masterMerCode: 'A000000775', billNumber: bill, amountVnd: amount, expiresAt });
const r = await fetch(`${BASE}/QRCreateAPIRestV2/rest/CreateQrcodeApi/createQrcode`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
const j = await r.json();
if (j.code !== '00' || !j.data) { console.log('VNPAY từ chối tạo QR:', j.code, j.message); process.exit(1); }
if (!qr.verifyCreateQrResponse(j, E('CREATE_SECRET'))) console.log('CẢNH BÁO: checksum phản hồi không khớp');

const q = qrcode(0, 'M'); q.addData(j.data); q.make();
const svg = q.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
const file = join(tmpdir(), `vnpay-qr-${bill}.html`);
writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>QR ${bill}</title><body style="font-family:sans-serif;text-align:center;padding:24px"><h2>HUE NGHIA · VNPAY-QR (sandbox)</h2><div style="width:360px;margin:auto">${svg}</div><p><b>${amount.toLocaleString('vi-VN')} đ</b><br>Mã hóa đơn: ${bill}<br>Hạn: 15 phút</p><p style="color:#666">Quét bằng app ví test của VNPAY, OTP 123456</p></body>`);
console.log(`QR tạo xong. Hóa đơn ${bill}, ${amount} đ, hạn 15 phút.\nFile: ${file}`);
try { execSync(`start "" "${file}"`, { shell: 'cmd.exe', stdio: 'ignore' }); } catch { console.log('Tự mở file trên bằng trình duyệt.'); }

console.log('Đang chờ thanh toán (hỏi CheckTrans mỗi 5 giây, tối đa 15 phút)… Ctrl+C để dừng.');
const until = Date.now() + 15 * 60_000;
while (Date.now() < until) {
  await new Promise((ok) => setTimeout(ok, 5000));
  const cb = qr.buildCheckTransBody({ secret: E('CHECK_SECRET'), merchantCode: MERCHANT, terminalId: TERMINAL, txnId: bill, payDate: new Date() });
  const c = await fetch(`${BASE}/CheckTransaction/rest/api/CheckTrans`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cb), signal: AbortSignal.timeout(20_000) }).then((x) => x.json()).catch((e) => ({ code: 'NET', message: e.message }));
  if (c.code === '00') {
    console.log(`\nĐÃ THANH TOÁN: ${c.debitAmount} đ, ngân hàng ${c.bankCode}, qrTrace ${c.qrTrace}, lúc ${c.payDate}`);
    console.log(`Checksum phản hồi CheckTrans: ${qr.verifyCheckTransResponse(c, E('CHECK_SECRET')) ? 'KHỚP' : 'KHÔNG KHỚP'}`);
    process.exit(0);
  }
  process.stdout.write(c.code === '01' ? '.' : `[${c.code}]`);
}
console.log('\nHết hạn chờ, chưa thấy giao dịch.');
