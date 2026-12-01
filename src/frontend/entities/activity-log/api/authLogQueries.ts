import { defineQuery } from '@/shared/api';
import type { EventFilters, SessionFilters } from '../model/types';
import { listDevices, listEvents, listLockedAccounts, listSessions } from './authLogApi';

type Pg = { page: number; pageSize: number };

/** Truy vấn của Nhật ký hoạt động — khoá có đủ bộ lọc + trang (bỏ hàm setPage của useServerPaged); chuyển trang qua lại hiện ngay trang đã xem. */
export const authLogQueries = {
  sessions: (f: SessionFilters, p: Pg) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['activityLog', 'sessions', f, page], queryFn: ({ signal }) => listSessions(f, page, signal), staleTime: 0 });
  },
  events: (f: EventFilters, p: Pg) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['activityLog', 'events', f, page], queryFn: ({ signal }) => listEvents(f, page, signal), staleTime: 0 });
  },
  devices: (q: string, status: string) =>
    defineQuery({ queryKey: ['activityLog', 'devices', q, status], queryFn: ({ signal }) => listDevices(q, status, signal), staleTime: 0 }),
  lockedAccounts: () => defineQuery({ queryKey: ['activityLog', 'lockedAccounts'], queryFn: ({ signal }) => listLockedAccounts(signal) }),
};
