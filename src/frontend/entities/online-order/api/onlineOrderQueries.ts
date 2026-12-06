import { defineQuery } from '@/shared/api';
import type { OnlineOrderFilters } from '../model/types';
import { getOnlineOrder, listOnlineOrders } from './onlineOrderApi';

/** Truy vấn đơn thanh toán online: staleTime 0 (khách trả tiền / đơn hết hạn liên tục) — mở lại là tải mới, vẫn hiện ngay bản cũ. */
export const onlineOrderQueries = {
  list: (f: OnlineOrderFilters, p: { page: number; pageSize: number }) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['online-order', 'list', f, page], queryFn: ({ signal }) => listOnlineOrders(f, page, signal), staleTime: 0 });
  },
  detail: (id: number) => defineQuery({ queryKey: ['online-order', 'detail', id], queryFn: ({ signal }) => getOnlineOrder(id, signal), staleTime: 0 }),
};
