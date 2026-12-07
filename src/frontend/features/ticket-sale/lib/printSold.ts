import { seatQrText, ticketApi } from '@/entities/ticket';
import type { BookingTrip, PayMethod, Ticket, TripSeat } from '@/entities/ticket';
import { printTickets, warmStationHotlines } from './print';
import type { TicketPrintRow } from './print';

/**
 * In vé VỪA BÁN kèm mã QR thật: chữ QR do backend ký (HMAC) nên phải đọc lại sơ đồ ghế của phơi sau khi bán rồi mới in.
 * `soldTicketId` = vé vừa bán của từng tờ (bán một phần thì là vé mới tách ra). Đọc sơ đồ lỗi thì vẫn in vé, ô QR để giữ chỗ — in lại từ
 * sơ đồ ghế sẽ có QR.
 */
export async function printSoldTickets(trip: BookingTrip, rows: Array<TicketPrintRow & { soldTicketId: number }>, method?: PayMethod): Promise<boolean> {
  await warmStationHotlines(); // nạp số tổng đài của trạm trước khi in
  let seats: TripSeat[] = [];
  let fresh: Ticket[] = [];
  try {
    const map = await ticketApi.getSeatMap(trip.id);
    seats = map.seats;
    fresh = map.tickets;
  } catch {
    /* in không có QR */
  }
  return printTickets(
    trip,
    rows.map(({ soldTicketId, ...r }) => ({
      ...r,
      // Vé truyền vào là bản TRƯỚC khi bán (chưa có người bán): lấy mã NV bán từ vé vừa đọc lại sau khi bán.
      ticket: { ...r.ticket, soldByCode: fresh.find((x) => x.id === soldTicketId)?.soldByCode || r.ticket.soldByCode },
      qrText: r.qrText ?? seatQrText(seats, r.seatCode, soldTicketId),
    })),
    method,
  );
}
