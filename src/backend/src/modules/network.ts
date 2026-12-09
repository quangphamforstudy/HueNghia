// Module Mạng lưới tuyến (Tỉnh / Trạm xe / Điểm dừng / Hướng / Tuyến xe) — hợp đồng ở
// src/frontend/entities/network/api/networkApi.ts, dữ liệu theo Plan/station-erd.mmd + Plan/route-erd.mmd.
// Quy tắc: kiểm tra trong MỘT giao dịch; mã (`code`) luôn do backend sinh (khoá tư vấn chống hai người cùng nhận một mã);
// xoá thật nhưng CHẶN CỨNG khi còn được tham chiếu (409 IN_USE, câu chữ khớp entities/network/model/usage.ts).
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post } from '@nestjs/common';
import { PartialType } from '@nestjs/mapped-types';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Direction, DirectionViaRegion, Region, Route, StopStation, Station } from '@prisma/client';
import { Db, PrismaService, isUniqueViolation } from '../prisma.service';
import { assertFresh, conflict, invalid, notFound } from '../common/api-error';
import { ActivityService } from '../common/activity';
import { Auth, AuthCtx, RequirePermission, TRIP_SCREEN } from '../common/auth';
import { IdPipe } from '../common/id.pipe';
import { BulkIds, bulk } from '../common/bulk';
import { blankToNull } from '../common/rules';
import { inUseMessage } from '../common/transport-rules';
import { releaseOrphanPrices, trimFramesToRoute } from '../common/pricing-sync';
import { copyLabel, directionCode, directionError, directionPath, normalizeAbbr, regionCode, routeStationsError, shortList, stationCode, stopCode } from '../common/network-rules';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const LOCK_KEY = 7_426_001; // khoá tư vấn cho mọi thao tác sinh mã / xếp thứ tự của module
const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ');
// Các cột tên là citext: so bằng thường đã không phân biệt hoa thường ở DB. KHÔNG dùng mode 'insensitive' (sinh ILIKE: "_" và "%" thành ký tự đại diện → báo trùng sai).
const same = (name: string) => ({ equals: name });
const ids = (xs: number[]) => [...new Set(xs)];
const lock = (tx: Db) => tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;

// ---------- chung ----------

interface Audited { created_at: Date; updated_at: Date; created_by: string | null; updated_by: string | null }

/** Ghép tên người tạo / sửa (họ tên nhân viên, không có thì username) vào danh sách bản ghi. */
async function auditOf(db: Db, rows: Audited[]) {
  const uids = [...new Set(rows.flatMap((r) => [r.created_by, r.updated_by]).filter((x): x is string => !!x))];
  const users = uids.length ? await db.user.findMany({ where: { user_id: { in: uids } }, select: { user_id: true, username: true, employee: { select: { full_name: true, employee_code: true } } } }) : [];
  const name = new Map(users.map((u) => [u.user_id, u.employee?.full_name ?? u.username]));
  const code = new Map(users.map((u) => [u.user_id, u.employee?.employee_code ?? null])); // admin gốc (không có nhân viên) → null
  return (r: Audited) => ({
    updated_by_code: code.get(r.updated_by ?? '') ?? null,
    created_at: r.created_at.toISOString(),
    updated_at: r.updated_at.toISOString(),
    created_by_name: name.get(r.created_by ?? '') ?? null,
    updated_by_name: name.get(r.updated_by ?? '') ?? null,
  });
}

/** Đổi chỗ sort_order với mục liền kề (theo thứ tự sort_order) trong `group`; đã ở đầu / cuối thì không làm gì. */
async function swapOrder(group: { id: bigint; sort_order: number }[], id: bigint, delta: number, write: (id: bigint, order: number) => Promise<unknown>) {
  const sorted = [...group].sort((a, b) => a.sort_order - b.sort_order || Number(a.id - b.id));
  const me = sorted.find((x) => x.id === id);
  const other = sorted[sorted.indexOf(me!) + delta];
  if (!me || !other) return;
  await write(me.id, other.sort_order);
  await write(other.id, me.sort_order);
}

const nextOrder = async (max: Promise<{ _max: { sort_order: number | null } }>) => ((await max)._max.sort_order ?? -1) + 1;

// Body đổi thứ tự: delta = -1 (lên) hoặc +1 (xuống).
class MoveBody {
  @IsIn([-1, 1]) delta: -1 | 1;
}

// ---------- Tỉnh (regions) ----------

// Body tạo / sửa tỉnh: tên + bật / tắt.
class RegionBody {
  @IsString() @MinLength(1) @MaxLength(100) name: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateRegion extends PartialType(RegionBody) {
  @IsOptional() @IsISO8601() expected_updated_at?: string; // C1
}

// Nghiệp vụ tỉnh / khu vực: đọc / thêm / sửa / xóa trong giao dịch, ghi nhật ký, kiểm trùng và ràng buộc.
@Injectable()
export class RegionsService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Chuyển tỉnh sang JSON trả về frontend, kèm người tạo / sửa và thời điểm (auditOf).
  private async view(db: Db, rows: Region[]) {
    const audit = await auditOf(db, rows);
    return rows.map((r) => ({ id: Number(r.id), code: r.code, name: r.name, active: r.active, sort_order: r.sort_order, ...audit(r) }));
  }

