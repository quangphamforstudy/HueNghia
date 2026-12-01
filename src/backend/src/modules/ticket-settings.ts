// Cài đặt Đặt vé (Plan/ERD_DatVe B26, B29, B33): ticket_require_phone, ticket_require_name, ticket_permission_enforced, ticket_history_retention_years.
// CHỈ admin gốc đọc / sửa (ERD: "chỉ admin gốc sửa"). Kèm bộ hẹn giờ dọn ticket_history quá hạn giữ: mỗi ngày 03:00 giờ Việt Nam gọi fn_purge_ticket_history().
import { Body, Controller, Get, Injectable, Logger, OnModuleDestroy, OnModuleInit, Patch } from '@nestjs/common';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Db, PrismaService } from '../prisma.service';
import { conflict, invalid } from '../common/api-error';
import { AnyStaff, Auth, AuthCtx } from '../common/auth';
import { assertRoot } from '../common/hr-access';
import { msUntilNextRun } from '../common/booking-rules';

/** B33 / C23: giữ lịch sử tối thiểu 3 năm. */
const MIN_YEARS = 3;
const MAX_YEARS = 50;

// Body sửa cài đặt đặt vé: bắt buộc SĐT / tên, bật kiểm quyền, số năm giữ lịch sử (≥ 3).
class SettingsBody {
  @IsOptional() @IsBoolean() require_phone?: boolean;
  @IsOptional() @IsBoolean() require_name?: boolean;
  @IsOptional() @IsBoolean() permission_enforced?: boolean;
  @IsOptional() @IsInt() @Min(MIN_YEARS) @Max(MAX_YEARS) history_retention_years?: number;
}

const KEYS = {
  require_phone: 'ticket_require_phone',
  require_name: 'ticket_require_name',
  permission_enforced: 'ticket_permission_enforced',
  history_retention_years: 'ticket_history_retention_years',
} as const;

// Nghiệp vụ Cài đặt đặt vé (chỉ admin gốc) + bộ hẹn giờ dọn ticket_history quá hạn.
@Injectable()
export class TicketSettingsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('TicketHistoryPurge');
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly db: PrismaService) {}

  // ----- cài đặt -----

  // Đọc các khóa cài đặt từ app_settings, điền mặc định khi chưa có.
  private async read(db: Db = this.db) {
    const m = new Map((await db.appSetting.findMany()).map((r) => [r.key, r.value]));
    return {
      require_phone: (m.get(KEYS.require_phone) ?? 'true') === 'true',
      require_name: m.get(KEYS.require_name) === 'true',
      permission_enforced: m.get(KEYS.permission_enforced) === 'true',
      history_retention_years: Math.max(MIN_YEARS, Number(m.get(KEYS.history_retention_years) ?? MIN_YEARS) || MIN_YEARS),
    };
  }

  // Xem cài đặt (chỉ admin gốc).
  async get(ctx: AuthCtx) {
    assertRoot(ctx, 'Chỉ quản trị gốc mới xem được cài đặt đặt vé.');
    return this.read();
  }

  /** Sửa một phần; ghi nhật ký trước / sau. Bật kiểm quyền khi chưa loại nhân viên nào có book_ticket / sell_ticket sẽ khóa nhân viên vé nên bị chặn (ERD F32). */
  async update(ctx: AuthCtx, b: SettingsBody) {
    assertRoot(ctx, 'Chỉ quản trị gốc mới sửa được cài đặt đặt vé.');
    if (b == null || typeof b !== 'object' || Array.isArray(b)) throw invalid('VALIDATION_ERROR', 'Dữ liệu cài đặt không hợp lệ.'); // body [] / chuỗi / null không phải object
    return this.db.$transaction(async (tx) => {
      const before = await this.read(tx);
      if (b.permission_enforced === true && !before.permission_enforced) {
        const granted = await tx.employeeTypePermission.count({ where: { permission_key: { in: ['book_ticket', 'sell_ticket'] }, type: { is_active: true } } });
        if (!granted) throw conflict('NO_TICKET_PERMISSION', 'Chưa có loại nhân viên nào được cấp quyền đặt / bán vé — bật kiểm quyền bây giờ sẽ khóa toàn bộ nhân viên vé. Hãy cấp quyền ở Loại nhân viên trước.');
      }
      for (const [field, key] of Object.entries(KEYS) as [keyof typeof KEYS, string][]) {
        const v = b[field];
        if (v === undefined) continue;
        await tx.appSetting.upsert({ where: { key }, update: { value: String(v), updated_by: ctx.userId }, create: { key, value: String(v), updated_by: ctx.userId } });
      }
      const after = { ...before, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) };
      await tx.activityLog.create({
        data: {
          category: 'admin', event_type: 'update', entity: 'ticket_settings', summary: 'Sửa cài đặt đặt vé', detail: { before, after }, user_id: ctx.userId, username: ctx.username,
          session_id: ctx.sessionId, ip: ctx.ip, user_agent: ctx.userAgent,
        },
      });
      return this.read(tx);
    });
  }

  // ----- bộ hẹn giờ dọn lịch sử (B33) -----

  // Khởi động: đặt hẹn giờ dọn lịch sử (tắt bằng TICKET_PURGE_DISABLED=1 khi chạy test).
  onModuleInit() {
    if (process.env.TICKET_PURGE_DISABLED === '1') return; // sweep / test có thể tắt
    this.schedule();
  }
  // Tắt: hủy hẹn giờ.
  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
  }

  // Tính thời gian tới 03:00 giờ VN kế tiếp và hẹn chạy dọn; chạy xong tự hẹn tiếp.
  private schedule() {
    const wait = msUntilNextRun(Date.now());
    this.log.log(`Dọn lịch sử vé quá hạn lần kế tiếp sau ${Math.round(wait / 60_000)} phút (03:00 giờ VN hằng ngày).`);
    this.timer = setTimeout(() => void this.run().finally(() => this.schedule()), wait);
    this.timer.unref(); // không giữ tiến trình sống chỉ vì bộ hẹn giờ
  }

  /** Gọi hàm DB (tự giữ tối thiểu 3 năm, ghi activity_logs). Lỗi chỉ ghi log, không làm API sập. Trả số dòng đã xóa. */
  async run(): Promise<number> {
    try {
      const [r] = await this.db.$queryRaw<{ n: number }[]>`SELECT fn_purge_ticket_history() AS n`;
      this.log.log(`Đã dọn ${r.n} dòng ticket_history quá hạn.`);
      return r.n;
    } catch (e) {
      this.log.error(`Dọn lịch sử vé lỗi: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    }
  }
}

// Route GET / PATCH /api/admin/ticket-settings.
@Controller('admin/ticket-settings')
@AnyStaff()
export class TicketSettingsController {
  constructor(private readonly settings: TicketSettingsService) {}

  // GET /api/admin/ticket-settings — xem cài đặt (chỉ admin gốc).
  // PATCH /api/admin/ticket-settings — sửa một phần cài đặt (chỉ admin gốc).
  @Get() get(@Auth() ctx: AuthCtx) { return this.settings.get(ctx); }
  @Patch() update(@Auth() ctx: AuthCtx, @Body() b: SettingsBody) { return this.settings.update(ctx, b); }
}
