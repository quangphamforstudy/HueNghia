// Quản lý nhân viên + trạng thái làm việc — hợp đồng ở src/frontend/entities/staff/api/staffApi.ts, dữ liệu theo Plan/ERD_NhanSu_PhanQuyen.mmd v3.1
// (employees, employee_stations, employee_scope_regions, employee_type_history, employee_status_history). Một lần lưu = MỘT giao dịch:
// hồ sơ + trạm (đóng dòng cũ, mở dòng mới) + khu vực + lịch sử loại / trạng thái + nhật ký; MỘT ô Lý do ghi vào mọi bảng lịch sử có đổi.
// Quy tắc ai sửa ai (ERD a–g): kiểm ở đây, không tin giao diện.
import { Body, Controller, Get, Injectable, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Employee, EmployeeScopeRegion, EmployeeStation, Prisma } from '@prisma/client';
import { Db, PrismaService } from '../prisma.service';
import { assertFresh, conflict, forbidden, invalid, notFound } from '../common/api-error';
import { ActivityService, revokeSessions } from '../common/activity';
import { AnyStaff, Auth, AuthCtx, RequirePermission } from '../common/auth';
import { HR_READ, assertCeiling, assertScope, isProtectedType, typePermissions } from '../common/hr-access';
import { emailError, employeeCode, minus, sameSet } from '../common/hr-rules';
import { IdPipe } from '../common/id.pipe';
import { blankToNull, fmtDate, parseDate } from '../common/rules';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ');
/** Danh sách nhân viên còn cần cho màn Trạm xe (báo trạm, tỉnh đang có nhân viên làm việc); màn Tuyến xe không gọi API này. */
const EMPLOYEE_READ = ['manage_hr', 'manage_accounts', 'manage_stations'] as const;
/** Quyền Đặt vé / Trung chuyển: được đọc hồ sơ CỦA CHÍNH MÌNH (trạm / khu vực) để màn Đặt vé giới hạn bộ lọc. */
const SELF_READ = ['book_ticket', 'sell_ticket', 'view_transship', 'transship_pickup', 'transship_assign', 'print_transship_list', 'print_transship_ticket'] as const;

// Tham số tùy chọn của GET /admin/employees: không gửi gì = trả hết như cũ; có `limit` thì cắt trang (`offset` bắt đầu từ 0), `q` lọc theo mã / tên / SĐT / tài khoản.
class ListQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  // C31: bộ lọc phía server (cùng quy tắc limit / q / X-Total-Count).
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(32767) employee_type_id?: number;
  @IsOptional() @IsString() @MaxLength(50) status_code?: string;
  /** Trạm làm việc: gán lẻ HOẶC trạm của khu vực đang gán (như `worksAtStation` của frontend). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_ID) station_id?: number;
  @IsOptional() @IsString() @MaxLength(32) region_key?: string;
  /** `1` = không có trạm lẫn khu vực. */
  @IsOptional() @IsIn(['1']) unassigned?: string;
  /** `1` = chỉ nhân viên chưa có tài khoản (ô chọn khi tạo tài khoản). */
  @IsOptional() @IsIn(['1']) without_account?: string;
  /** Danh sách mã nhân viên cách nhau dấu phẩy (tối đa 200). */
  @IsOptional() @Matches(/^\d{1,15}(,\d{1,15}){0,199}$/, { message: 'ids phải là danh sách số cách nhau dấu phẩy.' }) ids?: string;
}

// Body tạo / sửa nhân viên: loại, họ tên, liên hệ, bằng lái, ngày vào / nghỉ, trạng thái, trạm làm việc (có trạm chính), khu vực phụ trách.
class EmployeeBody {
  @IsInt() @Min(1) @Max(32767) employee_type_id: number;
  @IsString() @MinLength(1) @MaxLength(200) full_name: string;
  @IsOptional() @IsString() @MaxLength(30) phone_number?: string | null;
  @IsOptional() @IsString() @MaxLength(200) email?: string | null;
  @IsOptional() @IsString() @MaxLength(500) address?: string | null;
  @IsOptional() @IsString() @MaxLength(50) license?: string | null;
  @IsOptional() @IsString() @MaxLength(10) license_expiry?: string | null;
  @IsOptional() @IsString() @MaxLength(10) hired_date?: string | null;
  @IsOptional() @IsString() @MaxLength(10) left_date?: string | null;
  @IsString() @MinLength(1) @MaxLength(50) status_code: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  @IsArray() @ArrayMaxSize(500) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) station_ids: number[];
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) primary_station_id?: number | null;
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(32, { each: true }) region_keys: string[];
  @IsOptional() @IsString() @MaxLength(500) reason?: string | null;
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateEmployee extends PartialType(EmployeeBody) {
  @IsOptional() @IsISO8601() expected_updated_at?: string; // C1
}

