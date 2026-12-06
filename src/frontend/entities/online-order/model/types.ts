/** Đơn thanh toán online (ERD_ThanhToanOnline: payment_order + payment_transaction + payment_refund) — Admin xem, KHÔNG sửa. Thời điểm là epoch ms. */

export const ORDER_STATUSES = ['awaiting_payment', 'paid', 'expired', 'cancelled', 'needs_refund', 'refunded'] as const;
export type OnlineOrderStatus = (typeof ORDER_STATUSES)[number];

/** Một dòng ở danh sách đơn. */
export interface OnlineOrder {
  id: number;
  orderCode: string;
  status: OnlineOrderStatus;
  totalAmount: number;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  tripId: number;
  tripName: string;
  /** YYYY-MM-DD */
  departDate: string;
  /** HH:MM */
  departTime: string;
  ticketCount: number;
  createdAt: number | null;
  paidAt: number | null;
  closedAt: number | null;
  cancelReason: string;
  /** Hạn giữ chỗ sớm nhất của vé còn hold; null khi đơn đã đóng. */
  holdExpiresAt: number | null;
}

export interface OnlineOrderFilters {
  /** '' = mọi trạng thái. */
  status: OnlineOrderStatus | '';
  q: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
}

export interface OrderTicket {
  ticketId: number;
  ticketNo: string;
  status: string;
  unitPrice: number;
  seatCodes: string[];
  holdExpiresAt: number | null;
  pickupName: string;
  dropoffName: string;
}

export interface OrderRefund {
  id: number;
  amount: number;
  status: string;
  origin: string;
  reason: string;
  failureMessage: string;
  requestedAt: number | null;
  completedAt: number | null;
}

/** Một lần thử thanh toán (một lần chuyển khách sang cổng). */
export interface OrderTransaction {
  id: number;
  merchantRef: string;
  providerTransNo: string;
  amount: number;
  status: string;
  /** applied_to_order | duplicate_payment | late_payment; '' khi chưa có tiền về. */
  disposition: string;
  payChannel: string;
  expiresAt: number | null;
  failureCode: string;
  failureMessage: string;
  returnSeenAt: number | null;
  lastPolledAt: number | null;
  createdAt: number | null;
  confirmedAt: number | null;
  refund: OrderRefund | null;
}

export interface OrderWebhookEvent {
  id: number;
  signatureValid: boolean;
  result: string;
  errorText: string;
  receivedAt: number | null;
  processedAt: number | null;
}

export interface OrderApiLog {
  id: number;
  operation: string;
  httpStatus: number | null;
  durationMs: number | null;
  result: string;
  errorText: string;
  createdAt: number | null;
}

export interface OnlineOrderDetail {
  id: number;
  orderCode: string;
  status: OnlineOrderStatus;
  totalAmount: number;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  clientIp: string;
  cancelReason: string;
  createdAt: number | null;
  paidAt: number | null;
  closedAt: number | null;
  pickupName: string;
  shuttlePickupName: string;
  shuttleDropoffName: string;
  dropoffName: string;
  trip: { id: number; name: string; departDate: string; departTime: string };
  tickets: OrderTicket[];
  transactions: OrderTransaction[];
  webhookEvents: OrderWebhookEvent[];
  apiLogs: OrderApiLog[];
}
