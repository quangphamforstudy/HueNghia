// Cấu hình nhân sự: danh mục quyền + Loại nhân viên — hợp đồng ở src/frontend/entities/staff/api/employeeTypeApi.ts, dữ liệu theo
// Plan/ERD_NhanSu_PhanQuyen.mmd v3.1 (permission_groups, permissions, employee_types, employee_type_permissions, employee_type_grantable_permissions).
// Quyền của người dùng CHỈ đến từ loại nhân viên. Hiện chỉ admin gốc ghi (HR chỉ đọc để chọn loại) — quy tắc n (HR sửa loại thường trong trần) làm sau, như frontend.
import { Body, Controller, Get, Injectable, Param, Patch, Post } from '@nestjs/common';
import { PartialType } from '@nestjs/mapped-types';
import { ArrayMaxSize, IsArray, IsBoolean, IsISO8601, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { EmployeeType, EmployeeTypeGrantable, EmployeeTypePermission } from '@prisma/client';
import { Db, PrismaService, isUniqueViolation } from '../prisma.service';
import { assertFresh, conflict, invalid, notFound } from '../common/api-error';
import { ActivityService } from '../common/activity';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { HR_READ, assertRoot } from '../common/hr-access';
import { minus, typeCodeFromName } from '../common/hr-rules';
import { IdPipe } from '../common/id.pipe';
import { blankToNull } from '../common/rules';

const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ');

// Body tạo / sửa loại nhân viên: tên, có cần bằng lái, còn dùng không, danh sách quyền, quyền được phép cấp (trần ủy quyền).
class TypeBody {
  @IsString() @MinLength(1) @MaxLength(100) name: string;
  @IsOptional() @IsBoolean() requires_license?: boolean;
  @IsOptional() @IsBoolean() is_active?: boolean;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) permissions: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) grantable_permissions?: string[];
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateType extends PartialType(TypeBody) {
  @IsOptional() @IsISO8601() expected_updated_at?: string; // C1
}

type TypeRow = EmployeeType & { permissions: EmployeeTypePermission[]; grantable: EmployeeTypeGrantable[]; _count: { employees: number } };
const TYPE_INCLUDE = { permissions: true, grantable: true, _count: { select: { employees: true } } } as const;

const typeView = (t: TypeRow) => ({
  id: t.id,
  code: t.code,
  name: t.name,
  requires_license: t.requires_license,
  is_active: t.is_active,
  note: t.note,
  permissions: t.permissions.map((p) => p.permission_key).sort(),
  grantable_permissions: t.grantable.map((p) => p.permission_key).sort(),
  employee_count: t._count.employees,
  created_at: t.created_at.toISOString(),
  updated_at: t.updated_at.toISOString(),
});

