import { seatQrText, ticketApi } from '@/entities/ticket';
import type { BookingTrip, PayMethod, TripSeat } from '@/entities/ticket';
import { printTickets } from './print';
import type { TicketPrintRow } from './print';

/**
 * In vé VỪA BÁN kèm mã QR thật: chữ QR do backend ký (HMAC) nên phải đọc lại sơ đồ ghế của phơi sau khi bán rồi mới in.
 * `soldTicketId` = vé vừa bán của từng tờ (bán một phần thì là vé mới tách ra). Đọc sơ đồ lỗi thì vẫn in vé, ô QR để giữ chỗ — in lại từ
 * sơ đồ ghế sẽ có QR.
 */
export async function printSoldTickets(trip: BookingTrip, rows: Array<TicketPrintRow & { soldTicketId: number }>, method?: PayMethod): Promise<boolean> {
  let seats: TripSeat[] = [];
  try {
    seats = (await ticketApi.getSeatMap(trip.id)).seats;
  } catch {
    /* in không có QR */
  }
  return printTickets(
    trip,
    rows.map(({ soldTicketId, ...r }) => ({ ...r, qrText: r.qrText ?? seatQrText(seats, r.seatCode, soldTicketId) })),
    method,
  );
}