const EMP_INCLUDE = {
  user: { select: { user_id: true, username: true } },
  stations: { where: { valid_to: null } },
  regions: { where: { valid_to: null }, include: { region: { select: { code: true, sort_order: true } } } },
} as const;
type EmpRow = Employee & {
  user: { user_id: string; username: string } | null;
  stations: EmployeeStation[];
  regions: (EmployeeScopeRegion & { region: { code: string; sort_order: number } })[];
};

const primaryOf = (e: { stations: EmployeeStation[] }) => {
  const p = e.stations.find((s) => s.is_primary);
  return p ? Number(p.station_id) : null;
};

const view = (e: EmpRow) => ({
  id: Number(e.id),
  employee_code: e.employee_code,
  employee_type_id: e.employee_type_id,
  full_name: e.full_name,
  phone_number: e.phone_number,
  email: e.email,
  address: e.address,
  license: e.license,
  license_expiry: fmtDate(e.license_expiry),
  hired_date: fmtDate(e.hired_date),
  left_date: fmtDate(e.left_date),
  status_code: e.status_code,
  note: e.note,
  created_at: e.created_at.toISOString(),
  updated_at: e.updated_at.toISOString(),
  user_id: e.user?.user_id ?? null,
  username: e.user?.username ?? null,
  station_ids: e.stations.map((s) => Number(s.station_id)).sort((a, b) => a - b),
  primary_station_id: primaryOf(e),
  region_keys: [...e.regions].sort((a, b) => a.region.sort_order - b.region.sort_order).map((r) => r.region.code),
});

/** Ngày YYYY-MM-DD hoặc rỗng → Date (UTC) | null; sai định dạng → 422 kèm tên trường. */
function dateField(v: string | null | undefined, label: string): Date | null {
  const s = blankToNull(v);
  if (!s) return null;
  const d = parseDate(s);
  if (!d) throw invalid('INVALID_DATE', `${label} không hợp lệ.`);
  return d;
}

