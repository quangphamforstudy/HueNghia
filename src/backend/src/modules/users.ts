// Tài khoản (users) — hợp đồng ở src/frontend/entities/account/api/accountApi.ts, dữ liệu theo Plan/ERD_NhanSu_PhanQuyen.mmd v3.1.
// Tài khoản là phần THÊM của một nhân viên đã có hồ sơ (users.employee_id); admin gốc (is_root) có sẵn từ seed và KHÔNG sửa / khóa qua giao diện.
// Quyền không nằm ở đây: lấy từ LOẠI nhân viên của hồ sơ. Không xóa tài khoản: khóa (lock_reason bắt buộc). Quy tắc ai sửa ai: ERD b, c, p.
import { Body, Controller, Get, HttpCode, Injectable, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsUUID, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import argon2 from 'argon2';
import type { User } from '@prisma/client';
import { Db, PrismaService, isUniqueViolation } from '../prisma.service';
import { conflict, forbidden, invalid, notFound } from '../common/api-error';
import { ActivityService, revokeSessions } from '../common/activity';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { isProtectedType } from '../common/hr-access';
import { accountPasswordError, normalizeUsername, usernameFormatError } from '../common/hr-rules';
import { blankToNull } from '../common/rules';
import { BULK_MAX, bulk } from '../common/bulk';

// Body tạo tài khoản: nhân viên, tên đăng nhập, mật khẩu ban đầu.
class CreateUser {
  @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) employee_id: number;
  @IsString() @MaxLength(100) username: string;
  @IsString() @MaxLength(256) password: string;
}
// Body sửa tài khoản: đổi tên đăng nhập và / hoặc đặt lại mật khẩu (cả hai tùy chọn).
class UpdateUser {
  @IsOptional() @IsString() @MaxLength(100) username?: string;
  @IsOptional() @IsString() @MaxLength(256) password?: string;
}
// Body khóa / mở khóa: is_active + lý do (bắt buộc khi khóa).
class StatusBody {
  @IsBoolean() is_active: boolean;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

// Body khóa / mở khóa nhiều tài khoản (A3): danh sách user_id + cùng trạng thái / lý do.
class StatusManyBody extends StatusBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(BULK_MAX) @IsUUID('all', { each: true }) ids: string[];
}

type WithEmployee = User & { employee?: { employee_code: string; full_name: string; employee_type_id: number; status_code: string } | null };
// C31: kèm vài trường của hồ sơ nhân viên để trang Tài khoản khỏi tải cả danh sách nhân viên.
const EMP = { employee: { select: { employee_code: true, full_name: true, employee_type_id: true, status_code: true } } } as const;
const view = (u: WithEmployee) => ({
  user_id: u.user_id,
  employee_id: u.employee_id == null ? null : Number(u.employee_id),
  username: u.username,
  is_active: u.is_active,
  lock_reason: u.lock_reason,
  must_change_password: u.must_change_password,
  last_login_at: u.last_login_at?.toISOString() ?? null,
  created_by: u.created_by,
  created_at: u.created_at.toISOString(),
  employee_code: u.employee?.employee_code ?? null,
  employee_full_name: u.employee?.full_name ?? null,
  employee_type_id: u.employee?.employee_type_id ?? null,
  employee_status_code: u.employee?.status_code ?? null,
});

const USER_INCLUDE = { employee: { include: { status: true } } } as const;
const unknownUser = () => notFound('Không tìm thấy tài khoản.');