  // Danh sách tỉnh / khu vực theo thứ tự hiển thị, kèm dữ liệu liên quan để frontend hiển thị.
  async list() {
    return this.view(this.db, await this.db.region.findMany({ where: { is_system: false }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }] }));
  }

  // Tên tỉnh phải duy nhất (không phân biệt hoa thường); `exceptId` bỏ qua chính tỉnh đang sửa.
  private async assertNameFree(tx: Db, name: string, exceptId?: bigint) {
    if (await tx.region.findFirst({ where: { name: same(name), ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) throw conflict('NAME_EXISTS', 'Tên tỉnh đã tồn tại.');
  }

  // Tạo tỉnh / khu vực: chuẩn hóa dữ liệu, kiểm hợp lệ và trùng, ghi trong một giao dịch và ghi nhật ký.
  async create(ctx: AuthCtx, b: RegionBody) {
    const name = cleanName(b.name);
    if (!name) throw invalid('INVALID_NAME', 'Tên tỉnh không được để trống.');
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx);
        await this.assertNameFree(tx, name);
        const code = regionCode(name, (await tx.region.findMany({ select: { code: true } })).map((r) => r.code));
        const r = await tx.region.create({ data: { code, name, active: b.active ?? true, sort_order: await nextOrder(tx.region.aggregate({ _max: { sort_order: true } })), created_by: ctx.userId, updated_by: ctx.userId } });
        await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'region', entity_id: String(r.id), summary: `Thêm tỉnh ${name} (${code})` }, tx);
        return (await this.view(tx, [r]))[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên tỉnh đã tồn tại.');
      throw e;
    }
  }

  // Sửa tỉnh / khu vực: chỉ cập nhật trường gửi lên, kiểm hợp lệ / trùng và ràng buộc đang dùng, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: UpdateRegion) {
    try {
      return await this.db.$transaction(async (tx) => {
        const cur = await tx.region.findUnique({ where: { id: BigInt(id) } });
        if (!cur) throw notFound('Không tìm thấy tỉnh.');
        assertFresh(cur.updated_at, b.expected_updated_at);
        const name = b.name === undefined ? cur.name : cleanName(b.name);
        if (!name) throw invalid('INVALID_NAME', 'Tên tỉnh không được để trống.');
        if (name.toLowerCase() !== cur.name.toLowerCase()) await this.assertNameFree(tx, name, cur.id);
        if (cur.active && b.active === false) {
          const on = (await tx.station.findMany({ where: { region_id: cur.id, active: true }, orderBy: { sort_order: 'asc' }, select: { name: true } })).map((s) => s.name);
          if (on.length) throw conflict('IN_USE', `Không thể tắt tỉnh "${cur.name}": còn ${on.length} trạm đang bật (${shortList(on)}).`);
        }
        const r = await tx.region.update({ where: { id: cur.id }, data: { name, active: b.active, updated_by: ctx.userId } });
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'region', entity_id: String(id), summary: `Sửa tỉnh ${name}`, detail: { before: { name: cur.name, active: cur.active }, after: { name, active: r.active } } }, tx);
        return (await this.view(tx, [r]))[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên tỉnh đã tồn tại.');
      throw e;
    }
  }

  // Xóa tỉnh / khu vực: chặn nếu đang được nơi khác sử dụng, ghi nhật ký.
  async remove(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await tx.region.findUnique({ where: { id: BigInt(id) } });
      if (!cur) throw notFound('Không tìm thấy tỉnh.');
      const st = (await tx.station.findMany({ where: { region_id: cur.id }, orderBy: { sort_order: 'asc' }, select: { name: true } })).map((s) => s.name);
      if (st.length) throw conflict('IN_USE', inUseMessage(`tỉnh "${cur.name}"`, `đang có ${st.length} trạm`, st));
      const dirs = (await tx.direction.findMany({ where: { OR: [{ from_region_id: cur.id }, { to_region_id: cur.id }, { via: { some: { region_id: cur.id } } }] }, orderBy: { sort_order: 'asc' }, select: { label: true } })).map((d) => d.label);
      if (dirs.length) throw conflict('IN_USE', inUseMessage(`tỉnh "${cur.name}"`, `đang nằm trong ${dirs.length} hướng`, dirs));
      const staff = (await tx.employee.findMany({ where: { regions: { some: { region_id: cur.id, valid_to: null } } }, orderBy: { employee_code: 'asc' }, select: { full_name: true } })).map((e) => e.full_name);
      if (staff.length) throw conflict('IN_USE', inUseMessage(`tỉnh "${cur.name}"`, `đang nằm trong phạm vi xem của ${staff.length} nhân viên`, staff));
      if (await tx.employeeScopeRegion.count({ where: { region_id: cur.id } })) throw conflict('IN_USE', `Không thể xóa tỉnh "${cur.name}": tỉnh đã có lịch sử phạm vi xem của nhân viên. Hãy tắt tỉnh thay vì xóa.`);
      await tx.region.delete({ where: { id: cur.id } });
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'region', entity_id: String(id), summary: `Xóa tỉnh ${cur.name}` }, tx);
    });
  }

  // Đổi thứ tự hiển thị tỉnh / khu vực lên / xuống `delta` vị trí (hoán đổi sort_order với bản ghi kề, dưới khóa toàn cục).
  async move(ctx: AuthCtx, id: number, delta: number) {
    await this.db.$transaction(async (tx) => {
      await lock(tx);
      if (!(await tx.region.findUnique({ where: { id: BigInt(id) }, select: { id: true } }))) throw notFound('Không tìm thấy tỉnh.');
      await swapOrder(await tx.region.findMany({ where: { is_system: false }, select: { id: true, sort_order: true } }), BigInt(id), delta, (i, o) => tx.region.update({ where: { id: i }, data: { sort_order: o, updated_by: ctx.userId } }));
    });
  }
}

// ---------- Trạm xe (stations) ----------

// Body tạo / sửa trạm: tên, tỉnh, địa chỉ, hotline, bật / tắt.
class StationBody {
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsInt() @Min(1) @Max(MAX_ID) region_id: number;
  @IsOptional() @IsString() @MaxLength(500) address?: string | null;
  @IsOptional() @IsString() @MaxLength(50) hotline_cargo?: string | null;
  @IsOptional() @IsString() @MaxLength(50) hotline_ticket?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateStation extends PartialType(StationBody) {
  @IsOptional() @IsISO8601() expected_updated_at?: string; // C1
}

const routesUsing = (tx: Db, stationId: bigint) =>
  tx.route.findMany({
    where: { OR: [{ from: { some: { station_id: stationId } } }, { to: { some: { station_id: stationId } } }, { pickup: { some: { station_id: stationId } } }] },
    orderBy: { sort_order: 'asc' },
    select: { label: true },
  });

// Nghiệp vụ trạm xe: đọc / thêm / sửa / xóa trong giao dịch, ghi nhật ký, kiểm trùng và ràng buộc.
@Injectable()
export class StationsService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Chuyển trạm sang JSON trả về frontend, kèm tỉnh, người tạo / sửa và thời điểm.
  private async view(db: Db, rows: Station[]) {
    const audit = await auditOf(db, rows);
    return rows.map((s) => ({
      id: Number(s.id), code: s.code, name: s.name, address: s.address, region_id: Number(s.region_id),
      hotline_cargo: s.hotline_cargo, hotline_ticket: s.hotline_ticket, active: s.active, sort_order: s.sort_order, ...audit(s),
    }));
  }

  /** C31: số nhân viên CHƯA nghỉ việc đang làm ở từng trạm (trạm gán lẻ + trạm thuộc khu vực đang gán) — màn Trạm xe dùng để chặn xóa / tắt, khỏi tải cả danh sách nhân viên. */
  async staffCounts() {
    const rows = await this.db.$queryRaw<{ station_id: bigint; working_count: number }[]>`
      SELECT s.id AS station_id, count(e.id)::int AS working_count FROM stations s
      LEFT JOIN employees e ON e.status_code <> 'left' AND (
        EXISTS (SELECT 1 FROM employee_stations es WHERE es.employee_id = e.id AND es.station_id = s.id AND es.valid_to IS NULL)
        OR EXISTS (SELECT 1 FROM employee_scope_regions r WHERE r.employee_id = e.id AND r.region_id = s.region_id AND r.valid_to IS NULL))
      WHERE NOT s.is_system GROUP BY s.id ORDER BY s.id`;
    return rows.map((r) => ({ station_id: Number(r.station_id), working_count: r.working_count }));
  }

