// Public API của feature "ticket-sale" (đặt / bán vé): modal Đặt lại vé (trang Lịch sử), modal cọc / thanh toán và in vé / in danh sách
// (dùng chung trang Quản lý vé, Lịch sử, Trung chuyển).
export type { BookingPerms } from './model/types';
export { DepositModal, parseMoney, PayMethodToggle, SellPaymentModal } from './ui/MoneyModals';
export { RebookModal } from './ui/RebookModal';
export { maskPhone, printRoadsideTickets, printTable, printTickets, printTransshipTickets, roadsideSheetOf } from './lib/print';
export type { RoadsideTicketSheet, TicketPrintRow } from './lib/print';
export { printSoldTickets } from './lib/printSold';
