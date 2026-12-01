import { defineQuery } from '@/shared/api';
import type { TicketFilters } from '../model/types';
import { getRates, listTickets } from './parkingApi';

/** Truy vấn của Giữ xe. Danh sách phiếu: khoá có đủ bộ lọc + trang, staleTime 0 (mỗi lần mở đều tải lại, vẫn hiện ngay bản cũ). */
export const parkingQueries = {
  tickets: (f: TicketFilters, p: { page: number; pageSize: number }) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['parking', 'tickets', f, page], queryFn: ({ signal }) => listTickets(f, page, signal), staleTime: 0 });
  },
  rates: () => defineQuery({ queryKey: ['parking', 'rates'], queryFn: ({ signal }) => getRates(signal), staleTime: 0 }),
};