  // Danh sách trạm xe theo thứ tự hiển thị, kèm dữ liệu liên quan để frontend hiển thị.
  async list() {
    return this.view(this.db, await this.db.station.findMany({ where: { is_system: false }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }] }));
  }

  // Sinh mã trạm kế tiếp của tỉnh: mã tỉnh + số thứ tự chưa dùng (stationCode).
  private async nextCode(tx: Db, region: Region) {
    return stationCode(region.code, (await tx.station.findMany({ where: { region_id: region.id }, select: { code: true } })).map((s) => s.code));
  }

  // Tên trạm phải duy nhất (không phân biệt hoa thường); `exceptId` bỏ qua chính trạm đang sửa.
  private async assertNameFree(tx: Db, name: string, exceptId?: bigint) {
    if (await tx.station.findFirst({ where: { name: same(name), ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) throw conflict('NAME_EXISTS', 'Tên trạm đã tồn tại.');
  }

  // Tạo trạm xe: chuẩn hóa dữ liệu, kiểm hợp lệ và trùng, ghi trong một giao dịch và ghi nhật ký.
  async create(ctx: AuthCtx, b: StationBody) {
    const name = cleanName(b.name);
    if (!name) throw invalid('INVALID_NAME', 'Tên trạm không được để trống.');
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx);
        const region = await tx.region.findUnique({ where: { id: BigInt(b.region_id) } });
        if (!region) throw invalid('INVALID_REGION', 'Tỉnh không tồn tại.');
        await this.assertNameFree(tx, name);
        const s = await tx.station.create({
          data: {
            name, code: await this.nextCode(tx, region), region_id: region.id, address: blankToNull(b.address), hotline_cargo: blankToNull(b.hotline_cargo), hotline_ticket: blankToNull(b.hotline_ticket),
            active: b.active ?? true, sort_order: await nextOrder(tx.station.aggregate({ _max: { sort_order: true } })), created_by: ctx.userId, updated_by: ctx.userId,
          },
        });
        await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'station', entity_id: String(s.id), summary: `Thêm trạm ${name} (${s.code})` }, tx);
        return (await this.view(tx, [s]))[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên trạm đã tồn tại.');
      throw e;
    }
  }

  // Sửa trạm xe: chỉ cập nhật trường gửi lên, kiểm hợp lệ / trùng và ràng buộc đang dùng, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: UpdateStation) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx);
        const cur = await tx.station.findUnique({ where: { id: BigInt(id) } });
        if (!cur) throw notFound('Không tìm thấy trạm.');
        assertFresh(cur.updated_at, b.expected_updated_at);
        const name = b.name === undefined ? cur.name : cleanName(b.name);
        if (!name) throw invalid('INVALID_NAME', 'Tên trạm không được để trống.');
        if (name.toLowerCase() !== cur.name.toLowerCase()) await this.assertNameFree(tx, name, cur.id);
        let code: string | undefined;
        if (b.region_id !== undefined && BigInt(b.region_id) !== cur.region_id) {
          const region = await tx.region.findUnique({ where: { id: BigInt(b.region_id) } });
          if (!region) throw invalid('INVALID_REGION', 'Tỉnh không tồn tại.');
          // Tuyến yêu cầu trạm thuộc đúng tỉnh của hướng ⇒ trạm đang được tuyến dùng thì không đổi tỉnh được.
          const used = (await routesUsing(tx, cur.id)).map((r) => r.label);
          if (used.length) throw conflict('IN_USE', `Không thể đổi tỉnh của trạm "${cur.name}": đang được ${used.length} tuyến dùng (${shortList(used)}).`);
          code = await this.nextCode(tx, region); // mã = mã tỉnh + số thứ tự ⇒ cấp lại theo tỉnh mới
        }
        const s = await tx.station.update({
          where: { id: cur.id },
          data: {
            name, code, region_id: b.region_id === undefined ? undefined : BigInt(b.region_id), active: b.active, updated_by: ctx.userId,
            address: b.address === undefined ? undefined : blankToNull(b.address),
            hotline_cargo: b.hotline_cargo === undefined ? undefined : blankToNull(b.hotline_cargo),
            hotline_ticket: b.hotline_ticket === undefined ? undefined : blankToNull(b.hotline_ticket),
          },
        });
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'station', entity_id: String(id), summary: `Sửa trạm ${name}`, detail: { before: { name: cur.name, active: cur.active, region_id: Number(cur.region_id) }, after: { name, active: s.active, region_id: Number(s.region_id) } } }, tx);
        return (await this.view(tx, [s]))[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên trạm đã tồn tại.');
      throw e;
    }
  }

  // Xóa trạm xe: chặn nếu đang được nơi khác sử dụng, ghi nhật ký.
  async remove(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await tx.station.findUnique({ where: { id: BigInt(id) } });
      if (!cur) throw notFound('Không tìm thấy trạm.');
      const routes = (await routesUsing(tx, cur.id)).map((r) => r.label);
      if (routes.length) throw conflict('IN_USE', inUseMessage(`trạm "${cur.name}"`, `đang được ${routes.length} tuyến dùng`, routes));
      const staff = (await tx.employee.findMany({ where: { stations: { some: { station_id: cur.id, valid_to: null } } }, orderBy: { employee_code: 'asc' }, select: { full_name: true } })).map((e) => e.full_name);
      if (staff.length) throw conflict('IN_USE', inUseMessage(`trạm "${cur.name}"`, `đang có ${staff.length} nhân viên làm việc`, staff));
      // Lịch sử trạm của nhân viên (dòng đã đóng) giữ khoá ngoại tới trạm: đã từng có người làm thì không xoá được, chỉ tắt.
      if (await tx.employeeStation.count({ where: { station_id: cur.id } })) throw conflict('IN_USE', `Không thể xóa trạm "${cur.name}": trạm đã có lịch sử làm việc của nhân viên. Hãy tắt trạm thay vì xóa.`);
      await tx.station.delete({ where: { id: cur.id } }); // điểm dừng của trạm xoá theo (ON DELETE CASCADE)
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'station', entity_id: String(id), summary: `Xóa trạm ${cur.name}` }, tx);
    });
  }

  // Đổi thứ tự hiển thị trạm xe lên / xuống `delta` vị trí (hoán đổi sort_order với bản ghi kề, dưới khóa toàn cục).
  async move(ctx: AuthCtx, id: number, delta: number) {
    await this.db.$transaction(async (tx) => {
      await lock(tx);
      const cur = await tx.station.findUnique({ where: { id: BigInt(id) }, select: { region_id: true } });
      if (!cur) throw notFound('Không tìm thấy trạm.');
      await swapOrder(await tx.station.findMany({ where: { region_id: cur.region_id }, select: { id: true, sort_order: true } }), BigInt(id), delta, (i, o) => tx.station.update({ where: { id: i }, data: { sort_order: o, updated_by: ctx.userId } }));
    });
  }

  /** Trạm đang bật cho các module khác (ô chọn trạm làm việc): theo thứ tự tỉnh rồi thứ tự trạm. */
  async listActive() {
    const rows = await this.db.station.findMany({ where: { active: true, is_system: false }, include: { region: true } });
    rows.sort((a, c) => a.region.sort_order - c.region.sort_order || a.sort_order - c.sort_order);
    return rows.map((s) => ({ id: Number(s.id), name: s.name, region: s.region.code, region_name: s.region.name }));
  }
}

// Controller Stations: gắn route với service, quyền do @RequirePermission khai báo (guard toàn cục kiểm).
@Controller()
export class StationsController {
  constructor(private readonly stations: StationsService) {}

  // Dữ liệu tra cứu cho ô chọn / lọc trạm ở các màn nhân sự và Đặt vé / Trung chuyển (bộ lọc nâng cao liệt kê MỌI trạm, nên nhân viên bán vé cũng đọc được): trạm đang bật, kèm tỉnh (region = mã tỉnh), theo thứ tự tỉnh rồi trạm.
  @RequirePermission('manage_hr', 'manage_accounts', 'view_staff_stats', 'book_ticket', 'sell_ticket', 'view_transship', 'transship_pickup', 'transship_assign', 'print_transship_list', 'print_transship_ticket') @Get('stations')
  list() {
    return this.stations.listActive();
  }
}

