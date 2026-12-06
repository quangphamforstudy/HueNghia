import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { loadAccountMock } from '@/entities/account';
import { loadAccountingMock } from '@/entities/accounting';
import { loadAuthLogMock } from '@/entities/activity-log';
import { loadCustomerMock } from '@/entities/customer';
import { loadCustomerAccountMock } from '@/entities/customer-account';
import { loadAgentMock } from '@/entities/agent';
import { loadClosingMock } from '@/entities/closing';
import { loadNetworkMock } from '@/entities/network';
import { loadParkingMock } from '@/entities/parking';
import { loadPricingMock } from '@/entities/pricing';
import { loadTransportMock } from '@/entities/transport';
import { loadRecruitmentMock } from '@/entities/recruitment';
import { loadStorefrontMock } from '@/entities/storefront';
import { loadTicketMock } from '@/entities/ticket';
import { loadTransshipMock } from '@/entities/transship';
import { loadTripMock } from '@/entities/trip';
import { loadTripHistoryMock } from '@/entities/trip-history';
import { loadStaffMocks } from '@/entities/staff';
import { queryClient, setRequestInterceptor } from '@/shared/api';
import type { RequestInterceptor } from '@/shared/api';
import { DEV_MOCK_DATA } from '@/shared/config';
import { IdleWarning } from '@/features/session-idle-warning';
import { bulkAdapter } from './mockBulk';
import { SessionBootstrap } from './providers/SessionBootstrap';
import { AppRouter } from './router/AppRouter';
import './styles/global.css';

const container = document.getElementById('root');
if (!container) throw new Error('Không tìm thấy phần tử #root trong index.html');

// Dữ liệu giả để chạy giao diện KHÔNG cần backend (dev offline) — MỘT cơ chế duy nhất: bộ chặn request ghép các kho cục bộ của từng entity
// (Mạng lưới tuyến; Quản lý giá; Phơi xe; Trung chuyển; Kết phơi / Kết ca; Giữ xe; Thiết lập vận tải — chỉ đọc; Nhân viên, Loại nhân viên; Tài khoản). Kho nào nhận đường dẫn thì trả lời, không kho nào nhận thì request đi tới backend thật.
// Chỉ khi VITE_DEV_MOCK_DATA=true ở dev; bản build production không chứa các kho này (nạp động).
// Backend đã có đủ API cho các phần trên (src/backend/src/modules: network, employees, employee-types, users) — chạy cùng backend thì tắt cờ.
async function installDevMocks(): Promise<void> {
  if (!DEV_MOCK_DATA) return;
  const [network, pricing, trip, transship, ticket, closing, transport, staff, account, agent, accounting, authLog, customer, customerAccount, tripHistory, parking, storefront, recruitment] = await Promise.all([
    loadNetworkMock(),
    loadPricingMock(),
    loadTripMock(),
    loadTransshipMock(),
    loadTicketMock(),
    loadClosingMock(),
    loadTransportMock(),
    loadStaffMocks(),
    loadAccountMock(),
    loadAgentMock(),
    loadAccountingMock(),
    loadAuthLogMock(),
    loadCustomerMock(),
    loadCustomerAccountMock(),
    loadTripHistoryMock(),
    loadParkingMock(),
    loadStorefrontMock(),
    loadRecruitmentMock(),
  ]);
  const handlers: RequestInterceptor[] = [
    (path) => (path === '/health' ? { status: 'ok', server: 'ok', db: 'ok' } : undefined), // GET /api/health (C5)
    network.handleNetworkMock,
    pricing.handlePricingMock,
    trip.handleTripMock,
    transship.handleTransshipMock, // TRƯỚC kho vé: ghi nhận việc chuyển vé trung chuyển rồi để request đi tiếp
    ticket.handleTicketMock,
    closing.handleClosingMock,
    transport.handleTransportMock,
    ...staff,
    account,
    agent.handleAgentMock,
    accounting.handleAccountingMock,
    authLog.handleAuthLogMock,
    customer.handleCustomerMock,
    customerAccount.handleCustomerAccountMock,
    tripHistory.handleTripHistoryMock,
    parking.handleParkingMock,
    storefront.handleStorefrontMock,
    recruitment.handleRecruitmentMock,
  ];
  const single: RequestInterceptor = (path, method, body) => {
    for (const handle of handlers) {
      const result = handle(path, method, body);
      if (result !== undefined) return result;
    }
    return undefined;
  };
  const bulk = bulkAdapter(single); // A3: …-many → từng request đơn qua các kho trên
  setRequestInterceptor((path, method, body) => bulk(path, method, body) ?? single(path, method, body));
}

// Đăng ký xong mới vẽ giao diện để request đầu tiên đã đi qua bộ chặn; nạp lỗi thì vẫn vẽ (các API gọi backend thật).
void installDevMocks()
  .catch((err: unknown) => console.error('Không nạp được dữ liệu giả:', err))
  .finally(() => {
    createRoot(container).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <SessionBootstrap>
            <AppRouter />
            <IdleWarning />
          </SessionBootstrap>
        </QueryClientProvider>
      </StrictMode>,
    );
  });