// Nghiệp vụ Nhân viên (ERD nhân sự v3.1): danh sách, thêm / sửa kèm trạm làm việc, khu vực, lịch sử đổi loại / trạng thái; áp quy tắc "ai sửa ai".
@Injectable()
export class EmployeesService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Danh sách nhân viên (kèm tên tài khoản, trạm, khu vực, trạng thái).
  // Có `limit`/`q`: trả đúng trang đó và tổng số dòng khớp (để FE chia trang); không có thì như cũ, trả hết.
  async list(q: ListQuery = {}) {
    const s = q.q?.trim();
    const and: Prisma.EmployeeWhereInput[] = [];
    if (s) and.push({ OR: [
      { employee_code: { contains: s, mode: 'insensitive' } }, { full_name: { contains: s, mode: 'insensitive' } },
      { phone_number: { contains: s } }, { user: { is: { username: { contains: s, mode: 'insensitive' } } } },
    ] });
    if (q.employee_type_id != null) and.push({ employee_type_id: q.employee_type_id });
    if (q.status_code) and.push({ status_code: q.status_code });
    if (q.station_id != null) {
      const st = await this.db.station.findUnique({ where: { id: BigInt(q.station_id) }, select: { region_id: true } });
      and.push({ OR: [
        { stations: { some: { station_id: BigInt(q.station_id), valid_to: null } } },
        ...(st ? [{ regions: { some: { region_id: st.region_id, valid_to: null } } }] : []),
      ] });
    }
    if (q.region_key) and.push({ regions: { some: { valid_to: null, region: { code: q.region_key } } } });
    if (q.unassigned) and.push({ stations: { none: { valid_to: null } }, regions: { none: { valid_to: null } } });
    if (q.without_account) and.push({ user: { is: null } });
    if (q.ids) and.push({ id: { in: q.ids.split(',').map(BigInt) } });
    const where: Prisma.EmployeeWhereInput | undefined = and.length ? { AND: and } : undefined;
    const [rows, total] = await Promise.all([
      this.db.employee.findMany({ where, orderBy: { id: 'asc' }, include: EMP_INCLUDE, ...(q.limit ? { take: q.limit, skip: q.offset ?? 0 } : {}) }),
      q.limit || where ? this.db.employee.count({ where }) : Promise.resolve(null),
    ]);
    return { items: rows.map(view), total };
  }

  // Một nhân viên theo id (A4): cùng dữ liệu như phần tử của danh sách.
  async one(id: number) {
    const e = await this.get(this.db, BigInt(id));
    if (!e) throw notFound('Không tìm thấy nhân viên.');
    return view(e);
  }

  // Danh mục trạng thái làm việc (đang làm / tạm ngưng / nghỉ việc) và cờ khóa tài khoản.
  async statuses() {
    return (await this.db.employmentStatus.findMany({ orderBy: { sort_order: 'asc' } })).map((s) => ({ code: s.code, name: s.name, locks_account: s.locks_account, is_system: s.is_system, sort_order: s.sort_order }));
  }

  // Đọc một nhân viên kèm quan hệ cần hiển thị (tài khoản, trạm còn hiệu lực, khu vực, trạng thái).
  private get(tx: Db, id: bigint) {
    return tx.employee.findUnique({ where: { id }, include: EMP_INCLUDE });
  }

  /**
   * Nhân viên đang là tài xế / phụ xe mặc định của xe thì không đổi sang loại không còn hợp lệ (tài xế = loại có bằng lái, phụ xe = loại mã 'helper';
   * cùng tiêu chí với VehiclesService.staff và trigger vehicles_staff_check) — nếu không, xe giữ người sai loại mà DB không bắt được.
   */
  private async assertVehicleStaffStillValid(tx: Db, cur: EmpRow, next: { requires_license: boolean; code: string }) {
    const plates = async (where: { default_driver_id: bigint } | { default_helper_id: bigint }) =>
      (await tx.vehicle.findMany({ where, orderBy: { plate: 'asc' }, select: { plate: true } })).map((v) => v.plate);
    const asDriver = next.requires_license ? [] : await plates({ default_driver_id: cur.id });
    const asHelper = next.code === 'helper' ? [] : await plates({ default_helper_id: cur.id });
    const used = [...asDriver, ...asHelper];
    if (used.length) throw conflict('IN_USE', `Không thể đổi loại nhân viên "${cur.full_name}": đang là ${asDriver.length ? 'tài xế' : 'phụ xe'} mặc định của ${used.length} xe (${used.slice(0, 3).join(', ')}${used.length > 3 ? ', …' : ''}). Hãy bỏ gán ở màn Quản lý xe trước.`);
  }

  /**
   * Kiểm tra + ghi một hồ sơ (tạo: cur = null). Thứ tự: quyền sửa người này → dữ liệu hợp lệ → quyền / phạm vi được cấp → lý do → ghi.
   * `b` đã gộp với hồ sơ hiện có (PATCH một phần).
   */
  private async save(ctx: AuthCtx, tx: Db, cur: EmpRow | null, b: EmployeeBody) {
    const full_name = cleanName(b.full_name);
    if (!full_name) throw invalid('NAME_REQUIRED', 'Nhập họ tên nhân viên.');
    const email = blankToNull(b.email);
    if (email && emailError(email)) throw invalid('INVALID_EMAIL', 'Email không hợp lệ.');

    // ---- loại nhân viên: tồn tại, còn dùng (chỉ khi gán mới / đổi), nhóm HR chỉ admin gốc, trần ủy quyền ----
    const type = await tx.employeeType.findUnique({ where: { id: b.employee_type_id } });
    if (!type) throw invalid('TYPE_REQUIRED', 'Chọn loại nhân viên.');
    const typeChanged = !cur || cur.employee_type_id !== type.id;
    if (cur && typeChanged) await this.assertVehicleStaffStillValid(tx, cur, type);
    if (typeChanged) {
      if (!type.is_active) throw conflict('TYPE_INACTIVE', 'Loại nhân viên này đã ngừng dùng.');
      if (!ctx.isAdmin && (await isProtectedType(tx, type.id))) throw forbidden('Chỉ quản trị gốc mới được tạo hoặc gán loại nhân viên nhóm Nhân sự.');
      await assertCeiling(tx, ctx, minus(await typePermissions(tx, type.id), cur ? await typePermissions(tx, cur.employee_type_id) : []));
    }

    // ---- bằng lái (trigger T1 của ERD): loại có requires_license thì bắt buộc hạng + hạn ----
    const license = blankToNull(b.license);
    const license_expiry = dateField(b.license_expiry, 'Hạn bằng lái');
    if (type.requires_license && (!license || !license_expiry)) throw invalid('LICENSE_REQUIRED', 'Loại này bắt buộc nhập hạng và hạn bằng lái.');

    // ---- trạng thái + ngày ----
    const status = await tx.employmentStatus.findUnique({ where: { code: b.status_code } });
    if (!status) throw invalid('STATUS_INVALID', 'Trạng thái không hợp lệ.');
    const hired_date = dateField(b.hired_date, 'Ngày vào làm');
    const left_date = dateField(b.left_date, 'Ngày nghỉ việc');
    if ((status.code === 'left') !== !!left_date) throw invalid('LEFT_DATE', 'Ngày nghỉ việc chỉ có khi trạng thái là Nghỉ việc.');
    if (left_date && hired_date && left_date < hired_date) throw invalid('LEFT_BEFORE_HIRED', 'Ngày nghỉ việc phải sau ngày vào làm.');

    // ---- trạm (employee_stations) + khu vực (employee_scope_regions) ----
    const stationIds = [...new Set(b.station_ids)];
    const primary = b.primary_station_id ?? null;
    if (stationIds.length ? primary == null || !stationIds.includes(primary) : primary != null) throw invalid('PRIMARY_STATION', 'Có trạm thì phải có đúng một trạm chính trong các trạm đã chọn.');
    if (stationIds.length && (await tx.station.count({ where: { id: { in: stationIds.map(BigInt) } } })) !== stationIds.length) throw invalid('INVALID_STATION', 'Trạm không tồn tại.');
    const regionKeys = [...new Set(b.region_keys)];
    const regions = regionKeys.length ? await tx.region.findMany({ where: { code: { in: regionKeys } } }) : [];
    if (regions.length !== regionKeys.length) throw invalid('INVALID_REGION', 'Khu vực không tồn tại.');
    const regionIds = regions.map((r) => Number(r.id));

    const curStationIds = cur?.stations.map((s) => Number(s.station_id)) ?? [];
    const curPrimary = cur ? primaryOf(cur) : null;
    const curRegionIds = cur?.regions.map((r) => Number(r.region_id)) ?? [];
    const stationsChanged = !!cur && (!sameSet(stationIds, curStationIds) || primary !== curPrimary);
    const regionsChanged = !!cur && !sameSet(regionIds, curRegionIds);
    const statusChanged = !!cur && cur.status_code !== status.code;

    // ---- lý do: bắt buộc khi sửa hồ sơ đã có mà đổi loại, trạm (kể cả trạm chính), khu vực, hoặc sang trạng thái khác working ----
    const reason = blankToNull(b.reason);
    if (cur && (typeChanged || stationsChanged || regionsChanged || (statusChanged && status.code !== 'working')) && !reason) {
      throw invalid('REASON_REQUIRED', 'Nhập lý do khi đổi loại, trạm, khu vực hoặc trạng thái.');
    }
    // ERD g: trạm / khu vực MỚI thêm phải nằm trong tập trạm xem được của người thao tác.
    await assertScope(tx, ctx, minus(stationIds, curStationIds), minus(regionIds, curRegionIds));

    const now = new Date();
    const closeAt = (from: Date) => (from > now ? from : now); // đồng hồ app lệch DB vài ms không được làm valid_to < valid_from (CHECK)
    const data = { full_name, phone_number: blankToNull(b.phone_number), email, address: blankToNull(b.address), license, license_expiry, hired_date, left_date, note: blankToNull(b.note) };
    const profileBefore = cur && { full_name: cur.full_name, phone_number: cur.phone_number, email: cur.email, address: cur.address, license: cur.license, license_expiry: fmtDate(cur.license_expiry), hired_date: fmtDate(cur.hired_date), left_date: fmtDate(cur.left_date), note: cur.note };
    const profileAfter = { ...data, license_expiry: fmtDate(license_expiry), hired_date: fmtDate(hired_date), left_date: fmtDate(left_date) };

    let emp: Employee;
    if (!cur) {
      const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('employee_code_seq') AS n`;
      emp = await tx.employee.create({ data: { ...data, employee_type_id: type.id, status_code: status.code, employee_code: employeeCode(n), created_by: ctx.userId, updated_by: ctx.userId } });
      await tx.employeeTypeHistory.create({ data: { employee_id: emp.id, employee_type_id: type.id, valid_from: now, changed_by: ctx.userId } });
      await tx.employeeStatusHistory.create({ data: { employee_id: emp.id, status_code: status.code, valid_from: now, changed_by: ctx.userId } });
      await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'employee', entity_id: String(emp.id), summary: `Thêm nhân viên ${emp.employee_code} — ${full_name}`, detail: { type: type.code, status: status.code } }, tx);
    } else {
      emp = await tx.employee.update({ where: { id: cur.id }, data: { ...data, employee_type_id: type.id, status_code: status.code, updated_by: ctx.userId } });
      const changedFields = Object.keys(profileAfter).filter((k) => (profileBefore as Record<string, unknown>)[k] !== (profileAfter as Record<string, unknown>)[k]);
      if (changedFields.length) {
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'employee', entity_id: String(cur.id), summary: `Sửa hồ sơ nhân viên ${cur.employee_code}`, detail: { fields: changedFields, before: profileBefore, after: profileAfter } }, tx);
      }
      if (typeChanged) {
        await tx.employeeTypeHistory.updateMany({ where: { employee_id: cur.id, valid_to: null }, data: { valid_to: now } });
        await tx.employeeTypeHistory.create({ data: { employee_id: cur.id, employee_type_id: type.id, valid_from: now, reason, changed_by: ctx.userId } });
        await this.activity.log(ctx, { category: 'admin', event_type: 'type_change', entity: 'employee', entity_id: String(cur.id), summary: `Đổi loại nhân viên ${cur.employee_code}`, detail: { from: cur.employee_type_id, to: type.id, reason } }, tx);
      }
      if (statusChanged) {
        await tx.employeeStatusHistory.updateMany({ where: { employee_id: cur.id, valid_to: null }, data: { valid_to: now } });
        await tx.employeeStatusHistory.create({ data: { employee_id: cur.id, status_code: status.code, valid_from: now, reason, changed_by: ctx.userId } });
        await this.activity.log(ctx, { category: 'admin', event_type: 'status_change', entity: 'employee', entity_id: String(cur.id), summary: `Đổi trạng thái nhân viên ${cur.employee_code}: ${cur.status_code} → ${status.code}`, detail: { from: cur.status_code, to: status.code, reason } }, tx);
        // Sang trạng thái khóa tài khoản (nghỉ việc, tạm ngưng...): thu hồi mọi phiên của tài khoản (ERD: revoke_reason = employee_status).
        if (status.locks_account && cur.user) await revokeSessions(tx, cur.user.user_id, 'employee_status');
      }
    }

    // Trạm: dòng bỏ → đóng (valid_to); trạm mới hoặc đổi cờ trạm chính → mở dòng mới. Đóng trước khi mở để UNIQUE (employee, trạm chính) không vướng.
    const kept = new Set<number>();
    for (const s of cur?.stations ?? []) {
      const id = Number(s.station_id);
      if (stationIds.includes(id) && s.is_primary === (id === primary)) kept.add(id);
      else await tx.employeeStation.update({ where: { id: s.id }, data: { valid_to: closeAt(s.valid_from), reason } });
    }
    const openStations = stationIds.filter((id) => !kept.has(id));
    if (openStations.length) {
      await tx.employeeStation.createMany({ data: openStations.map((id) => ({ employee_id: emp.id, station_id: BigInt(id), is_primary: id === primary, valid_from: now, reason, changed_by: ctx.userId })) });
    }
    if (stationsChanged) {
      await this.activity.log(ctx, { category: 'admin', event_type: 'station_change', entity: 'employee_stations', entity_id: String(emp.id), summary: `Đổi trạm làm việc của ${emp.employee_code}`, detail: { from: { station_ids: curStationIds, primary: curPrimary }, to: { station_ids: stationIds, primary }, reason } }, tx);
    }

    // Khu vực được xem: cùng cách.
    for (const r of cur?.regions ?? []) {
      if (!regionIds.includes(Number(r.region_id))) await tx.employeeScopeRegion.update({ where: { id: r.id }, data: { valid_to: closeAt(r.valid_from), reason } });
    }
    const addRegions = minus(regionIds, curRegionIds);
    if (addRegions.length) await tx.employeeScopeRegion.createMany({ data: addRegions.map((id) => ({ employee_id: emp.id, region_id: BigInt(id), valid_from: now, reason, changed_by: ctx.userId })) });
    if (regionsChanged) {
      await this.activity.log(ctx, { category: 'admin', event_type: 'scope_change', entity: 'employee_scope_regions', entity_id: String(emp.id), summary: `Đổi khu vực được xem của ${emp.employee_code}`, detail: { from: curRegionIds, to: regionIds, reason } }, tx);
    }
    return emp.id;
  }

  // Tạo nhân viên trong một giao dịch (mã NV tự cấp từ dãy chung).
  async create(ctx: AuthCtx, b: EmployeeBody) {
    return this.db.$transaction(async (tx) => {
      const id = await this.save(ctx, tx, null, b);
      return view((await this.get(tx, id))!);
    });
  }

  // Sửa nhân viên: không ai tự sửa chính mình, nhóm HR chỉ admin gốc sửa, đổi loại / trạng thái ghi lịch sử, đổi trạm / khu vực đóng bản ghi cũ (valid_to).
  async update(ctx: AuthCtx, id: number, b: UpdateEmployee) {
    return this.db.$transaction(async (tx) => {
      const cur = await this.get(tx, BigInt(id));
      if (!cur) throw notFound('Không tìm thấy nhân viên.');
      assertFresh(cur.updated_at, b.expected_updated_at);
      // ERD b: không ai tự sửa chính mình; ERD c: nhóm được bảo vệ (loại có quyền protects_holder) chỉ admin gốc sửa.
      if (ctx.employeeId === id) throw forbidden('Bạn không thể tự sửa hồ sơ của chính mình.');
      if (!ctx.isAdmin && (await isProtectedType(tx, cur.employee_type_id))) throw forbidden('Hồ sơ nhóm Nhân sự chỉ quản trị gốc mới được sửa.');
      const merged: EmployeeBody = {
        employee_type_id: b.employee_type_id ?? cur.employee_type_id,
        full_name: b.full_name ?? cur.full_name,
        phone_number: b.phone_number === undefined ? cur.phone_number : b.phone_number,
        email: b.email === undefined ? cur.email : b.email,
        address: b.address === undefined ? cur.address : b.address,
        license: b.license === undefined ? cur.license : b.license,
        license_expiry: b.license_expiry === undefined ? fmtDate(cur.license_expiry) : b.license_expiry,
        hired_date: b.hired_date === undefined ? fmtDate(cur.hired_date) : b.hired_date,
        left_date: b.left_date === undefined ? fmtDate(cur.left_date) : b.left_date,
        status_code: b.status_code ?? cur.status_code,
        note: b.note === undefined ? cur.note : b.note,
        station_ids: b.station_ids ?? cur.stations.map((s) => Number(s.station_id)),
        primary_station_id: b.primary_station_id === undefined ? primaryOf(cur) : b.primary_station_id,
        region_keys: b.region_keys ?? cur.regions.map((r) => r.region.code),
        reason: b.reason,
      };
      await this.save(ctx, tx, cur, merged);
      return view((await this.get(tx, cur.id))!);
    });
  }
}

// Route /api/admin/employees và employment-statuses: đọc cho người làm nhân sự, ghi cần manage_hr.
@Controller('admin')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @RequirePermission(...HR_READ) @Get('employment-statuses')
  statuses() { return this.employees.statuses(); }
  // Người không có quyền nhân sự (nhân viên bán vé / trung chuyển) vẫn gọi được nhưng CHỈ nhận hồ sơ của chính mình: màn Đặt vé cần trạm / khu vực của người đăng nhập để giới hạn bộ lọc (C31); không lộ nhân viên khác.
  @AnyStaff() @Get('employees')
  async list(@Auth() ctx: AuthCtx, @Query() q: ListQuery, @Res({ passthrough: true }) res: Response) {
    const hr = ctx.isAdmin || EMPLOYEE_READ.some((k) => ctx.permissions.includes(k));
    if (!hr && !SELF_READ.some((k) => ctx.permissions.includes(k))) throw forbidden();
    const { items, total } = await this.employees.list(hr ? q : { ids: ctx.employeeId == null ? '0' : String(ctx.employeeId) });
    if (total != null) res.setHeader('X-Total-Count', String(total)); // FE đọc để chia trang
    return items;
  }
  @RequirePermission(...EMPLOYEE_READ) @Get('employees/:id')
  one(@Param('id', new IdPipe(MAX_ID)) id: number) { return this.employees.one(id); }
  @RequirePermission('manage_hr') @Post('employees')
  create(@Auth() ctx: AuthCtx, @Body() b: EmployeeBody) { return this.employees.create(ctx, b); }
  @RequirePermission('manage_hr') @Patch('employees/:id')
  update(@Auth() ctx: AuthCtx, @Param('id', new IdPipe(MAX_ID)) id: number, @Body() b: UpdateEmployee) { return this.employees.update(ctx, id, b); }
}