// ---------- Điểm dừng (stop_stations) ----------

// Body tạo / sửa điểm dừng: trạm, tên, bật / tắt.
class StopBody {
  @IsInt() @Min(1) @Max(MAX_ID) station_id: number;
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(500) address?: string | null;
  @IsOptional() @IsString() @MaxLength(50) hotline?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateStop extends PartialType(StopBody) {
  @IsOptional() @IsISO8601() expected_updated_at?: string; // C1
}

// Nghiệp vụ điểm dừng của trạm: đọc / thêm / sửa / xóa trong giao dịch, ghi nhật ký, kiểm trùng và ràng buộc.
@Injectable()
export class StopStationsService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Chuyển điểm dừng sang JSON trả về frontend, kèm tên trạm và người tạo / sửa.
  private async view(db: Db, rows: StopStation[]) {
    const audit = await auditOf(db, rows);
    return rows.map((s) => ({ id: Number(s.id), station_id: Number(s.station_id), code: s.code, name: s.name, address: s.address, hotline: s.hotline, active: s.active, sort_order: s.sort_order, ...audit(s) }));
  }

  // Danh sách điểm dừng của trạm theo thứ tự hiển thị, kèm dữ liệu liên quan để frontend hiển thị.
  async list() {
    return this.view(this.db, await this.db.stopStation.findMany({ orderBy: [{ sort_order: 'asc' }, { id: 'asc' }] }));
  }

  // Tên điểm dừng phải duy nhất TRONG một trạm; `exceptId` bỏ qua chính điểm đang sửa.
  private async assertNameFree(tx: Db, stationId: bigint, name: string, exceptId?: bigint) {
    if (await tx.stopStation.findFirst({ where: { station_id: stationId, name: same(name), ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) {
      throw conflict('NAME_EXISTS', 'Điểm dừng đã tồn tại trong trạm này.');
    }
  }

  // Kiểm trạm tồn tại và không phải trạm hệ thống trước khi thêm / sửa điểm dừng.
  private async assertStation(tx: Db, id: number) {
    if (!(await tx.station.findUnique({ where: { id: BigInt(id) }, select: { id: true } }))) throw invalid('INVALID_STATION', 'Trạm xe không tồn tại.');
  }

  // Tạo điểm dừng của trạm: chuẩn hóa dữ liệu, kiểm hợp lệ và trùng, ghi trong một giao dịch và ghi nhật ký.
  async create(ctx: AuthCtx, b: StopBody) {
    const name = cleanName(b.name);
    if (!name) throw invalid('INVALID_NAME', 'Tên điểm dừng không được để trống.');
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx);
        await this.assertStation(tx, b.station_id);
        await this.assertNameFree(tx, BigInt(b.station_id), name);
        const s = await tx.stopStation.create({
          data: {
            station_id: BigInt(b.station_id), name, code: stopCode((await tx.stopStation.findMany({ select: { code: true } })).map((x) => x.code)), address: blankToNull(b.address), hotline: blankToNull(b.hotline),
            active: b.active ?? true, sort_order: await nextOrder(tx.stopStation.aggregate({ _max: { sort_order: true } })), created_by: ctx.userId, updated_by: ctx.userId,
          },
        });
        await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'stop_station', entity_id: String(s.id), summary: `Thêm điểm dừng ${name} (${s.code})` }, tx);
        return (await this.view(tx, [s]))[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Điểm dừng đã tồn tại trong trạm này.');
      throw e;
    }
  }

  // Sửa điểm dừng của trạm: chỉ cập nhật trường gửi lên, kiểm hợp lệ / trùng và ràng buộc đang dùng, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: UpdateStop) {
    try {
      return await this.db.$transaction(async (tx) => {
        const cur = await tx.stopStation.findUnique({ where: { id: BigInt(id) } });
        if (!cur) throw notFound('Không tìm thấy điểm dừng.');
        assertFresh(cur.updated_at, b.expected_updated_at);
        const name = b.name === undefined ? cur.name : cleanName(b.name);
        if (!name) throw invalid('INVALID_NAME', 'Tên điểm dừng không được để trống.');
        const stationId = b.station_id === undefined ? cur.station_id : BigInt(b.station_id);
        if (stationId !== cur.station_id) await this.assertStation(tx, b.station_id!);
        if (stationId !== cur.station_id || name.toLowerCase() !== cur.name.toLowerCase()) await this.assertNameFree(tx, stationId, name, cur.id);
        const s = await tx.stopStation.update({
          where: { id: cur.id },
          data: {
            name, station_id: stationId, active: b.active, updated_by: ctx.userId,
            address: b.address === undefined ? undefined : blankToNull(b.address),
            hotline: b.hotline === undefined ? undefined : blankToNull(b.hotline),
          },
        });
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'stop_station', entity_id: String(id), summary: `Sửa điểm dừng ${name}` }, tx);
        return (await this.view(tx, [s]))[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Điểm dừng đã tồn tại trong trạm này.');
      throw e;
    }
  }

  // Điểm dừng không gắn với tuyến nên xoá tự do.
  async remove(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await tx.stopStation.findUnique({ where: { id: BigInt(id) } });
      if (!cur) throw notFound('Không tìm thấy điểm dừng.');
      await tx.stopStation.delete({ where: { id: cur.id } });
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'stop_station', entity_id: String(id), summary: `Xóa điểm dừng ${cur.name}` }, tx);
    });
  }

  // Đổi thứ tự hiển thị điểm dừng của trạm lên / xuống `delta` vị trí (hoán đổi sort_order với bản ghi kề, dưới khóa toàn cục).
  async move(ctx: AuthCtx, id: number, delta: number) {
    await this.db.$transaction(async (tx) => {
      await lock(tx);
      const cur = await tx.stopStation.findUnique({ where: { id: BigInt(id) }, select: { station_id: true } });
      if (!cur) throw notFound('Không tìm thấy điểm dừng.');
      await swapOrder(await tx.stopStation.findMany({ where: { station_id: cur.station_id }, select: { id: true, sort_order: true } }), BigInt(id), delta, (i, o) => tx.stopStation.update({ where: { id: i }, data: { sort_order: o, updated_by: ctx.userId } }));
    });
  }
}

// ---------- Tuyến xe: kiểu dùng chung với Hướng (routes + route_from/to/pickup_station) ----------

const ROUTE_INCLUDE = { from: true, to: true, pickup: true } as const;
type RouteRow = Route & { from: { station_id: bigint }[]; to: { station_id: bigint }[]; pickup: { station_id: bigint; seq: number }[] };
const asc = (xs: { station_id: bigint }[]) => xs.map((x) => Number(x.station_id)).sort((a, b) => a - b);
const stationsOf = (r: RouteRow) => ({ from: asc(r.from), to: asc(r.to), pickup: [...r.pickup].sort((a, b) => a.seq - b.seq || Number(a.station_id) - Number(b.station_id)).map((x) => Number(x.station_id)) }); // trạm nhận thêm theo THỨ TỰ ĐI (seq)

