import { defineQuery } from '@/shared/api';
import type { TripSearch } from '../model/types';
import { getRouteStations, getSite, getTripSeats, listPopularRoutes, listRegions, searchTrips } from './storefrontApi';

/** Truy vấn trang khách hàng. Danh mục (tỉnh, tuyến phổ biến, thông tin nhà xe) ít đổi nên giữ lâu; chuyến và ghế luôn tải mới khi mở. */
export const storefrontQueries = {
  site: () => defineQuery({ queryKey: ['storefront', 'site'], queryFn: ({ signal }) => getSite(signal), staleTime: 5 * 60_000 }),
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
  seats: (tripId: number) => defineQuery({ queryKey: ['storefront', 'seats', tripId], queryFn: ({ signal }) => getTripSeats(tripId, signal), staleTime: 0 }),
};
