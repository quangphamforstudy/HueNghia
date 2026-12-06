import { asRow, asRows, optNum, optRows, optStr, optTime, reqBool, reqEnum, reqNum, reqStr, reqStrList, requestWithHeaders, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { ORDER_STATUSES } from '../model/types';
import type {
  OnlineOrder,
  OnlineOrderDetail,
  OnlineOrderFilters,
  OrderApiLog,
  OrderRefund,
  OrderTicket,
  OrderTransaction,
  OrderWebhookEvent,
  Paged,
} from '../model/types';

/**
 * API đơn thanh toán online cho nhân viên (khóa `view_online_orders`, chỉ ĐỌC; backend modules/online.ts — BACKEND_TODO C32).
 *   GET /admin/online-orders?limit&offset&status&q → [{ id, order_code, status, total_amount_vnd, contact_name, contact_phone, contact_email, trip_id, trip_name,
 *        depart_date, depart_time, ticket_count, created_at, paid_at, closed_at, cancel_reason, hold_expires_at }], header `X-Total-Count` = tổng dòng khớp.
 *        limit tối đa 200; status ∈ awaiting_payment | paid | expired | cancelled | needs_refund | refunded; q tìm mã đơn / tên / SĐT / mã vé.
 *   GET /admin/online-orders/:id → đơn + pickup_name, shuttle_pickup_name, shuttle_dropoff_name, dropoff_name, trip{}, tickets[], transactions[] (kèm refund),
 *        webhook_events[], api_logs[] (payload / request_body của cổng KHÔNG hiển thị ở frontend).
 */

/** Trần `limit` của backend. */
const MAX_PAGE_SIZE = 200;

const toOrder = (r: Row): OnlineOrder => ({
  id: reqNum(r, 'id'),
  orderCode: reqStr(r, 'order_code'),
  status: reqEnum(r, 'status', ORDER_STATUSES),
  totalAmount: reqNum(r, 'total_amount_vnd'),
  contactName: optStr(r, 'contact_name'),
  contactPhone: optStr(r, 'contact_phone'),
  contactEmail: optStr(r, 'contact_email'),
  tripId: reqNum(r, 'trip_id'),
  tripName: optStr(r, 'trip_name'),
  departDate: optStr(r, 'depart_date').slice(0, 10),
  departTime: optStr(r, 'depart_time').slice(0, 5),
  ticketCount: optNum(r, 'ticket_count') ?? 0,
  createdAt: optTime(r, 'created_at'),
  paidAt: optTime(r, 'paid_at'),
  closedAt: optTime(r, 'closed_at'),
  cancelReason: optStr(r, 'cancel_reason'),
  holdExpiresAt: optTime(r, 'hold_expires_at'),
});

const toTicket = (r: Row): OrderTicket => ({
  ticketId: reqNum(r, 'ticket_id'),
  ticketNo: optStr(r, 'ticket_no'),
  status: optStr(r, 'status'),
  unitPrice: optNum(r, 'unit_price') ?? 0,
  seatCodes: r.seat_codes == null ? [] : reqStrList(r, 'seat_codes'),
  holdExpiresAt: optTime(r, 'hold_expires_at'),
  pickupName: optStr(r, 'pickup_name'),
  dropoffName: optStr(r, 'dropoff_name'),
});

const toRefund = (r: Row): OrderRefund => ({
  id: reqNum(r, 'id'),
  amount: reqNum(r, 'amount_vnd'),
  status: optStr(r, 'status'),
  origin: optStr(r, 'origin'),
  reason: optStr(r, 'reason'),
  failureMessage: optStr(r, 'failure_message'),
  requestedAt: optTime(r, 'requested_at'),
  completedAt: optTime(r, 'completed_at'),
});

const toTxn = (r: Row): OrderTransaction => ({
  id: reqNum(r, 'id'),
  merchantRef: optStr(r, 'merchant_ref'),
  providerTransNo: optStr(r, 'provider_trans_no'),
  amount: reqNum(r, 'amount_vnd'),
  status: optStr(r, 'status'),
  disposition: optStr(r, 'disposition'),
  payChannel: optStr(r, 'pay_channel'),
  expiresAt: optTime(r, 'expires_at'),
  failureCode: optStr(r, 'failure_code'),
  failureMessage: optStr(r, 'failure_message'),
  returnSeenAt: optTime(r, 'return_seen_at'),
  lastPolledAt: optTime(r, 'last_polled_at'),
  createdAt: optTime(r, 'created_at'),
  confirmedAt: optTime(r, 'confirmed_at'),
  refund: r.refund == null ? null : toRefund(asRow(r.refund)),
});

const toWebhook = (r: Row): OrderWebhookEvent => ({
  id: reqNum(r, 'id'),
  signatureValid: reqBool(r, 'signature_valid'),
  result: optStr(r, 'result'),
  errorText: optStr(r, 'error_text'),
  receivedAt: optTime(r, 'received_at'),
  processedAt: optTime(r, 'processed_at'),
});

const toApiLog = (r: Row): OrderApiLog => ({
  id: reqNum(r, 'id'),
  operation: optStr(r, 'operation'),
  httpStatus: optNum(r, 'http_status'),
  durationMs: optNum(r, 'duration_ms'),
  result: optStr(r, 'result'),
  errorText: optStr(r, 'error_text'),
  createdAt: optTime(r, 'created_at'),
});

export async function listOnlineOrders(f: OnlineOrderFilters, p: { page: number; pageSize: number }, signal?: AbortSignal): Promise<Paged<OnlineOrder>> {
  const limit = Math.min(Math.max(1, Math.floor(p.pageSize)), MAX_PAGE_SIZE);
  const offset = Math.max(0, (Math.floor(p.page) - 1) * limit);
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (f.status) params.set('status', f.status);
  const q = f.q.trim().slice(0, 100);
  if (q) params.set('q', q);
  const { data, headers } = await requestWithHeaders(`/admin/online-orders?${params}`, { signal });
  const items = asRows(data).map(toOrder);
  const header = headers.get('X-Total-Count');
  const total = header == null ? NaN : Number(header);
  // Không có header (dữ liệu giả / máy chủ cũ): coi phản hồi là danh sách đầy đủ.
  return Number.isInteger(total) && total >= 0 ? { items, total } : { items: items.slice(offset, offset + limit), total: items.length };
}

export async function getOnlineOrder(id: number, signal?: AbortSignal): Promise<OnlineOrderDetail> {
  const r = asRow(await request(`/admin/online-orders/${id}`, { signal }));
  const trip = asRow(r.trip ?? {});
  return {
    id: reqNum(r, 'id'),
    orderCode: reqStr(r, 'order_code'),
    status: reqEnum(r, 'status', ORDER_STATUSES),
    totalAmount: reqNum(r, 'total_amount_vnd'),
    contactName: optStr(r, 'contact_name'),
    contactPhone: optStr(r, 'contact_phone'),
    contactEmail: optStr(r, 'contact_email'),
    clientIp: optStr(r, 'client_ip'),
    cancelReason: optStr(r, 'cancel_reason'),
    createdAt: optTime(r, 'created_at'),
    paidAt: optTime(r, 'paid_at'),
    closedAt: optTime(r, 'closed_at'),
    pickupName: optStr(r, 'pickup_name'),
    shuttlePickupName: optStr(r, 'shuttle_pickup_name'),
    shuttleDropoffName: optStr(r, 'shuttle_dropoff_name'),
    dropoffName: optStr(r, 'dropoff_name'),
    trip: {
      id: optNum(trip, 'id') ?? 0,
      name: optStr(trip, 'name'),
      departDate: optStr(trip, 'depart_date').slice(0, 10),
      departTime: optStr(trip, 'depart_time').slice(0, 5),
    },
    tickets: optRows(r, 'tickets').map(toTicket),
    transactions: optRows(r, 'transactions').map(toTxn),
    webhookEvents: optRows(r, 'webhook_events').map(toWebhook),
    apiLogs: optRows(r, 'api_logs').map(toApiLog),
  };
}