// Nghiệp vụ Loại nhân viên (ERD nhân sự v3.1): danh mục quyền, thêm / sửa loại kèm quyền và trần ủy quyền; chỉ admin gốc ghi.
@Injectable()
export class EmployeeTypesService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Danh sách nhóm quyền (permission_groups) theo thứ tự hiển thị.
  async groups() {
    return (await this.db.permissionGroup.findMany({ orderBy: { sort_order: 'asc' } })).map((g) => ({ key: g.key, label: g.label, sort_order: g.sort_order }));
  }

  // Danh mục quyền (permissions) kèm nhóm; protects_holder đánh dấu quyền nhóm HR.
  async catalog() {
    const rows = await this.db.permission.findMany({ orderBy: [{ group: { sort_order: 'asc' } }, { sort_order: 'asc' }] });
    return rows.map((p) => ({ key: p.key, group_key: p.group_key, label: p.label, description: p.description, protects_holder: p.protects_holder, sort_order: p.sort_order }));
  }

  // Danh sách loại nhân viên kèm quyền, quyền được cấp và số nhân viên đang thuộc loại.
  async list() {
    return (await this.db.employeeType.findMany({ orderBy: { id: 'asc' }, include: TYPE_INCLUDE })).map(typeView);
  }

  // Một loại nhân viên theo id (A4).
  async one(id: number) {
    const t = await this.db.employeeType.findUnique({ where: { id }, include: TYPE_INCLUDE });
    if (!t) throw notFound('Không tìm thấy loại nhân viên.');
    return typeView(t);
  }

  // Tên loại phải duy nhất không phân biệt hoa thường (cột citext); `exceptId` bỏ qua chính loại đang sửa.
  private async assertNameFree(tx: Db, name: string, exceptId?: number) {
    // employee_types.name là citext: so bằng thường đã không phân biệt hoa thường (mode 'insensitive' sinh ILIKE, "_" và "%" thành ký tự đại diện).
    if (await tx.employeeType.findFirst({ where: { name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) {
      throw conflict('NAME_EXISTS', 'Tên loại nhân viên đã tồn tại.');
    }
  }

  /**
   * Quyền + quyền được phép cấp sau chuẩn hoá. Loại nhóm HR = có quyền protects_holder: chỉ loại này có danh sách quyền được phép cấp,
   * và danh sách đó không chứa quyền protects_holder (để HR không tạo ra HR khác — ERD mục e, n).
   */
  private async cleanPermissions(tx: Db, permissions: string[], grantable: string[]) {
    const keys = [...new Set(permissions)];
    const known = await tx.permission.findMany({ where: { key: { in: [...new Set([...keys, ...grantable])] } } });
    const byKey = new Map(known.map((p) => [p.key, p]));
    if (keys.some((k) => !byKey.has(k)) || grantable.some((k) => !byKey.has(k))) throw invalid('UNKNOWN_PERMISSION', 'Có quyền không tồn tại trong danh mục.');
    const isHr = keys.some((k) => byKey.get(k)!.protects_holder);
    const grant = isHr ? [...new Set(grantable)].filter((k) => !byKey.get(k)!.protects_holder) : [];
    return { keys, grant };
  }

  // Tạo loại nhân viên (chỉ admin gốc): chuẩn hóa tên, sinh mã từ tên, ghi quyền + quyền được cấp, ghi nhật ký.
  async create(ctx: AuthCtx, b: TypeBody) {
    assertRoot(ctx, 'Chỉ quản trị gốc mới được thêm loại nhân viên.');
    const name = cleanName(b.name);
    if (!name) throw invalid('INVALID_NAME', 'Nhập tên loại nhân viên.');
    try {
      return await this.db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7426002)`; // mã loại sinh từ tên: tránh hai người cùng nhận một mã
        await this.assertNameFree(tx, name);
        const { keys, grant } = await this.cleanPermissions(tx, b.permissions, b.grantable_permissions ?? []);
        const code = typeCodeFromName(name, (await tx.employeeType.findMany({ select: { code: true } })).map((t) => t.code));
        const t = await tx.employeeType.create({
          data: {
            code, name, requires_license: b.requires_license ?? false, is_active: b.is_active ?? true, note: blankToNull(b.note), created_by: ctx.userId, updated_by: ctx.userId,
            permissions: { create: keys.map((permission_key) => ({ permission_key })) },
            grantable: { create: grant.map((permission_key) => ({ permission_key })) },
          },
          include: TYPE_INCLUDE,
        });
        await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'role', entity_id: String(t.id), summary: `Thêm loại nhân viên ${name} (${code})`, detail: { permissions: keys, grantable_permissions: grant } }, tx);
        return typeView(t);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên loại nhân viên đã tồn tại.');
      throw e;
    }
  }

  // Sửa loại nhân viên (chỉ admin gốc): đổi tên / quyền / trần ủy quyền; kiểm bất biến (vd loại còn nhân viên khi tắt, quyền HR) và ghi lịch sử.
  async update(ctx: AuthCtx, id: number, b: UpdateType) {
    assertRoot(ctx, 'Chỉ quản trị gốc mới được sửa loại nhân viên.');
    try {
      return await this.db.$transaction(async (tx) => {
        const cur = await tx.employeeType.findUnique({ where: { id }, include: TYPE_INCLUDE });
        if (!cur) throw notFound('Không tìm thấy loại nhân viên.');
        assertFresh(cur.updated_at, b.expected_updated_at);
        const name = b.name === undefined ? cur.name : cleanName(b.name);
        if (!name) throw invalid('INVALID_NAME', 'Nhập tên loại nhân viên.');
        if (name.toLowerCase() !== cur.name.toLowerCase()) await this.assertNameFree(tx, name, cur.id);
        // Tài xế = loại có requires_license (xem VehiclesService.staff): bỏ cờ này khi còn xe đang gán tài xế mặc định thuộc loại → xe giữ người sai loại.
        if (cur.requires_license && b.requires_license === false) {
          const plates = (await tx.vehicle.findMany({ where: { driver: { employee_type_id: id } }, orderBy: { plate: 'asc' }, select: { plate: true } })).map((v) => v.plate);
          if (plates.length) throw conflict('IN_USE', `Không thể bỏ yêu cầu bằng lái của loại "${cur.name}": đang có ${plates.length} xe gán tài xế mặc định thuộc loại này (${plates.slice(0, 3).join(', ')}${plates.length > 3 ? ', …' : ''}).`);
        }
        const wasKeys = cur.permissions.map((p) => p.permission_key);
        const wasGrant = cur.grantable.map((p) => p.permission_key);
        const { keys, grant } = await this.cleanPermissions(tx, b.permissions ?? wasKeys, b.grantable_permissions ?? wasGrant);
        await tx.employeeType.update({
          where: { id },
          data: { name, requires_license: b.requires_license, is_active: b.is_active, note: b.note === undefined ? undefined : blankToNull(b.note), updated_by: ctx.userId }, // code không đổi
        });
        // Quyền của loại không có lịch sử theo thời gian: thay trực tiếp, ghi nhật ký grant / revoke kèm số nhân viên bị ảnh hưởng.
        await tx.employeeTypePermission.deleteMany({ where: { employee_type_id: id } });
        await tx.employeeTypePermission.createMany({ data: keys.map((permission_key) => ({ employee_type_id: id, permission_key })) });
        await tx.employeeTypeGrantable.deleteMany({ where: { employee_type_id: id } });
        await tx.employeeTypeGrantable.createMany({ data: grant.map((permission_key) => ({ employee_type_id: id, permission_key })) });
        const granted = minus(keys, wasKeys);
        const revoked = minus(wasKeys, keys);
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'role', entity_id: String(id), summary: `Sửa loại nhân viên ${name}`, detail: { before: { name: cur.name, is_active: cur.is_active, requires_license: cur.requires_license }, employee_count: cur._count.employees } }, tx);
        if (granted.length) await this.activity.log(ctx, { category: 'admin', event_type: 'grant', entity: 'employee_type_permissions', entity_id: String(id), summary: `Cấp quyền cho loại ${name}: ${granted.join(', ')}`, detail: { granted, employee_count: cur._count.employees } }, tx);
        if (revoked.length) await this.activity.log(ctx, { category: 'admin', event_type: 'revoke', entity: 'employee_type_permissions', entity_id: String(id), summary: `Thu quyền của loại ${name}: ${revoked.join(', ')}`, detail: { revoked, employee_count: cur._count.employees } }, tx);
        if (minus(grant, wasGrant).length || minus(wasGrant, grant).length) {
          await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'employee_type_grantable_permissions', entity_id: String(id), summary: `Đổi quyền được phép cấp của loại ${name}`, detail: { before: wasGrant, after: grant } }, tx);
        }
        return typeView(await tx.employeeType.findUniqueOrThrow({ where: { id }, include: TYPE_INCLUDE }));
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên loại nhân viên đã tồn tại.');
      throw e;
    }
  }
}

// Route /api/admin: permission-groups, permission-catalog, employee-types (đọc cho người làm nhân sự, ghi chỉ admin gốc).
@Controller('admin')
export class EmployeeTypesController {
  constructor(private readonly types: EmployeeTypesService) {}

  @RequirePermission(...HR_READ) @Get('permission-groups')
  groups() { return this.types.groups(); }
  @RequirePermission(...HR_READ) @Get('permission-catalog')
  catalog() { return this.types.catalog(); }

  @RequirePermission(...HR_READ) @Get('employee-types')
  list() { return this.types.list(); }
  @RequirePermission(...HR_READ) @Get('employee-types/:id')
  one(@Param('id', new IdPipe(32767)) id: number) { return this.types.one(id); }
  @RequirePermission('manage_hr') @Post('employee-types')
  create(@Auth() ctx: AuthCtx, @Body() b: TypeBody) { return this.types.create(ctx, b); }
  @RequirePermission('manage_hr') @Patch('employee-types/:id')
  update(@Auth() ctx: AuthCtx, @Param('id', new IdPipe(32767)) id: number, @Body() b: UpdateType) { return this.types.update(ctx, id, b); }
}
