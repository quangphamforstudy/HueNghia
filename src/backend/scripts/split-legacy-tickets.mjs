// C23 (BACKEND_TODO): tách vé CŨ nhiều ghế (tạo trước C16) còn hiệu lực (hold / sold) thành MỖI GHẾ MỘT VÉ cùng group_ticket_id.
//  - vé gốc giữ ghế đầu (theo thứ tự trip_seats.id), mỗi ghế còn lại thành vé mới sao chép thông tin khách / chặng / giá / đại lý, cùng trạng thái;
//  - tiền đã thu / cọc chia đều theo ghế bằng cặp transfer_out / transfer_in (phần dư ở vé gốc, dùng lại movePair + moveShare như tách vé B21);
//  - chặng trung chuyển (tài xế, xe, giờ in) chép sang vé mới; giờ lên xe của ghế giữ nguyên; ghi bản chụp lịch sử event 'migrated' cho từng vé.
// MẶC ĐỊNH CHỈ XEM TRƯỚC (dry-run). Thêm --apply mới ghi. Ghi theo từng vé, mỗi vé một giao dịch: lỗi một vé không làm hỏng các vé khác.
// Dùng dist đã build (npm run build). DB lấy từ DATABASE_URL (.env nếu không đặt) — LUÔN sao lưu / thử trên DB test trước khi --apply ở DB thật.
//   node scripts/split-legacy-tickets.mjs            # xem trước
//   node scripts/split-legacy-tickets.mjs --apply    # thực hiện
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');
const core = require('../dist/common/ticket-core.js');
const shuttle = require('../dist/common/shuttle-core.js');
const rules = require('../dist/common/booking-rules.js');

const apply = process.argv.includes('--apply');
const db = new PrismaClient();
const [{ d }] = await db.$queryRaw`SELECT current_database() AS d`;
console.log(`${apply ? 'THỰC HIỆN' : 'XEM TRƯỚC (dry-run)'} trên DB "${d}"`);

const legacy = await db.$queryRaw`
  SELECT t.id::int AS id, t.ticket_no, t.status, (SELECT count(*) FROM trip_seats s WHERE s.ticket_id = t.id)::int AS seats
  FROM tickets t WHERE t.status IN ('hold', 'sold') AND (SELECT count(*) FROM trip_seats s WHERE s.ticket_id = t.id) > 1 ORDER BY t.id`;
console.log(`Vé cũ nhiều ghế còn hiệu lực: ${legacy.length}, sẽ thành ${legacy.reduce((s, t) => s + t.seats, 0)} vé (mỗi ghế một vé).`);
for (const t of legacy) console.log(`  ${t.ticket_no} (${t.status}) ${t.seats} ghế`);
if (!apply) { console.log('Chưa ghi gì. Thêm --apply để thực hiện.'); await db.$disconnect(); process.exit(0); }

// Đối chiếu an toàn: tổng tiền ròng (thu + cọc + nhận chuyển − hoàn − chuyển đi) và số ghế đang có vé PHẢI giống hệt sau khi tách.
const checksum = async () => {
  const [m] = await db.$queryRaw`SELECT COALESCE(SUM(CASE WHEN kind IN ('deposit', 'payment', 'transfer_in') THEN amount ELSE -amount END), 0)::bigint AS net FROM ticket_payments`;
  const [s] = await db.$queryRaw`SELECT count(*)::int AS seats FROM trip_seats WHERE ticket_id IS NOT NULL`;
  return { net: String(m.net), seats: s.seats };
};
const before = await checksum();

let done = 0, failed = 0;
for (const row of legacy) {
  try {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tickets WHERE id = ${BigInt(row.id)} FOR UPDATE`;
      const t = await tx.ticket.findUniqueOrThrow({ where: { id: BigInt(row.id) } });
      if (t.status !== 'hold' && t.status !== 'sold') return;
      const seats = await tx.tripSeat.findMany({ where: { ticket_id: t.id }, orderBy: { id: 'asc' } });
      if (seats.length < 2) return;
      const a = { ctx: null, userId: t.sold_by, stationId: t.selling_station_id ?? t.booked_station_id };
      const head = t.group_ticket_id ?? t.id;
      if (t.group_ticket_id == null) await tx.ticket.update({ where: { id: t.id }, data: { group_ticket_id: t.id } });
      const legs = await tx.shuttleAssignment.findMany({ where: { ticket_id: t.id } });
      const made = [];
      let remain = seats.length;
      for (const seat of seats.slice(1)) {
        const { id: _i, ticket_no: _n, created_at: _c, updated_at: _u, transferred_from_ticket_id: _t, restored_from_cancellation_id: _r, pax_order: _p, ...rest } = t;
        const nt = await tx.ticket.create({ data: { ...rest, group_ticket_id: head, ticket_no: await core.nextTicketNo(tx) } });
        // trigger trip_seats_clear_boarded xóa giờ lên xe khi đổi ticket_id: lưu rồi trả lại.
        await tx.tripSeat.update({ where: { id: seat.id }, data: { ticket_id: nt.id, qr_text: null } });
        if (seat.boarded_at) await tx.tripSeat.update({ where: { id: seat.id }, data: { boarded_at: seat.boarded_at, boarded_by: seat.boarded_by, boarded_manual: seat.boarded_manual } });
        const pays = await tx.ticketPayment.findMany({ where: { ticket_id: t.id }, orderBy: { id: 'asc' } });
        const share = rules.moveShare(t.status, pays, 1, remain);
        await core.movePair(tx, a, t.id, nt.id, share, null);
        remain -= 1;
        if (legs.length) {
          await shuttle.cloneShuttleLegs(tx, t.id, nt.id, a.userId);
          for (const l of legs.filter((x) => x.ticket_printed_at)) await tx.shuttleAssignment.updateMany({ where: { ticket_id: nt.id, leg: l.leg }, data: { ticket_printed_at: l.ticket_printed_at } });
        }
        made.push(nt);
      }
      for (const nt of made) await core.snapshotTicket(tx, a, nt.id, 'migrated');
      await core.snapshotTicket(tx, a, t.id, 'migrated');
    }, { timeout: 60_000 });
    done++;
  } catch (e) {
    failed++;
    console.log(`LỖI ${row.ticket_no}: ${e.message?.split('\n').pop()}`);
  }
}
console.log(`Xong: tách ${done} vé, lỗi ${failed}.`);
const after = await checksum();
const same = before.net === after.net && before.seats === after.seats;
console.log(`Đối chiếu: tiền ròng ${before.net} → ${after.net}, ghế có vé ${before.seats} → ${after.seats}: ${same ? 'KHỚP' : 'LỆCH — DỪNG, khôi phục từ bản sao lưu và báo lại'}`);
await db.$disconnect();
process.exit(!same ? 2 : failed ? 1 : 0);