/** Trạm có thể nhận = trạm nhận thêm HỢP trạm đi và trạm đến (đã tick đi / đến thì nhận tự tick). */
const withEnds = (st: { from: number[]; to: number[]; pickup: number[] }) => [...new Set([...st.from.filter((x) => !st.pickup.includes(x)), ...st.pickup, ...st.to])]; // giữ thứ tự người dùng chọn (seq); trạm đi chưa có thì đặt ĐẦU, trạm đến chưa có thì nối CUỐI (đúng thứ tự xe đi qua)

// ---------- Hướng (directions + direction_via_region) ----------

// Body tạo / sửa hướng đi: tỉnh đi / đến, các tỉnh đi qua, bật / tắt.
class DirectionBody {
  @IsString() @MinLength(1) @MaxLength(200) label: string;
  @IsInt() @Min(1) @Max(MAX_ID) from_region_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) to_region_id: number;
  @IsArray() @ArrayMaxSize(50) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) via_region_ids: number[];
  @IsOptional() @IsBoolean() active?: boolean;
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateDirection extends PartialType(DirectionBody) {
  @IsOptional() @IsISO8601() expected_updated_at?: string; // C1
}

type DirectionRow = Direction & { via: DirectionViaRegion[] };
const DIRECTION_INCLUDE = { via: { orderBy: { seq: 'asc' } } } as const;
const viaIds = (d: DirectionRow) => d.via.map((v) => Number(v.region_id));

// Nghiệp vụ hướng đi: đọc / thêm / sửa / xóa trong giao dịch, ghi nhật ký, kiểm trùng và ràng buộc.
@Injectable()
export class DirectionsService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Chuyển hướng đi sang JSON trả về frontend, kèm tỉnh đi / đến, tỉnh đi qua và nhãn hướng.
  private async view(db: Db, rows: DirectionRow[]) {
    const audit = await auditOf(db, rows);
    return rows.map((d) => ({
      id: Number(d.id), code: d.code, label: d.label, from_region_id: Number(d.from_region_id), to_region_id: Number(d.to_region_id),
      via_region_ids: viaIds(d), active: d.active, sort_order: d.sort_order, ...audit(d),
    }));
  }

  // Danh sách hướng đi theo thứ tự hiển thị, kèm dữ liệu liên quan để frontend hiển thị.
  async list() {
    return this.view(this.db, await this.db.direction.findMany({ orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], include: DIRECTION_INCLUDE }));
  }

  /** Kiểm tra lộ trình, tỉnh tồn tại, rồi trả mã hướng (ghép mã tỉnh). Lộ trình trùng ⇒ trùng mã ⇒ 409. */
  private async codeFor(tx: Db, path: { from: number; via: number[]; to: number }, exceptId?: bigint) {
    const bad = directionError(path.from, path.via, path.to);
    if (bad) throw invalid('INVALID_DIRECTION', bad);
    const full = directionPath(path.from, path.via, path.to);
    const regions = new Map((await tx.region.findMany({ where: { id: { in: full.map(BigInt) } } })).map((r) => [Number(r.id), r.code]));
    if (full.some((id) => !regions.has(id))) throw invalid('INVALID_REGION', 'Tỉnh không tồn tại.');
    const code = directionCode(full.map((id) => regions.get(id)!));
    if (await tx.direction.findFirst({ where: { code, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) throw conflict('ROUTE_EXISTS', 'Lộ trình này đã có hướng.');
    return code;
  }

  // Ghi lại danh sách tỉnh đi qua của hướng (xóa cũ, thêm mới theo thứ tự).
  private writeVia(tx: Db, directionId: bigint, via: number[]) {
    return tx.directionViaRegion.createMany({ data: via.map((r, seq) => ({ direction_id: directionId, region_id: BigInt(r), seq })) });
  }

  // Tạo hướng đi: chuẩn hóa dữ liệu, kiểm hợp lệ và trùng, ghi trong một giao dịch và ghi nhật ký.
  async create(ctx: AuthCtx, b: DirectionBody) {
    const label = cleanName(b.label);
    if (!label) throw invalid('INVALID_NAME', 'Tên hướng không được để trống.');
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx);
        const code = await this.codeFor(tx, { from: b.from_region_id, via: b.via_region_ids, to: b.to_region_id });
        const d = await tx.direction.create({
          data: { code, label, from_region_id: BigInt(b.from_region_id), to_region_id: BigInt(b.to_region_id), active: b.active ?? true, sort_order: await nextOrder(tx.direction.aggregate({ _max: { sort_order: true } })), created_by: ctx.userId, updated_by: ctx.userId },
        });
        await this.writeVia(tx, d.id, b.via_region_ids);
        await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'direction', entity_id: String(d.id), summary: `Thêm hướng ${label} (${code})` }, tx);
        return (await this.view(tx, [(await tx.direction.findUnique({ where: { id: d.id }, include: DIRECTION_INCLUDE }))!]))[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('ROUTE_EXISTS', 'Lộ trình này đã có hướng.');
      throw e;
    }
  }

  // Sửa hướng đi: chỉ cập nhật trường gửi lên, kiểm hợp lệ / trùng và ràng buộc đang dùng, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: UpdateDirection) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx);
        const cur = await tx.direction.findUnique({ where: { id: BigInt(id) }, include: DIRECTION_INCLUDE });
        if (!cur) throw notFound('Không tìm thấy hướng.');
        assertFresh(cur.updated_at, b.expected_updated_at);
        const label = b.label === undefined ? cur.label : cleanName(b.label);
        if (!label) throw invalid('INVALID_NAME', 'Tên hướng không được để trống.');
        const next = { from: b.from_region_id ?? Number(cur.from_region_id), via: b.via_region_ids ?? viaIds(cur), to: b.to_region_id ?? Number(cur.to_region_id) };
        const pathChanged = next.from !== Number(cur.from_region_id) || next.to !== Number(cur.to_region_id) || next.via.join() !== viaIds(cur).join();
        let code: string | undefined;
        if (pathChanged) {
          code = await this.codeFor(tx, next, cur.id);
          await this.assertRoutesFit(tx, cur, directionPath(next.from, next.via, next.to));
          await tx.directionViaRegion.deleteMany({ where: { direction_id: cur.id } });
          await this.writeVia(tx, cur.id, next.via);
        }
        await tx.direction.update({
          where: { id: cur.id },
          data: { label, code, active: b.active, updated_by: ctx.userId, from_region_id: BigInt(next.from), to_region_id: BigInt(next.to) },
        });
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'direction', entity_id: String(id), summary: `Sửa hướng ${label}` }, tx);
        return (await this.view(tx, [(await tx.direction.findUnique({ where: { id: cur.id }, include: DIRECTION_INCLUDE }))!]))[0];
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('ROUTE_EXISTS', 'Lộ trình này đã có hướng.');
      throw e;
    }
  }

  /** Đổi lộ trình mà tuyến của hướng có trạm không còn thuộc lộ trình mới ⇒ chặn (409), vì tuyến sẽ sai ERD. */
  private async assertRoutesFit(tx: Db, d: DirectionRow, path: number[]) {
    const routes = await tx.route.findMany({ where: { direction_id: d.id }, include: ROUTE_INCLUDE, orderBy: { sort_order: 'asc' } });
    if (!routes.length) return;
    const stations = await tx.station.findMany({ where: { id: { in: routes.flatMap((r) => [...r.from, ...r.to, ...r.pickup].map((x) => x.station_id)) } }, select: { id: true, region_id: true } });
    const regionOf = new Map(stations.map((s) => [Number(s.id), Number(s.region_id)]));
    for (const r of routes) {
      if (routeStationsError(stationsOf(r), path, regionOf)) throw conflict('IN_USE', `Không thể đổi lộ trình của hướng "${d.label}": tuyến "${r.label}" có trạm không còn thuộc lộ trình mới.`);
    }
  }

  // Xóa hướng đi: chặn nếu đang được nơi khác sử dụng, ghi nhật ký.
  async remove(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await tx.direction.findUnique({ where: { id: BigInt(id) } });
      if (!cur) throw notFound('Không tìm thấy hướng.');
      const routes = (await tx.route.findMany({ where: { direction_id: cur.id }, orderBy: { sort_order: 'asc' }, select: { label: true } })).map((r) => r.label);
      if (routes.length) throw conflict('IN_USE', inUseMessage(`hướng "${cur.label}"`, `đang có ${routes.length} tuyến`, routes));
      await tx.direction.delete({ where: { id: cur.id } });
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'direction', entity_id: String(id), summary: `Xóa hướng ${cur.label}` }, tx);
    });
  }

  // Đổi thứ tự hiển thị hướng đi lên / xuống `delta` vị trí (hoán đổi sort_order với bản ghi kề, dưới khóa toàn cục).
  async move(ctx: AuthCtx, id: number, delta: number) {
    await this.db.$transaction(async (tx) => {
      await lock(tx);
      if (!(await tx.direction.findUnique({ where: { id: BigInt(id) }, select: { id: true } }))) throw notFound('Không tìm thấy hướng.');
      await swapOrder(await tx.direction.findMany({ select: { id: true, sort_order: true } }), BigInt(id), delta, (i, o) => tx.direction.update({ where: { id: i }, data: { sort_order: o, updated_by: ctx.userId } }));
    });
  }
}

