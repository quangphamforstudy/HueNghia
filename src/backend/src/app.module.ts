import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaService } from './prisma.service';
import { ActivityService } from './common/activity';
import { AuthGuard } from './common/auth';
import { AuthController, AuthService } from './modules/auth';
import { EmployeeTypesController, EmployeeTypesService } from './modules/employee-types';
import { EmployeesController, EmployeesService } from './modules/employees';
import { UsersController, UsersService } from './modules/users';
import { ActivityLogsController, ActivityLogsService, HrStatsController, HrStatsService } from './modules/reports';
import { SeatLayoutsService, TransportController, VehicleTypesService, VehiclesService } from './modules/transport';
import { PricingController, PricingService } from './modules/pricing';
import { TripsController, TripsService } from './modules/trips';
import { BookingController, BookingService } from './modules/booking';
import { TicketAdminController, TicketAdminService } from './modules/ticket-admin';
import { TicketSettingsController, TicketSettingsService } from './modules/ticket-settings';
import { TransshipController, TransshipService } from './modules/transship';
import { ClosingController, ClosingService, ShiftClosingStatsController } from './modules/closing';
import { AgentsController, AgentsService } from './modules/agents';
import { AccountingController, AccountingService } from './modules/accounting';
import { TripHistoryController, TripHistoryService } from './modules/trip-history';
import { EventsController, PublicEventsController, RealtimeController } from './modules/realtime';
import { RealtimeService } from './common/realtime';
import { ParkingController, ParkingService } from './modules/parking';
import { PublicController, PublicService, SiteSettingsController } from './modules/public';
import { OnlineAdminController, OnlinePublicController, OnlineService, VnpayController, VnpayQrController } from './modules/online';
import { CustomerAdminController, CustomerAuthController, CustomerService } from './modules/customer';
import { RecruitmentAdminController, RecruitmentPublicController, RecruitmentService } from './modules/recruitment';
import { HealthController } from './modules/health';
import { AuthLogController, AuthLogService } from './modules/auth-log';
import { DirectionsService, NetworkController, RegionsService, RoutesService, StationsController, StationsService, StopStationsService } from './modules/network';

@Module({
  controllers: [AuthController, EmployeeTypesController, EmployeesController, UsersController, ActivityLogsController, StationsController, HrStatsController, TransportController, NetworkController, TripsController, PricingController, BookingController, TicketAdminController, TicketSettingsController, TransshipController, ClosingController, ShiftClosingStatsController, AgentsController, AccountingController, TripHistoryController, ParkingController, AuthLogController, RealtimeController, EventsController, PublicEventsController, PublicController, SiteSettingsController, OnlinePublicController, VnpayController, VnpayQrController, OnlineAdminController, CustomerAuthController, CustomerAdminController, RecruitmentAdminController, RecruitmentPublicController, HealthController],
  providers: [
    PrismaService, RealtimeService, ActivityService, AuthService, EmployeeTypesService, EmployeesService, UsersService, ActivityLogsService, HrStatsService,
    SeatLayoutsService, VehicleTypesService, VehiclesService,
    RegionsService, StationsService, StopStationsService, DirectionsService, RoutesService, TripsService, PricingService, BookingService, TicketAdminService, TicketSettingsService, TransshipService, ClosingService, AgentsService, AccountingService, TripHistoryService, ParkingService, AuthLogService, PublicService, OnlineService, CustomerService, RecruitmentService,
    // Guard toàn cục: mặc định mọi route đều phải đăng nhập + khai báo quyền.
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
// Module gốc: đăng ký mọi controller / service của từng module nghiệp vụ và guard đăng nhập + phân quyền toàn cục (APP_GUARD).
export class AppModule {}