// Nghiệp vụ Tài khoản: mỗi nhân viên tối đa một tài khoản, tạo → bắt đổi mật khẩu lần đầu; khóa / đổi tên / đặt lại mật khẩu thu hồi mọi phiên.
@Injectable()
export class UsersService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Danh sách tài khoản (admin gốc đứng đầu) — không bao giờ trả password_hash.
  async list() {
    return (await this.db.user.findMany({ where: { is_system: false }, orderBy: [{ is_root: 'desc' }, { created_at: 'asc' }], include: EMP })).map(view);
  }

  // Tạo tài khoản cho một nhân viên: kiểm định dạng tên + độ mạnh mật khẩu, nhân viên chưa có tài khoản và không bị khóa,
  // không tự tạo cho mình, nhóm HR chỉ admin gốc tạo; băm argon2, must_change_password = true.
  async create(ctx: AuthCtx, b: CreateUser) {
    const username = normalizeUsername(b.username);
    const bad = usernameFormatError(username) ?? accountPasswordError(b.password, username);
    if (bad) throw invalid(usernameFormatError(username) ? 'INVALID_USERNAME' : 'WEAK_PASSWORD', bad);
    const password_hash = await argon2.hash(b.password);
    try {
      return await this.db.$transaction(async (tx) => {
        const emp = await tx.employee.findUnique({ where: { id: BigInt(b.employee_id) }, include: { user: true, status: true } });
        if (!emp) throw invalid('EMPLOYEE_REQUIRED', 'Chọn nhân viên cần tạo tài khoản.');
        if (ctx.employeeId === b.employee_id) throw forbidden('Bạn không thể tự tạo tài khoản cho chính mình.'); // ERD l
        if (emp.user) throw conflict('EMPLOYEE_HAS_ACCOUNT', 'Nhân viên này đã có tài khoản.');
        if (emp.status.locks_account) throw conflict('EMPLOYEE_LOCKED', 'Nhân viên không ở trạng thái làm việc nên chưa tạo được tài khoản.'); // ERD p
        if (!ctx.isAdmin && (await isProtectedType(tx, emp.employee_type_id))) throw forbidden('Tài khoản nhóm Nhân sự chỉ quản trị gốc mới được tạo.');
        if (await tx.user.findUnique({ where: { username }, select: { user_id: true } })) throw conflict('USERNAME_EXISTS', 'Tên tài khoản đã tồn tại.');
        const u = await tx.user.create({ data: { employee_id: emp.id, username, password_hash, must_change_password: true, created_by: ctx.userId }, include: EMP });
        await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'account', entity_id: u.user_id, summary: `Tạo tài khoản ${username} cho ${emp.employee_code}` }, tx);
        return view(u);
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        const byEmployee = String(e.meta?.target).includes('employee');
        throw conflict(byEmployee ? 'EMPLOYEE_HAS_ACCOUNT' : 'USERNAME_EXISTS', byEmployee ? 'Nhân viên này đã có tài khoản.' : 'Tên tài khoản đã tồn tại.');
      }
      throw e;
    }
  }

  /** Người thao tác có được động tới tài khoản này không: không root, không chính mình, nhóm được bảo vệ chỉ admin gốc. */
  private async assertManageable(ctx: AuthCtx, tx: Db, u: User & { employee: { employee_type_id: number } | null }) {
    if (u.is_root) throw forbidden('Không sửa được tài khoản quản trị gốc qua giao diện.');
    if (u.user_id === ctx.userId) throw forbidden('Bạn không thể tự sửa hoặc khóa tài khoản của chính mình.');
    if (!ctx.isAdmin && u.employee && (await isProtectedType(tx, u.employee.employee_type_id))) throw forbidden('Tài khoản nhóm Nhân sự chỉ quản trị gốc mới được sửa.');
  }

  // Sửa tài khoản: đổi tên đăng nhập hoặc đặt lại mật khẩu (thu hồi mọi phiên của tài khoản đó, bắt đổi mật khẩu lần sau), ghi nhật ký.
  async update(ctx: AuthCtx, id: string, b: UpdateUser) {
    return this.db.$transaction(async (tx) => {
      const cur = await tx.user.findUnique({ where: { user_id: id }, include: USER_INCLUDE });
      if (!cur) throw unknownUser();
      await this.assertManageable(ctx, tx, cur);
      const username = b.username === undefined ? cur.username.toLowerCase() : normalizeUsername(b.username);
      const usernameBad = usernameFormatError(username);
      if (usernameBad) throw invalid('INVALID_USERNAME', usernameBad);
      const passwordBad = b.password ? accountPasswordError(b.password, username) : null;
      if (passwordBad) throw invalid('WEAK_PASSWORD', passwordBad);
      const renamed = username !== cur.username.toLowerCase();
      if (renamed && (await tx.user.findFirst({ where: { username, user_id: { not: id } }, select: { user_id: true } }))) throw conflict('USERNAME_EXISTS', 'Tên tài khoản đã tồn tại.');
      const data: { username?: string; password_hash?: string; must_change_password?: boolean; password_changed_at?: Date } = {};
      if (renamed) data.username = username;
      if (b.password) Object.assign(data, { password_hash: await argon2.hash(b.password), must_change_password: true, password_changed_at: new Date() });
      if (!Object.keys(data).length) return view(cur);
      try {
        const u = await tx.user.update({ where: { user_id: id }, data, include: EMP });
        // Đổi tên đăng nhập / đặt lại mật khẩu: thu hồi mọi phiên của tài khoản đó (ERD).
        if (renamed) {
          await revokeSessions(tx, id, 'username_changed');
          await this.activity.log(ctx, { category: 'admin', event_type: 'username_change', entity: 'account', entity_id: id, summary: `Đổi tên tài khoản ${cur.username} → ${username}`, detail: { old: cur.username, new: username } }, tx);
        }
        if (b.password) {
          await revokeSessions(tx, id, 'password_changed');
          await this.activity.log(ctx, { category: 'admin', event_type: 'reset_password', entity: 'account', entity_id: id, summary: `Đặt lại mật khẩu tài khoản ${username}` }, tx);
        }
        return view(u);
      } catch (e) {
        if (isUniqueViolation(e)) throw conflict('USERNAME_EXISTS', 'Tên tài khoản đã tồn tại.');
        throw e;
      }
    });
  }

  /** Khóa (bắt buộc lý do) hoặc mở khóa thủ công. Khóa thu hồi mọi phiên. Mở khóa không cần lý do. */
  async setStatus(ctx: AuthCtx, id: string, b: StatusBody) {
    return this.db.$transaction(async (tx) => {
      const cur = await tx.user.findUnique({ where: { user_id: id }, include: USER_INCLUDE });
      if (!cur) throw unknownUser();
      await this.assertManageable(ctx, tx, cur);
      if (cur.is_active === b.is_active) throw conflict('ALREADY_STATE', 'Tài khoản đã ở đúng trạng thái.');
      if (b.is_active) {
        if (cur.employee?.status.locks_account) throw conflict('EMPLOYEE_LOCKED', 'Nhân viên đang ở trạng thái khóa tài khoản; đổi trạng thái ở trang Quản lý nhân viên.');
        const u = await tx.user.update({ where: { user_id: id }, data: { is_active: true, locked_at: null, locked_by: null, lock_reason: null, reactivated_at: new Date() }, include: EMP });
        await this.activity.log(ctx, { category: 'admin', event_type: 'unlock', entity: 'account', entity_id: id, summary: `Mở khóa tài khoản ${cur.username}` }, tx);
        return view(u);
      }
      const reason = blankToNull(b.reason);
      if (!reason) throw invalid('REASON_REQUIRED', 'Nhập lý do khóa.');
      const u = await tx.user.update({ where: { user_id: id }, data: { is_active: false, locked_at: new Date(), locked_by: ctx.userId, lock_reason: reason }, include: EMP });
      await revokeSessions(tx, id, 'account_locked');
      await this.activity.log(ctx, { category: 'admin', event_type: 'lock', entity: 'account', entity_id: id, summary: `Khóa tài khoản ${cur.username}: ${reason}`, detail: { reason } }, tx);
      return view(u);
    });
  }
}

