import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LoginPage } from '@/pages/login';
import { ChangePasswordPage } from '@/pages/change-password';
import { HomePage } from '@/pages/home';
import { AdminLayout } from '@/widgets/admin-layout';
import { CustomerLayout } from '@/widgets/customer-layout';
import { BookingLayout, BookingSection } from '@/widgets/booking-layout';
import { ROUTES } from '@/shared/config';
import { AdminIndex, GuestOnly, RequireAuth, RequireFullPageAccess, RequirePageAccess } from './guards';

// Trang Admin tải theo route (mỗi trang một chunk) — trang đăng nhập / đổi mật khẩu / trang chủ vẫn tải sẵn cho lần mở đầu.
// AdminLayout bọc Outlet trong Suspense nên sidebar vẫn hiện trong lúc chunk trang đang tải.
const CustomerHomePage = lazy(() => import('@/pages/customer-home').then((m) => ({ default: m.CustomerHomePage })));
const CustomerBookingPage = lazy(() => import('@/pages/customer-booking').then((m) => ({ default: m.CustomerBookingPage })));
const CustomerLookupPage = lazy(() => import('@/pages/customer-lookup').then((m) => ({ default: m.CustomerLookupPage })));
const CustomerLoginPage = lazy(() => import('@/pages/customer-login').then((m) => ({ default: m.CustomerLoginPage })));
const CustomerOrdersPage = lazy(() => import('@/pages/customer-orders').then((m) => ({ default: m.CustomerOrdersPage })));
const PaymentResultPage = lazy(() => import('@/pages/customer-payment-result').then((m) => ({ default: m.PaymentResultPage })));
const BookingPage = lazy(() => import('@/pages/booking').then((m) => ({ default: m.BookingPage })));
const BoardingScanPage = lazy(() => import('@/pages/boarding-scan').then((m) => ({ default: m.BoardingScanPage })));
const ShiftPage = lazy(() => import('@/pages/booking-shift').then((m) => ({ default: m.ShiftPage })));
const HistoryPage = lazy(() => import('@/pages/booking-history').then((m) => ({ default: m.HistoryPage })));
const CustomerSearchPage = lazy(() => import('@/pages/booking').then((m) => ({ default: m.CustomerSearchPage })));
const StaffConfigPage = lazy(() => import('@/pages/admin-staff-config').then((m) => ({ default: m.StaffConfigPage })));
const StaffPage = lazy(() => import('@/pages/admin-staff').then((m) => ({ default: m.StaffPage })));
const RecruitmentPage = lazy(() => import('@/pages/admin-recruitment').then((m) => ({ default: m.RecruitmentPage })));
const SiteSettingsPage = lazy(() => import('@/pages/admin-site-settings').then((m) => ({ default: m.SiteSettingsPage })));
const CustomerRecruitmentPage = lazy(() => import('@/pages/customer-recruitment').then((m) => ({ default: m.CustomerRecruitmentPage })));
const CustomerRecruitmentDetailPage = lazy(() => import('@/pages/customer-recruitment').then((m) => ({ default: m.CustomerRecruitmentDetailPage })));
const StaffStatsPage = lazy(() => import('@/pages/admin-staff-stats').then((m) => ({ default: m.StaffStatsPage })));
const AccountsPage = lazy(() => import('@/pages/admin-accounts').then((m) => ({ default: m.AccountsPage })));
const TicketOfficePage = lazy(() => import('@/pages/admin-ticket-office').then((m) => ({ default: m.TicketOfficePage })));
const OnlineOrdersPage = lazy(() => import('@/pages/admin-online-orders').then((m) => ({ default: m.OnlineOrdersPage })));
const CustomersPage = lazy(() => import('@/pages/admin-customers').then((m) => ({ default: m.CustomersPage })));
const ActivityPage = lazy(() => import('@/pages/admin-activity').then((m) => ({ default: m.ActivityPage })));
const StationsPage = lazy(() => import('@/pages/admin-stations').then((m) => ({ default: m.StationsPage })));
const RoutesPage = lazy(() => import('@/pages/admin-routes').then((m) => ({ default: m.RoutesPage })));
const TripsPage = lazy(() => import('@/pages/admin-trips').then((m) => ({ default: m.TripsPage })));
const TransshipAdminPage = lazy(() => import('@/pages/admin-transship').then((m) => ({ default: m.TransshipAdminPage })));
const PricingPage = lazy(() => import('@/pages/admin-pricing').then((m) => ({ default: m.PricingPage })));
const VehiclesPage = lazy(() => import('@/pages/admin-vehicles').then((m) => ({ default: m.VehiclesPage })));
const VehicleTypesPage = lazy(() => import('@/pages/admin-vehicle-types').then((m) => ({ default: m.VehicleTypesPage })));
const SeatLayoutsPage = lazy(() => import('@/pages/admin-seat-layouts').then((m) => ({ default: m.SeatLayoutsPage })));
const AgentSetupPage = lazy(() => import('@/pages/admin-agent-setup').then((m) => ({ default: m.AgentSetupPage })));
const AgentStatsPage = lazy(() => import('@/pages/admin-agent-stats').then((m) => ({ default: m.AgentStatsPage })));
const AgentDebtPage = lazy(() => import('@/pages/admin-agent-debt').then((m) => ({ default: m.AgentDebtPage })));
const ParkingPage = lazy(() => import('@/pages/admin-parking').then((m) => ({ default: m.ParkingPage })));
const ExpenseRequestsPage = lazy(() => import('@/pages/admin-expense-requests').then((m) => ({ default: m.ExpenseRequestsPage })));
const RevenuePage = lazy(() => import('@/pages/admin-revenue').then((m) => ({ default: m.RevenuePage })));
const ExpensesPage = lazy(() => import('@/pages/admin-expenses').then((m) => ({ default: m.ExpensesPage })));
const AccountingReportsPage = lazy(() => import('@/pages/admin-accounting-reports').then((m) => ({ default: m.AccountingReportsPage })));
const LedgersPage = lazy(() => import('@/pages/admin-ledgers').then((m) => ({ default: m.LedgersPage })));

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Trang KHÁCH HÀNG (đặt vé online): công khai, không cần đăng nhập, ngoài khung Admin / khu Đặt vé của nhân viên. */}
        <Route path={ROUTES.customer} element={<CustomerLayout />}>
          <Route index element={<CustomerHomePage />} />
          <Route path={ROUTES.customerBooking} element={<CustomerBookingPage />} />
          <Route path={ROUTES.customerLookup} element={<CustomerLookupPage />} />
          <Route path={ROUTES.customerLogin} element={<CustomerLoginPage />} />
          <Route path={ROUTES.customerOrders} element={<CustomerOrdersPage />} />
          <Route path={ROUTES.customerPaymentResult} element={<PaymentResultPage />} />
          <Route path={ROUTES.customerRecruitment} element={<CustomerRecruitmentPage />} />
          <Route path={`${ROUTES.customerRecruitment}/:postId`} element={<CustomerRecruitmentDetailPage />} />
        </Route>
        <Route element={<GuestOnly />}>
          <Route path={ROUTES.login} element={<LoginPage />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path={ROUTES.changePassword} element={<ChangePasswordPage />} />
          <Route path={ROUTES.home} element={<HomePage />} />
          {/* Quét QR vé lên xe (C18): trang toàn màn hình riêng cho lơ xe, ngoài khung Admin và khu Đặt vé. */}
          <Route element={<RequireFullPageAccess />}>
            {/* Trang tải theo route nên cần Suspense riêng (khu Admin / Đặt vé đã có sẵn trong layout của chúng). */}
            <Route
              path={ROUTES.boardingScan}
              element={
                <Suspense fallback={<p style={{ padding: 24 }}>Đang tải trang…</p>}>
                  <BoardingScanPage />
                </Suspense>
              }
            />
          </Route>
          {/* Khu Đặt vé toàn màn hình (ngoài khung Admin): thanh trên chung + mỗi nút một route. BookingLayout bọc Outlet trong Suspense. */}
          <Route element={<RequireFullPageAccess />}>
            <Route path={ROUTES.booking} element={<BookingLayout />}>
              <Route index element={<BookingPage />} />
              {/* Tab Trung chuyển dùng lại nguyên trang Trung chuyển Admin (ERD_Trungchuyen TC-17: có ở cả Phòng vé lẫn Admin). */}
              <Route
                path={ROUTES.bookingTransship}
                element={
                  <BookingSection>
                    <TransshipAdminPage />
                  </BookingSection>
                }
              />
              <Route path={ROUTES.bookingHistory} element={<HistoryPage />} />
              {/* Tìm kiếm vé khách hàng — mở từ ô tìm kiếm của thanh trên (?q=). */}
              <Route path={ROUTES.bookingSearch} element={<CustomerSearchPage />} />
              {/* Kết ca của nhân viên (ERD_KetCa) — mở từ menu tài khoản của thanh trên, không có nút riêng. */}
              <Route path={ROUTES.bookingShift} element={<ShiftPage />} />
              {/* Phơi xe dùng lại nguyên trang Phơi xe Admin. */}
              <Route
                path={ROUTES.bookingTrips}
                element={
                  <BookingSection>
                    <TripsPage />
                  </BookingSection>
                }
              />
            </Route>
          </Route>
          <Route path={ROUTES.admin} element={<AdminLayout />}>
            <Route index element={<AdminIndex />} />
            <Route element={<RequirePageAccess />}>
              <Route path={ROUTES.adminStaffConfig} element={<StaffConfigPage />} />
              <Route path={ROUTES.adminStaff} element={<StaffPage />} />
              <Route path={ROUTES.adminAccounts} element={<AccountsPage />} />
              <Route path={ROUTES.adminStaffStats} element={<StaffStatsPage />} />
              <Route path={ROUTES.adminRecruitment} element={<RecruitmentPage />} />
              <Route path={ROUTES.adminSiteSettings} element={<SiteSettingsPage />} />
              <Route path={ROUTES.adminStations} element={<StationsPage />} />
              <Route path={ROUTES.adminRoutes} element={<RoutesPage />} />
              <Route path={ROUTES.adminTrips} element={<TripsPage />} />
              <Route path={ROUTES.adminPricing} element={<PricingPage />} />
              <Route path={ROUTES.adminTransship} element={<TransshipAdminPage />} />
              <Route path={ROUTES.adminVehicles} element={<VehiclesPage />} />
              <Route path={ROUTES.adminVehicleTypes} element={<VehicleTypesPage />} />
              <Route path={ROUTES.adminSeatLayouts} element={<SeatLayoutsPage />} />
              <Route path={ROUTES.adminAgentSetup} element={<AgentSetupPage />} />
              <Route path={ROUTES.adminAgentStats} element={<AgentStatsPage />} />
              <Route path={ROUTES.adminAgentDebt} element={<AgentDebtPage />} />
              <Route path={ROUTES.adminParking} element={<ParkingPage />} />
              <Route path={ROUTES.adminExpenseRequests} element={<ExpenseRequestsPage />} />
              <Route path={ROUTES.adminRevenue} element={<RevenuePage />} />
              <Route path={ROUTES.adminExpenses} element={<ExpensesPage />} />
              <Route path={ROUTES.adminAccountingReports} element={<AccountingReportsPage />} />
              <Route path={ROUTES.adminLedgers} element={<LedgersPage />} />
              <Route path={ROUTES.adminTicketOffice} element={<TicketOfficePage />} />
              <Route path={ROUTES.adminCustomers} element={<CustomersPage />} />
              <Route path={ROUTES.adminOnlineOrders} element={<OnlineOrdersPage />} />
              <Route path={ROUTES.adminActivity} element={<ActivityPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
      </Routes>
    </BrowserRouter>
  );
}