// ---------- Tuyến xe (routes + route_from/to/pickup_station) ----------

// Body tạo / sửa tuyến: hướng, nhãn, mã viết tắt, trạm đi / đến / nhận thêm.
class RouteBody {
  @IsInt() @Min(1) @Max(MAX_ID) direction_id: number;
  @IsString() @MinLength(1) @MaxLength(200) label: string;
  @IsOptional() @IsString() @MaxLength(50) abbr?: string | null;
  @IsOptional() @IsString() @MaxLength(200) vehicle_type?: string | null;
  @IsArray() @ArrayMaxSize(200) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) from_station_ids: number[];
  @IsArray() @ArrayMaxSize(200) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) to_station_ids: number[];
  @IsArray() @ArrayMaxSize(200) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) pickup_station_ids: number[];
  @IsOptional() @IsBoolean() active?: boolean;
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateRoute extends PartialType(RouteBody) {
  @IsOptional() @IsISO8601() expected_updated_at?: string; // C1
}

// Nghiệp vụ tuyến: đọc / thêm / sửa / xóa trong giao dịch, ghi nhật ký, kiểm trùng và ràng buộc.
@Injectable()
export class RoutesService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Chuyển tuyến sang JSON trả về frontend, kèm danh sách trạm đi / đến / nhận thêm.
  private async view(db: Db, rows: RouteRow[]) {
    const audit = await auditOf(db, rows);
    return rows.map((r) => {
      const s = stationsOf(r);
      return {
        id: Number(r.id), direction_id: Number(r.direction_id), label: r.label, abbr: r.abbr, vehicle_type: r.vehicle_type,
        from_station_ids: s.from, to_station_ids: s.to, pickup_station_ids: s.pickup, active: r.active, sort_order: r.sort_order, ...audit(r),
      };
    });
  }

  // Danh sách tuyến theo thứ tự hiển thị, kèm dữ liệu liên quan để frontend hiển thị.
  async list() {
    return this.view(this.db, await this.db.route.findMany({ orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], include: ROUTE_INCLUDE }));
  }

  // Một tuyến theo id (A4).
  async one(id: number) {
    const r = await this.get(this.db, BigInt(id));
    if (!r) throw notFound('Không tìm thấy tuyến.');
    return (await this.view(this.db, [r]))[0];
  }

  // Đọc một tuyến kèm trạm đi / đến / nhận thêm để hiển thị và so sánh khi sửa.
  private get(tx: Db, id: bigint) {
    return tx.route.findUnique({ where: { id }, include: ROUTE_INCLUDE });
  }

  /** Hướng tồn tại và các trạm đúng tỉnh theo lộ trình (CHECK nghiệp vụ của ERD). */
  private async checkStations(tx: Db, directionId: number, s: { from: number[]; to: number[]; pickup: number[] }) {
    const d = await tx.direction.findUnique({ where: { id: BigInt(directionId) }, include: DIRECTION_INCLUDE });
    if (!d) throw invalid('INVALID_DIRECTION', 'Hướng không tồn tại.');
    const all = ids([...s.from, ...s.to, ...s.pickup]);
    const regionOf = new Map((await tx.station.findMany({ where: { id: { in: all.map(BigInt) } }, select: { id: true, region_id: true } })).map((x) => [Number(x.id), Number(x.region_id)]));
    const err = routeStationsError(s, directionPath(Number(d.from_region_id), viaIds(d), Number(d.to_region_id)), regionOf);
    if (err) throw invalid('INVALID_STATIONS', err);
  }

  /** Tên loại xe phải có trong danh mục Loại xe tuyến (chưa xoá); trả đúng tên trong danh mục. */
  private async vehicleTypeName(tx: Db, name: string | null) {
    if (!name) return null;
    // vehicle_types.name là text thường (không phải citext): so không phân biệt hoa thường ở đây, không dùng ILIKE.
    const t = (await tx.vehicleType.findMany({ where: { scope: 'line', deleted_at: null }, select: { name: true } })).find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!t) throw invalid('INVALID_VEHICLE_TYPE', 'Loại xe không tồn tại trong danh mục loại xe tuyến.');
    return t.name;
  }

  // Tên tuyến và mã viết tắt (abbr) phải duy nhất; `exceptId` bỏ qua chính tuyến đang sửa.
  private async assertFree(tx: Db, label: string, abbr: string | null, exceptId?: bigint) {
    const other = exceptId ? { id: { not: exceptId } } : {};
    if (await tx.route.findFirst({ where: { label: same(label), ...other }, select: { id: true } })) throw conflict('NAME_EXISTS', 'Tên tuyến đã tồn tại.');
    if (abbr && (await tx.route.findFirst({ where: { abbr, ...other }, select: { id: true } }))) throw conflict('ABBR_EXISTS', 'Mã tuyến đã được dùng cho tuyến khác.');
  }

  // Ghi lại ba tập trạm của tuyến (đi / đến / nhận thêm): xóa cũ rồi thêm mới trong cùng giao dịch.
  private async writeStations(tx: Db, routeId: bigint, s: { from: number[]; to: number[]; pickup: number[] }) {
    const rows = (xs: number[]) => xs.map((station_id) => ({ route_id: routeId, station_id: BigInt(station_id) }));
    await tx.routeFromStation.deleteMany({ where: { route_id: routeId } });
    await tx.routeToStation.deleteMany({ where: { route_id: routeId } });
    await tx.routePickupStation.deleteMany({ where: { route_id: routeId } });
    await tx.routeFromStation.createMany({ data: rows(s.from) });
    await tx.routeToStation.createMany({ data: rows(s.to) });
    await tx.routePickupStation.createMany({ data: s.pickup.map((station_id, i) => ({ route_id: routeId, station_id: BigInt(station_id), seq: i + 1 })) });
  }

  // Đổi lỗi trùng khóa duy nhất của DB sang lỗi tiếng Việt (mã tuyến hoặc tên tuyến đã dùng).
  private conflictOnUnique(e: unknown) {
    if (!isUniqueViolation(e)) return e;
    return String(e.meta?.target).includes('abbr') ? conflict('ABBR_EXISTS', 'Mã tuyến đã được dùng cho tuyến khác.') : conflict('NAME_EXISTS', 'Tên tuyến đã tồn tại.');
  }

  // Tạo tuyến: chuẩn hóa dữ liệu, kiểm hợp lệ và trùng, ghi trong một giao dịch và ghi nhật ký.
  async create(ctx: AuthCtx, b: RouteBody) {
    const label = cleanName(b.label);
    if (!label) throw invalid('INVALID_NAME', 'Tên tuyến không được để trống.');
    const abbr = normalizeAbbr(b.abbr);
    const st = { from: ids(b.from_station_ids), to: ids(b.to_station_ids), pickup: ids(b.pickup_station_ids) };
    st.pickup = withEnds(st); // trạm đi / đến luôn là trạm có thể nhận (tự tick)
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx);
        await this.checkStations(tx, b.direction_id, st);
        await this.assertFree(tx, label, abbr);
        const r = await tx.route.create({
          data: {
            direction_id: BigInt(b.direction_id), label, abbr, vehicle_type: await this.vehicleTypeName(tx, blankToNull(b.vehicle_type)), active: b.active ?? true,
            sort_order: await nextOrder(tx.route.aggregate({ _max: { sort_order: true } })), created_by: ctx.userId, updated_by: ctx.userId,
          },
        });
        await this.writeStations(tx, r.id, st);
        await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'route', entity_id: String(r.id), summary: `Thêm tuyến ${label}` }, tx);
        return (await this.view(tx, [(await this.get(tx, r.id))!]))[0];
      });
    } catch (e) {
      throw this.conflictOnUnique(e);
    }
  }

  // Sửa tuyến: chỉ cập nhật trường gửi lên, kiểm hợp lệ / trùng và ràng buộc đang dùng, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: UpdateRoute) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx);
        const cur = await this.get(tx, BigInt(id));
        if (!cur) throw notFound('Không tìm thấy tuyến.');
        assertFresh(cur.updated_at, b.expected_updated_at);
        const label = b.label === undefined ? cur.label : cleanName(b.label);
        if (!label) throw invalid('INVALID_NAME', 'Tên tuyến không được để trống.');
        const abbr = b.abbr === undefined ? cur.abbr : normalizeAbbr(b.abbr);
        const was = stationsOf(cur);
        const st = { from: b.from_station_ids ? ids(b.from_station_ids) : was.from, to: b.to_station_ids ? ids(b.to_station_ids) : was.to, pickup: b.pickup_station_ids ? ids(b.pickup_station_ids) : was.pickup };
        st.pickup = withEnds(st);
        const directionId = b.direction_id ?? Number(cur.direction_id);
        const touchesStations = b.direction_id !== undefined || b.from_station_ids || b.to_station_ids || b.pickup_station_ids;
        if (touchesStations) await this.checkStations(tx, directionId, st);
        await this.assertFree(tx, label, abbr, cur.id);
        // Chỉ kiểm tra lại loại xe khi ĐỔI, để tuyến cũ có loại xe đã lỗi thời (bị xoá / đổi tên) vẫn bật tắt, sửa tên được.
        const vt = b.vehicle_type === undefined ? undefined : blankToNull(b.vehicle_type);
        const vehicle_type = vt === undefined ? undefined : vt?.toLowerCase() === cur.vehicle_type?.toLowerCase() ? cur.vehicle_type : await this.vehicleTypeName(tx, vt);
        await tx.route.update({ where: { id: cur.id }, data: { direction_id: BigInt(directionId), label, abbr, vehicle_type, active: b.active, updated_by: ctx.userId } });
        if (touchesStations) {
          await this.writeStations(tx, cur.id, st);
          await trimFramesToRoute(tx, cur.id); // trạm không còn thuộc tuyến → rời khung giá, cặp mồ côi mất giá (ERD_Gia)
        }
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'route', entity_id: String(id), summary: `Sửa tuyến ${label}`, detail: { before: { label: cur.label, active: cur.active }, after: { label, active: b.active ?? cur.active } } }, tx);
        return (await this.view(tx, [(await this.get(tx, cur.id))!]))[0];
      });
    } catch (e) {
      throw this.conflictOnUnique(e);
    }
  }

  // Khung giá xoá theo tuyến (ON DELETE CASCADE), giá của cặp không còn khung nào giữ cũng xoá (ERD_Gia).
  // ponytail: chưa kiểm phơi tham chiếu tuyến; khi phơi hoàn thiện, thêm kiểm tra → 409 IN_USE ngay tại đây.
  async remove(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await tx.route.findUnique({ where: { id: BigInt(id) } });
      if (!cur) throw notFound('Không tìm thấy tuyến.');
      await tx.route.delete({ where: { id: cur.id } });
      await releaseOrphanPrices(tx);
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'route', entity_id: String(id), summary: `Xóa tuyến ${cur.label}` }, tx);
    });
  }

  /** Nhân bản: tên "<tên> (Copy)" duy nhất, mã tuyến để trống (mã là duy nhất), giữ hướng / trạm / loại xe / trạng thái. */
  async duplicate(ctx: AuthCtx, id: number) {
    return this.db.$transaction(async (tx) => {
      await lock(tx);
      const cur = await this.get(tx, BigInt(id));
      if (!cur) throw notFound('Không tìm thấy tuyến.');
      const label = copyLabel(cur.label, (await tx.route.findMany({ select: { label: true } })).map((r) => r.label));
      const r = await tx.route.create({
        data: { direction_id: cur.direction_id, label, abbr: null, vehicle_type: cur.vehicle_type, active: cur.active, sort_order: await nextOrder(tx.route.aggregate({ _max: { sort_order: true } })), created_by: ctx.userId, updated_by: ctx.userId },
      });
      await this.writeStations(tx, r.id, stationsOf(cur));
      await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'route', entity_id: String(r.id), summary: `Nhân bản tuyến ${cur.label} → ${label}` }, tx);
      return (await this.view(tx, [(await this.get(tx, r.id))!]))[0];
    });
  }

  // Đổi thứ tự hiển thị tuyến lên / xuống `delta` vị trí (hoán đổi sort_order với bản ghi kề, dưới khóa toàn cục).
  async move(ctx: AuthCtx, id: number, delta: number) {
    await this.db.$transaction(async (tx) => {
      await lock(tx);
      const cur = await tx.route.findUnique({ where: { id: BigInt(id) }, select: { direction_id: true } });
      if (!cur) throw notFound('Không tìm thấy tuyến.');
      await swapOrder(await tx.route.findMany({ where: { direction_id: cur.direction_id }, select: { id: true, sort_order: true } }), BigInt(id), delta, (i, o) => tx.route.update({ where: { id: i }, data: { sort_order: o, updated_by: ctx.userId } }));
    });
  }
}