const uuid = () => new ParseUUIDPipe({ exceptionFactory: unknownUser });

// Route /api/admin/users: danh sách (manage_accounts hoặc manage_hr), tạo / sửa / khóa (manage_accounts).
@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  // Trang Nhân viên cũng đọc danh sách này để hiện tên tài khoản của từng người.
  @RequirePermission('manage_accounts', 'manage_hr') @Get()
  list() { return this.users.list(); }
  @RequirePermission('manage_accounts') @Post()
  create(@Auth() ctx: AuthCtx, @Body() b: CreateUser) { return this.users.create(ctx, b); }
  @RequirePermission('manage_accounts') @Patch(':id')
  update(@Auth() ctx: AuthCtx, @Param('id', uuid()) id: string, @Body() b: UpdateUser) { return this.users.update(ctx, id, b); }
  @RequirePermission('manage_accounts') @Post('status-many') @HttpCode(200)
  statusMany(@Auth() ctx: AuthCtx, @Body() b: StatusManyBody) { return bulk(b.ids, (i) => this.users.setStatus(ctx, i, b)); }
  @RequirePermission('manage_accounts') @Patch(':id/status')
  status(@Auth() ctx: AuthCtx, @Param('id', uuid()) id: string, @Body() b: StatusBody) { return this.users.setStatus(ctx, id, b); }
}
