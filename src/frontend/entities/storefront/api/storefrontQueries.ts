import { defineQuery } from '@/shared/api';
import { PAYMENT_POLL_MS } from '../model/lib';
import type { TripSearch } from '../model/types';
import { getPaymentOrder, getRouteStations, getTripShuttles, getSite, getSiteSettings, getTripSeats, listMyOrders, listPopularRoutes, listRegions, searchTrips } from './storefrontApi';

/** Truy vấn trang khách hàng. Danh mục (tỉnh, tuyến phổ biến, thông tin nhà xe) ít đổi nên giữ lâu; chuyến và ghế luôn tải mới khi mở. */
export const storefrontQueries = {
  site: () => defineQuery({ queryKey: ['storefront', 'site'], queryFn: ({ signal }) => getSite(signal), staleTime: 5 * 60_000 }),
  /** Cài đặt cho màn Admin: luôn tải mới khi mở (người khác có thể vừa sửa). */
  siteSettings: () => defineQuery({ queryKey: ['storefront', 'siteSettings'], queryFn: ({ signal }) => getSiteSettings(signal), staleTime: 0 }),
  regions: () => defineQuery({ queryKey: ['storefront', 'regions'], queryFn: ({ signal }) => listRegions(signal), staleTime: 5 * 60_000 }),
  popularRoutes: () => defineQuery({ queryKey: ['storefront', 'popularRoutes'], queryFn: ({ signal }) => listPopularRoutes(signal), staleTime: 5 * 60_000 }),
  routeStations: (fromRegionId: number, toRegionId: number) =>
    defineQuery({
      queryKey: ['storefront', 'routeStations', fromRegionId, toRegionId],
      queryFn: ({ signal }) => getRouteStations(fromRegionId, toRegionId, signal),
      staleTime: 60_000,
    }),
  trips: (search: TripSearch, pickupStationId: number, dropoffStationId: number) => {
    const { fromRegionId, toRegionId, date } = search;
    return defineQuery({
      queryKey: ['storefront', 'trips', fromRegionId, toRegionId, date, pickupStationId, dropoffStationId],
      queryFn: ({ signal }) => searchTrips({ fromRegionId, toRegionId, date }, pickupStationId, dropoffStationId, signal),
      staleTime: 0,
    });
  },
  tripShuttles: (tripId: number, pickupStationId: number, dropoffStationId: number) =>
    defineQuery({
      queryKey: ['storefront', 'tripShuttles', tripId, pickupStationId, dropoffStationId],
      queryFn: ({ signal }) => getTripShuttles(tripId, pickupStationId, dropoffStationId, signal),
      staleTime: 60_000,
    }),
  /** Đơn thanh toán của khách: `poll` = hỏi lại mỗi PAYMENT_POLL_MS (đang chờ cổng báo kết quả); đơn đã đóng thì tắt. */
  paymentOrder: (orderCode: string, phone: string, poll: boolean) =>
    defineQuery({
      queryKey: ['storefront', 'paymentOrder', orderCode, phone],
      queryFn: ({ signal }) => getPaymentOrder(orderCode, phone || undefined, signal),
      staleTime: 0,
      ...(poll ? { refetchInterval: PAYMENT_POLL_MS } : {}),
    }),
  /** "Vé của tôi": đơn online của khách đang đăng nhập. Đang có đơn chờ thanh toán thì không tự làm mới; trang tự tải lại khi mở. */
  myOrders: () =>
    defineQuery({
      queryKey: ['storefront', 'myOrders'],
      queryFn: ({ signal }) => listMyOrders(signal),
      staleTime: 0,
    }),
  seats: (tripId: number, pickupStationId: number, dropoffStationId: number) =>
    defineQuery({
      queryKey: ['storefront', 'seats', tripId, pickupStationId, dropoffStationId],
      queryFn: ({ signal }) => getTripSeats(tripId, pickupStationId, dropoffStationId, signal),
      staleTime: 0,
    }),
};
