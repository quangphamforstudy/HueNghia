// Điền trip_seats.qr_text cho mọi ghế đang giữ vé còn NULL (vé tạo trước khi có QR). Cần `npx nest build` trước (dùng dist/common/ticket-qr.js).
// Chạy: node scripts/backfill-qr.mjs   (DATABASE_URL lấy từ .env). Chạy lại an toàn: chỉ đụng dòng NULL; --all để tính lại tất cả.
import 'dotenv/config';
import pg from 'pg';
import { buildQr } from '../dist/common/ticket-qr.js';

const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('schema');
const db = new pg.Client({ connectionString: url.toString() });
await db.connect();
const all = process.argv.includes('--all');
const { rows } = await db.query(`
  SELECT s.id, s.seat_code, t.ticket_no, t.customer_name, t.phone, t.first_stop, t.last_stop, t.guest_type, t.pickup_address, t.dropoff_address, t.has_luggage, t.luggage_note, t.unit_price,
         to_char(tr.trip_date, 'YYYY-MM-DD') AS date, to_char(tr.departure_time, 'HH24:MI') AS time, COALESCE(r.label, tr.name) AS route, v.plate
  FROM trip_seats s JOIN tickets t ON t.id = s.ticket_id JOIN trips tr ON tr.id = s.trip_id
  LEFT JOIN routes r ON r.id = tr.route_id LEFT JOIN vehicles v ON v.id = tr.vehicle_id
  WHERE s.ticket_id IS NOT NULL ${all ? '' : 'AND s.qr_text IS NULL'}`);
let done = 0, skipped = 0;
for (const x of rows) {
  const qr = buildQr({
    ticketNo: x.ticket_no, seat: x.seat_code, name: x.customer_name, phone: x.phone, route: x.route, date: x.date, time: x.time, plate: x.plate, firstStop: x.first_stop, lastStop: x.last_stop,
    guestType: x.guest_type, pickupAddress: x.pickup_address, dropoffAddress: x.dropoff_address, luggage: x.has_luggage ? (x.luggage_note?.trim() || 'Có') : null, unitPrice: x.unit_price,
  });
  try {
    await db.query('UPDATE trip_seats SET qr_text = $1 WHERE id = $2', [qr, x.id]);
    done++;
  } catch (e) {
    if (e.code !== '23514') throw e; // phơi đã khởi hành bị trigger khóa: bỏ qua (seat-map vẫn tính QR khi đọc)
    skipped++;
  }
}
console.log(`Đã điền QR cho ${done} ghế, bỏ qua ${skipped} ghế của phơi đã khởi hành (seat-map vẫn trả QR tính lúc đọc).`);
await db.end();