// ---------- Controller ----------

// Hai màn đọc được dữ liệu của nhau (màn Tuyến cần tỉnh + trạm; màn Trạm cần tuyến để báo trạm đang được dùng) nên GET nhận MỘT TRONG 2 quyền;
// ghi thì cần đúng quyền của màn: tỉnh / trạm / điểm dừng → manage_stations; hướng / tuyến → manage_routes.
// Màn Quản lý giá cũng cần đọc tuyến / hướng / trạm để dựng form khung giá nên manage_prices được đọc (không được ghi).
const SCREEN = ['manage_stations', 'manage_routes', 'manage_prices'] as const;
const STAFF_READ = ['book_ticket', 'sell_ticket', 'view_transship', 'transship_pickup', 'transship_assign', 'print_transship_list', 'print_transship_ticket'] as const;
const id = () => new IdPipe(MAX_ID);

// Controller Network: gắn route với service, quyền do @RequirePermission khai báo (guard toàn cục kiểm).
@Controller('admin')
export class NetworkController {
  constructor(
    private readonly regions: RegionsService,
    private readonly stations: StationsService,
    private readonly stops: StopStationsService,
    private readonly directions: DirectionsService,
    private readonly routes: RoutesService,
  ) {}

  @RequirePermission(...SCREEN) @Get('regions')
  listRegions() { return this.regions.list(); }
  @RequirePermission('manage_stations') @Post('regions')
  createRegion(@Auth() ctx: AuthCtx, @Body() b: RegionBody) { return this.regions.create(ctx, b); }
  @RequirePermission('manage_stations') @Patch('regions/:id')
  updateRegion(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdateRegion) { return this.regions.update(ctx, i, b); }
  @RequirePermission('manage_stations') @Delete('regions/:id') @HttpCode(204)
  removeRegion(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.regions.remove(ctx, i); }
  @RequirePermission('manage_stations') @Post('regions/:id/move') @HttpCode(204)
  moveRegion(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: MoveBody) { return this.regions.move(ctx, i, b.delta); }

