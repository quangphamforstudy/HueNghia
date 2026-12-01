import { defineQuery } from '@/shared/api';
import type { CustomerFilters } from '../model/types';
import { getCustomer, getPickupAreas, listCustomers } from './customerApi';

/** Truy vấn của Khách hàng — khoá có đủ bộ lọc + trang; staleTime 0: mỗi lần mở đều tải lại (vẫn hiện ngay bản cũ). */
export const customerQueries = {
  customers: (f: CustomerFilters, p: { page: number; pageSize: number }) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['customer', 'list', f, page], queryFn: ({ signal }) => listCustomers(f, page, signal), staleTime: 0 });
  },
  detail: (id: string) => defineQuery({ queryKey: ['customer', 'detail', id], queryFn: ({ signal }) => getCustomer(id, signal), staleTime: 0 }),
  pickupAreas: (from: string, to: string) =>
    defineQuery({ queryKey: ['customer', 'pickupAreas', from, to], queryFn: ({ signal }) => getPickupAreas(from, to, signal), staleTime: 0 }),
};
