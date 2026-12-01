// Đồng bộ chặng trung chuyển với vé (ERD_Trungchuyen TC-7, TC-11, B11 ĐỒNG BỘ, B28 (d)(g)). modules/booking.ts gọi các hàm này trong CÙNG giao dịch
// bán / chuyển / hủy vé, modules/transship.ts gọi settleShuttle sau khi gán tài xế. Thay cho trigger DB fn_settle_pickup_done của ERD.
import type { Db } from '../prisma.service';
import { invalid } from './api-error';
import { phoneExtraError, settleLeg } from './transship-rules';
import type { Leg, LegStatus } from './transship-rules';

/** Tính lại trạng thái các chặng của vé theo tài xế + trạng thái vé (chỉ cập nhật dòng ĐÃ CÓ, không tạo dòng mới). */
export async function settleShuttle(tx: Db, ticketId: bigint) {
  const t = await tx.ticket.findUnique({ where: { id: ticketId }, select: { status: true } });
  if (!t) return;
  const now = new Date();
  for (const row of await tx.shuttleAssignment.findMany({ where: { ticket_id: ticketId } })) {
    const s = settleLeg(row.leg as Leg, { ...row, status: row.status as LegStatus }, t.status === 'sold', now);
    if (s.status !== row.status || s.started_at?.getTime() !== row.started_at?.getTime() || s.completed_at?.getTime() !== row.completed_at?.getTime()) {
      await tx.shuttleAssignment.update({ where: { id: row.id }, data: { ...s, updated_at: now } });
    }
  }
}

/**
 * TC-21 c: vé đã có tài xế ở một chặng thì KHÔNG đổi SĐT chính, KHÔNG sửa / xóa SĐT phụ đã có (chỉ thêm số mới) — SĐT là khóa tìm khách,
 * gắn ghi chú và thông báo. Thay trigger BEFORE UPDATE OF phone, phone_extra của ERD; booking.ts gọi trước khi sửa vé hold.
 */
export async function assertShuttlePhoneLocked(tx: Db, t: { id: bigint; phone: string | null; phone_extra: string[] }, next: { phone: string | null; phone_extra: string[] }) {
  if (next.phone === t.phone && phoneExtraError(t.phone_extra, next.phone_extra) === null) return;
  if (await tx.shuttleAssignment.count({ where: { ticket_id: t.id, driver_id: { not: null } } })) {
    throw invalid('SHUTTLE_PHONE_LOCKED', 'Vé trung chuyển đã có tài xế: không đổi được SĐT chính, chỉ được thêm SĐT phụ mới.');
  }
}

/** Vé `from` chuyển hết ghế sang vé mới `to`: dòng chặng và khách Rước liền đi theo vé mới, giữ completed_at (TC-19, B28 d). */
export async function shuttleOnTransfer(tx: Db, from: bigint, to: bigint) {
  await tx.shuttleAssignment.updateMany({ where: { ticket_id: from }, data: { ticket_id: to } });
  await tx.pickupRequest.updateMany({ where: { ticket_id: from }, data: { ticket_id: to } });
  await settleShuttle(tx, to);
}

/** C20: vé mới `to` cùng khách với `from` (mỗi ghế một vé): chép các dòng chặng (tài xế, xe, trạng thái, ghi chú; KHÔNG chép giờ in vì vé mới chưa in). */
export async function cloneShuttleLegs(tx: Db, from: bigint, to: bigint, userId: string) {
  for (const r of await tx.shuttleAssignment.findMany({ where: { ticket_id: from }, orderBy: { id: 'asc' } })) {
    await tx.shuttleAssignment.create({
      data: { ticket_id: to, leg: r.leg, driver_id: r.driver_id, vehicle_id: r.vehicle_id, status: r.status, started_at: r.started_at, completed_at: r.completed_at, driver_note: r.driver_note, office_note: r.office_note, updated_by: userId },
    });
  }
  await settleShuttle(tx, to);
}

/**
 * Vé bị hủy hết ghế (TC-7): vé của khách Rước liền thì khách về hàng chờ; chặng đón về khách chờ, chưa "Đã đón" thì bỏ tài xế / xe / started_at
 * và về Chờ điều phối (đã "Đã đón" thì giữ); chặng trả ở lại vé đã hủy làm lịch sử. Vé trung chuyển thường giữ nguyên (nhãn "Vé đã hủy", TC-16 b).
 */
export async function shuttleOnCancelAll(tx: Db, ticketId: bigint) {
  const pr = await tx.pickupRequest.findUnique({ where: { ticket_id: ticketId }, select: { id: true } });
  if (!pr) return;
  // C20: khách Rước liền có nhiều vé (mỗi ghế một vé cùng nhóm): còn vé cùng nhóm đang hiệu lực thì khách vẫn đi, trỏ khách sang vé đó, KHÔNG về hàng chờ.
  const self = await tx.ticket.findUnique({ where: { id: ticketId }, select: { group_ticket_id: true } });
  const mate = self?.group_ticket_id == null ? null : await tx.ticket.findFirst({ where: { group_ticket_id: self.group_ticket_id, id: { not: ticketId }, status: { in: ['hold', 'sold'] } }, orderBy: { id: 'asc' }, select: { id: true } });
  if (mate) {
    await tx.pickupRequest.update({ where: { id: pr.id }, data: { ticket_id: mate.id } });
    return;
  }
  await tx.pickupRequest.update({ where: { id: pr.id }, data: { ticket_id: null } });
  const row = await tx.shuttleAssignment.findFirst({ where: { ticket_id: ticketId, leg: 'pickup' } });
  if (!row) return;
  const reset = row.status === 'done' ? {} : { driver_id: null, vehicle_id: null, started_at: null, status: 'waiting' };
  await tx.shuttleAssignment.update({ where: { id: row.id }, data: { ticket_id: null, pickup_request_id: pr.id, updated_at: new Date(), ...reset } });
}