  // Nhân viên bán vé / trung chuyển cũng đọc (không sửa): tờ vé in lấy tổng đài (hotline_ticket) của trạm đi / đến từ danh sách này.
  @RequirePermission(...SCREEN, ...TRIP_SCREEN, ...STAFF_READ) @Get('stations')
  listStations() { return this.stations.list(); }
  @RequirePermission('manage_stations') @Get('stations/staff-counts')
  staffCounts() { return this.stations.staffCounts(); }
  @RequirePermission('manage_stations') @Post('stations')
  createStation(@Auth() ctx: AuthCtx, @Body() b: StationBody) { return this.stations.create(ctx, b); }
  @RequirePermission('manage_stations') @Patch('stations/:id')
  updateStation(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdateStation) { return this.stations.update(ctx, i, b); }
  @RequirePermission('manage_stations') @Delete('stations/:id') @HttpCode(204)
  removeStation(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.stations.remove(ctx, i); }
  @RequirePermission('manage_stations') @Post('stations/delete-many') @HttpCode(200)
  removeStationMany(@Auth() ctx: AuthCtx, @Body() b: BulkIds) { return bulk(b.ids, (i) => this.stations.remove(ctx, i)); }
  @RequirePermission('manage_stations') @Post('stations/:id/move') @HttpCode(204)
  moveStation(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: MoveBody) { return this.stations.move(ctx, i, b.delta); }

  @RequirePermission(...SCREEN) @Get('stop-stations')
  listStops() { return this.stops.list(); }
  @RequirePermission('manage_stations') @Post('stop-stations')
  createStop(@Auth() ctx: AuthCtx, @Body() b: StopBody) { return this.stops.create(ctx, b); }
  @RequirePermission('manage_stations') @Patch('stop-stations/:id')
  updateStop(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdateStop) { return this.stops.update(ctx, i, b); }
  @RequirePermission('manage_stations') @Delete('stop-stations/:id') @HttpCode(204)
  removeStop(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.stops.remove(ctx, i); }
  @RequirePermission('manage_stations') @Post('stop-stations/delete-many') @HttpCode(200)
  removeStopMany(@Auth() ctx: AuthCtx, @Body() b: BulkIds) { return bulk(b.ids, (i) => this.stops.remove(ctx, i)); }
  @RequirePermission('manage_stations') @Post('stop-stations/:id/move') @HttpCode(204)
  moveStop(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: MoveBody) { return this.stops.move(ctx, i, b.delta); }

  @RequirePermission(...SCREEN, ...TRIP_SCREEN) @Get('directions')
  listDirections() { return this.directions.list(); }
  @RequirePermission('manage_routes') @Post('directions')
  createDirection(@Auth() ctx: AuthCtx, @Body() b: DirectionBody) { return this.directions.create(ctx, b); }
  @RequirePermission('manage_routes') @Patch('directions/:id')
  updateDirection(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdateDirection) { return this.directions.update(ctx, i, b); }
  @RequirePermission('manage_routes') @Delete('directions/:id') @HttpCode(204)
  removeDirection(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.directions.remove(ctx, i); }
  @RequirePermission('manage_routes') @Post('directions/:id/move') @HttpCode(204)
  moveDirection(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: MoveBody) { return this.directions.move(ctx, i, b.delta); }

  @RequirePermission(...SCREEN, ...TRIP_SCREEN) @Get('routes')
  listRoutes() { return this.routes.list(); }
  @RequirePermission(...SCREEN, ...TRIP_SCREEN) @Get('routes/:id')
  oneRoute(@Param('id', id()) i: number) { return this.routes.one(i); }
  @RequirePermission('manage_routes') @Post('routes')
  createRoute(@Auth() ctx: AuthCtx, @Body() b: RouteBody) { return this.routes.create(ctx, b); }
  @RequirePermission('manage_routes') @Patch('routes/:id')
  updateRoute(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdateRoute) { return this.routes.update(ctx, i, b); }
  @RequirePermission('manage_routes') @Delete('routes/:id') @HttpCode(204)
  removeRoute(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.routes.remove(ctx, i); }
  @RequirePermission('manage_routes') @Post('routes/delete-many') @HttpCode(200)
  removeRouteMany(@Auth() ctx: AuthCtx, @Body() b: BulkIds) { return bulk(b.ids, (i) => this.routes.remove(ctx, i)); }
  @RequirePermission('manage_routes') @Post('routes/:id/move') @HttpCode(204)
  moveRoute(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: MoveBody) { return this.routes.move(ctx, i, b.delta); }
  @RequirePermission('manage_routes') @Post('routes/:id/duplicate')
  duplicateRoute(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.routes.duplicate(ctx, i); }
}
