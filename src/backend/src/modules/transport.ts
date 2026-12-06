// Module Thiết lập vận tải (Ghế xe / Sơ đồ ghế / Loại xe / Quản lý xe) — hợp đồng ở
// src/frontend/entities/transport/api/transportApi.ts, dữ liệu theo Plan/ERD_ThietLapVanTai_v2.mmd.
// Quy tắc: kiểm tra trong MỘT giao dịch; xoá = chặn cứng khi còn được tham chiếu (409 IN_USE); seat_codes /
// seat_layouts / vehicle_types xoá mềm (deleted_at) và khôi phục được, vehicles xoá thật.
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post } from '@nestjs/common';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import type { LayoutSeat, SeatLayout, Vehicle, VehicleType } from '@prisma/client';
import { Db, PrismaService, isUniqueViolation } from '../prisma.service';
import { conflict, invalid, notFound } from '../common/api-error';
import { ActivityService } from '../common/activity';
import { Auth, AuthCtx, RequirePermission, TRIP_SCREEN } from '../common/auth';
import { IdPipe } from '../common/id.pipe';
import { BulkIds, bulk } from '../common/bulk';
import { blankToNull } from '../common/rules';
import { dropVehicleTypeFromPricing } from '../common/pricing-sync';
import { inUseMessage, layoutSeatsError, normalizePlate, normalizeSeatCode, storedSeatCount, vehicleTypeError } from '../common/transport-rules';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const iso = (d: Date | null) => d?.toISOString() ?? null;
const num = (v: bigint | null) => (v == null ? null : Number(v));
const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ');
/**
 * Đã có bản ghi CHƯA XOÁ cùng tên (không phân biệt hoa thường) — đúng điều kiện của index lower(name) WHERE deleted_at IS NULL trong migration.
 * Không dùng mode 'insensitive' của Prisma: nó sinh ILIKE nên "_" và "%" trong tên thành ký tự đại diện → báo trùng sai.
 */
async function nameTaken(tx: Db, table: 'seat_layouts' | 'vehicle_types', name: string, exceptId?: bigint) {
  const rows = await tx.$queryRawUnsafe<{ id: bigint }[]>( // `table` chỉ nhận hai hằng cố định ở trên, tên người dùng đi qua tham số $1
    `SELECT id FROM ${table} WHERE deleted_at IS NULL AND lower(name) = lower($1)${exceptId ? ' AND id <> $2' : ''} LIMIT 1`,
    name,
    ...(exceptId ? [exceptId] : []),
  );
  return rows.length > 0;
}

// ---------- DTO ----------

// Một ghế trong sơ đồ: mã, tầng, nhãn, ẩn / hiện, thứ tự.
class LayoutSeatBody {
  @IsString() @MinLength(1) @MaxLength(30) seat_code: string;
  @IsIn([1, 2]) floor: number; // 1 = tầng dưới, 2 = tầng trên; lưu thẳng vào layout_seats
  @IsOptional() @IsString() @MaxLength(100) label?: string | null;
  @IsBoolean() is_hidden: boolean;
}
// Body tạo / sửa sơ đồ ghế: tên, số ghế, hai tầng, danh sách ghế.
class LayoutBody {
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsBoolean() is_double_deck: boolean;
  @IsIn([2, 3]) cols_per_row: number;
  @IsOptional() @IsString() @MaxLength(50) driver_seat_label?: string | null;
  @IsOptional() @IsBoolean() is_active?: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => LayoutSeatBody) seats: LayoutSeatBody[];
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateLayout extends PartialType(LayoutBody) {}

// Body tạo / sửa loại xe: tên, phạm vi (tuyến / trung chuyển), chở khách / hàng, số ghế, sơ đồ mặc định.
class TypeBody {
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsIn(['line', 'shuttle']) scope: string;
  @IsBoolean() is_passenger: boolean;
  @IsBoolean() is_cargo: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(1000) seat_count?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) default_layout_id?: number | null;
  @IsOptional() @IsBoolean() is_active?: boolean;
  /** Tiện nghi hiện ở trang khách (Wifi, Nước uống...). */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(50, { each: true }) amenities?: string[];
}
// is_deleted: true = xoá mềm, false = khôi phục — đi CÙNG yêu cầu sửa để form lưu một giao dịch.
class UpdateType extends PartialType(TypeBody) {
  @IsOptional() @IsBoolean() is_deleted?: boolean;
}

// Body tạo / sửa xe: biển số, loại xe, bật / tắt, ghi chú, tài xế / phụ xe mặc định.
class VehicleBody {
  @IsString() @MinLength(1) @MaxLength(30) plate: string;
  @IsInt() @Min(1) @Max(MAX_ID) vehicle_type_id: number;
  @IsOptional() @IsBoolean() is_active?: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) default_driver_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) default_helper_id?: number | null;
}
// Body sửa: mọi trường đều tùy chọn (PartialType).
class UpdateVehicle extends PartialType(VehicleBody) {}

// ---------- Sơ đồ ghế (seat_layouts + layout_seats) ----------

const LAYOUT_INCLUDE = { seats: { orderBy: { sort_order: 'asc' } } } as const;
type LayoutRow = SeatLayout & { seats: LayoutSeat[] };

const layoutView = (l: LayoutRow) => ({
  id: Number(l.id),
  name: l.name,
  description: l.description,
  is_double_deck: l.is_double_deck,
  cols_per_row: l.cols_per_row,
  driver_seat_label: l.driver_seat_label,
  is_active: l.is_active,
  deleted_at: iso(l.deleted_at),
  seats: l.seats.map((s) => ({ seat_code: s.seat_code, floor: s.floor, sort_order: s.sort_order, label: s.label, is_hidden: s.is_hidden })),
});

// Nghiệp vụ sơ đồ ghế: đọc / thêm / sửa / xóa trong giao dịch, ghi nhật ký, kiểm trùng và ràng buộc.
@Injectable()
export class SeatLayoutsService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Danh sách sơ đồ ghế theo thứ tự hiển thị, kèm dữ liệu liên quan để frontend hiển thị.
  async list() {
    return (await this.db.seatLayout.findMany({ orderBy: { id: 'asc' }, include: LAYOUT_INCLUDE })).map(layoutView);
  }

  // Đọc một sơ đồ ghế kèm các ghế để hiển thị.
  private get(tx: Db, id: bigint) {
    return tx.seatLayout.findUnique({ where: { id }, include: LAYOUT_INCLUDE });
  }

  // Tên sơ đồ ghế phải duy nhất (không tính sơ đồ đã xóa mềm); `exceptId` bỏ qua chính sơ đồ đang sửa.
  private async assertNameFree(tx: Db, name: string, exceptId?: bigint) {
    if (await nameTaken(tx, 'seat_layouts', name, exceptId)) throw conflict('NAME_EXISTS', 'Tên sơ đồ đã tồn tại.');
  }

  /** Ghi đè danh sách ghế của sơ đồ; thứ tự = thứ tự mảng, tầng lưu thẳng vào layout_seats. */
  private async writeSeats(tx: Db, layoutId: bigint, seats: { seat_code: string; floor: number; label: string | null; is_hidden: boolean }[]) {
    await tx.layoutSeat.deleteMany({ where: { layout_id: layoutId } });
    await tx.layoutSeat.createMany({ data: seats.map((s, i) => ({ layout_id: layoutId, seat_code: s.seat_code, floor: s.floor, sort_order: i, label: s.label, is_hidden: s.is_hidden })) });
  }

  /** Chuẩn hoá mã ghế gửi lên rồi kiểm tra. */
  private cleanSeats(seats: { seat_code: string; floor: number; label?: string | null; is_hidden: boolean }[], isDoubleDeck: boolean) {
    const norm = seats.map((s) => ({ ...s, seat_code: normalizeSeatCode(s.seat_code) }));
    if (norm.some((s) => !s.seat_code)) throw invalid('INVALID_SEATS', 'Mã ghế không được để trống.');
    const out = norm.map((s) => ({ seat_code: s.seat_code, floor: s.floor, label: blankToNull(s.label), is_hidden: s.is_hidden }));
    const err = layoutSeatsError(out, isDoubleDeck);
    if (err) throw invalid('INVALID_SEATS', err);
    return out;
  }

  // Tạo sơ đồ ghế: chuẩn hóa dữ liệu, kiểm hợp lệ và trùng, ghi trong một giao dịch và ghi nhật ký.
  async create(ctx: AuthCtx, b: LayoutBody) {
    const name = cleanName(b.name);
    if (!name) throw invalid('INVALID_NAME', 'Tên sơ đồ không được để trống.');
    try {
      return await this.db.$transaction(async (tx) => {
        await this.assertNameFree(tx, name);
        const seats = this.cleanSeats(b.seats, b.is_double_deck);
        const l = await tx.seatLayout.create({
          data: { name, description: blankToNull(b.description), is_double_deck: b.is_double_deck, cols_per_row: b.cols_per_row, driver_seat_label: blankToNull(b.driver_seat_label), is_active: b.is_active ?? true },
        });
        await this.writeSeats(tx, l.id, seats);
        await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'seat_layout', entity_id: String(l.id), summary: `Thêm sơ đồ ghế ${name}`, detail: { seat_count: seats.length } }, tx);
        return layoutView((await this.get(tx, l.id))!);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên sơ đồ đã tồn tại.');
      throw e;
    }
  }

  // Sửa sơ đồ ghế: chỉ cập nhật trường gửi lên, kiểm hợp lệ / trùng và ràng buộc đang dùng, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: UpdateLayout) {
    try {
      return await this.db.$transaction(async (tx) => {
        const cur = await this.get(tx, BigInt(id));
        if (!cur || cur.deleted_at) throw notFound('Không tìm thấy sơ đồ ghế.');
        const name = b.name === undefined ? cur.name : cleanName(b.name);
        if (!name) throw invalid('INVALID_NAME', 'Tên sơ đồ không được để trống.');
        if (name !== cur.name) await this.assertNameFree(tx, name, cur.id);
        const deck = b.is_double_deck ?? cur.is_double_deck;
        // Gửi seats ⇒ thay toàn bộ; không gửi mà đổi số tầng ⇒ kiểm tra lại ghế hiện có.
        const seats = b.seats
          ? this.cleanSeats(b.seats, deck)
          : b.is_double_deck !== undefined
            ? this.cleanSeats(cur.seats.map((s) => ({ seat_code: s.seat_code, floor: s.floor, label: s.label, is_hidden: s.is_hidden })), deck)
            : null;
        await tx.seatLayout.update({
          where: { id: cur.id },
          data: {
            name, is_double_deck: b.is_double_deck, cols_per_row: b.cols_per_row, is_active: b.is_active,
            description: b.description === undefined ? undefined : blankToNull(b.description),
            driver_seat_label: b.driver_seat_label === undefined ? undefined : blankToNull(b.driver_seat_label),
          },
        });
        if (b.seats && seats) await this.writeSeats(tx, cur.id, seats);
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'seat_layout', entity_id: String(id), summary: `Sửa sơ đồ ghế ${name}`, detail: { before: { name: cur.name, seat_count: cur.seats.length }, after: { name, seat_count: seats?.length ?? cur.seats.length } } }, tx);
        return layoutView((await this.get(tx, cur.id))!);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên sơ đồ đã tồn tại.');
      throw e;
    }
  }

  // Xóa sơ đồ ghế: chặn nếu đang được nơi khác sử dụng, ghi nhật ký.
  async remove(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await tx.seatLayout.findUnique({ where: { id: BigInt(id) } });
      if (!cur || cur.deleted_at) throw notFound('Không tìm thấy sơ đồ ghế.');
      const names = (await tx.vehicleType.findMany({ where: { deleted_at: null, default_layout_id: cur.id }, orderBy: { name: 'asc' }, select: { name: true } })).map((t) => t.name);
      if (names.length) throw conflict('IN_USE', inUseMessage(`sơ đồ "${cur.name}"`, `đang là sơ đồ mặc định của ${names.length} loại xe`, names));
      await tx.seatLayout.update({ where: { id: cur.id }, data: { deleted_at: new Date() } });
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'seat_layout', entity_id: String(id), summary: `Xóa sơ đồ ghế ${cur.name}` }, tx);
    });
  }

  // Khôi phục sơ đồ ghế đã xóa mềm (xóa deleted_at), kiểm lại trùng tên.
  async restore(ctx: AuthCtx, id: number) {
    try {
      return await this.db.$transaction(async (tx) => {
        const cur = await this.get(tx, BigInt(id));
        if (!cur) throw notFound('Không tìm thấy sơ đồ ghế.');
        if (!cur.deleted_at) return layoutView(cur);
        if (await nameTaken(tx, 'seat_layouts', cur.name, cur.id)) throw conflict('NAME_EXISTS', 'Không khôi phục được: đã có sơ đồ chưa xóa trùng tên.');
        await tx.seatLayout.update({ where: { id: cur.id }, data: { deleted_at: null } });
        await this.activity.log(ctx, { category: 'admin', event_type: 'restore', entity: 'seat_layout', entity_id: String(id), summary: `Khôi phục sơ đồ ghế ${cur.name}` }, tx);
        return layoutView((await this.get(tx, cur.id))!);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Không khôi phục được: đã có sơ đồ chưa xóa trùng tên.');
      throw e;
    }
  }
}

// ---------- Loại xe (vehicle_types) ----------

const typeView = (t: VehicleType) => ({
  id: Number(t.id),
  name: t.name,
  description: t.description,
  scope: t.scope,
  is_passenger: t.is_passenger,
  is_cargo: t.is_cargo,
  seat_count: t.seat_count,
  default_layout_id: num(t.default_layout_id),
  is_active: t.is_active,
  amenities: t.amenities,
  deleted_at: iso(t.deleted_at),
});

/** Tiện nghi: bỏ khoảng trắng thừa, bỏ rỗng / trùng (không phân biệt hoa thường). */
const cleanAmenities = (list: string[]) => [...new Map(list.map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];

// Nghiệp vụ loại xe: đọc / thêm / sửa / xóa trong giao dịch, ghi nhật ký, kiểm trùng và ràng buộc.
@Injectable()
export class VehicleTypesService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Danh sách loại xe theo thứ tự hiển thị, kèm dữ liệu liên quan để frontend hiển thị.
  async list() {
    return (await this.db.vehicleType.findMany({ orderBy: { id: 'asc' } })).map(typeView);
  }

  /** CHECK của ERD + sơ đồ mặc định phải tồn tại (và chưa xoá nếu loại xe đang dùng). `restoring` đổi 422 thành 409 LAYOUT_DELETED. */
  private async checkState(tx: Db, st: Parameters<typeof vehicleTypeError>[0], deleted: boolean, restoring: boolean) {
    const err = vehicleTypeError(st);
    if (err) throw invalid('INVALID_TYPE', err);
    if (st.default_layout_id == null) return;
    const layout = await tx.seatLayout.findUnique({ where: { id: BigInt(st.default_layout_id) }, select: { deleted_at: true } });
    if (!layout) throw invalid('INVALID_LAYOUT', 'Sơ đồ ghế mặc định không tồn tại.');
    if (layout.deleted_at && !deleted) {
      throw restoring ? conflict('LAYOUT_DELETED', 'Không khôi phục được: sơ đồ ghế mặc định đã bị xóa, hãy chọn sơ đồ khác.') : invalid('INVALID_LAYOUT', 'Sơ đồ ghế mặc định đã bị xóa.');
    }
  }

  // Tên loại xe phải duy nhất (không tính loại đã xóa mềm, trừ khi đang khôi phục).
  private async assertNameFree(tx: Db, name: string, exceptId: bigint | undefined, restoring: boolean) {
    if (await nameTaken(tx, 'vehicle_types', name, exceptId)) {
      throw conflict('NAME_EXISTS', restoring ? 'Không khôi phục được: đã có loại xe chưa xóa trùng tên.' : 'Tên loại xe đã tồn tại.');
    }
  }

  // Lý do không xóa được loại xe (đang có xe / khung giá / phơi dùng); null nếu xóa được.
  private async deleteBlock(tx: Db, t: Pick<VehicleType, 'id' | 'name'>) {
    const plates = (await tx.vehicle.findMany({ where: { vehicle_type_id: t.id }, orderBy: { plate: 'asc' }, select: { plate: true } })).map((v) => v.plate);
    if (plates.length) throw conflict('IN_USE', inUseMessage(`loại xe "${t.name}"`, `đang có ${plates.length} xe thuộc loại này`, plates));
  }

  // Tạo loại xe: chuẩn hóa dữ liệu, kiểm hợp lệ và trùng, ghi trong một giao dịch và ghi nhật ký.
  async create(ctx: AuthCtx, b: TypeBody) {
    const name = cleanName(b.name);
    const st = { name, scope: b.scope, is_passenger: b.is_passenger, is_cargo: b.is_cargo, seat_count: b.seat_count ?? null, default_layout_id: b.default_layout_id ?? null };
    try {
      return typeView(
        await this.db.$transaction(async (tx) => {
          await this.checkState(tx, st, false, false);
          await this.assertNameFree(tx, name, undefined, false);
          const t = await tx.vehicleType.create({
            data: { name, description: blankToNull(b.description), scope: st.scope, is_passenger: st.is_passenger, is_cargo: st.is_cargo, seat_count: storedSeatCount(st), default_layout_id: st.default_layout_id == null ? null : BigInt(st.default_layout_id), is_active: b.is_active ?? true, amenities: cleanAmenities(b.amenities ?? []) },
          });
          await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'vehicle_type', entity_id: String(t.id), summary: `Thêm loại xe ${name}` }, tx);
          return t;
        }),
      );
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên loại xe đã tồn tại.');
      throw e;
    }
  }

  // Sửa loại xe: chỉ cập nhật trường gửi lên, kiểm hợp lệ / trùng và ràng buộc đang dùng, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: UpdateType) {
    try {
      return typeView(
        await this.db.$transaction(async (tx) => {
          const cur = await tx.vehicleType.findUnique({ where: { id: BigInt(id) } });
          if (!cur) throw notFound('Không tìm thấy loại xe.');
          const name = b.name === undefined ? cur.name : cleanName(b.name);
          const st = {
            name,
            scope: b.scope ?? cur.scope,
            is_passenger: b.is_passenger ?? cur.is_passenger,
            is_cargo: b.is_cargo ?? cur.is_cargo,
            seat_count: b.seat_count === undefined ? cur.seat_count : b.seat_count,
            default_layout_id: b.default_layout_id === undefined ? num(cur.default_layout_id) : b.default_layout_id,
          };
          const wasDeleted = cur.deleted_at != null;
          const deleted = b.is_deleted ?? wasDeleted;
          const restoring = wasDeleted && !deleted;
          if (deleted && !wasDeleted) await this.deleteBlock(tx, cur);
          if (st.scope !== 'line' && cur.scope === 'line' && (await tx.vehicle.count({ where: { vehicle_type_id: cur.id, default_helper_id: { not: null } } }))) {
            throw conflict('SCOPE_HAS_HELPER', 'Không thể chuyển sang loại trung chuyển: còn xe thuộc loại này đang gán phụ xe.');
          }
          // Giá chỉ có cho loại xe tuyến (scope line) còn tồn tại: xoá / chuyển sang trung chuyển thì gỡ khỏi khung giá và xoá giá (ERD_Gia).
          if ((deleted && !wasDeleted) || (st.scope !== 'line' && cur.scope === 'line')) await dropVehicleTypeFromPricing(tx, cur.id);
          await this.checkState(tx, st, deleted, restoring);
          if (!deleted) await this.assertNameFree(tx, name, cur.id, restoring);
          const t = await tx.vehicleType.update({
            where: { id: cur.id },
            data: {
              name, scope: st.scope, is_passenger: st.is_passenger, is_cargo: st.is_cargo, seat_count: storedSeatCount(st),
              default_layout_id: st.default_layout_id == null ? null : BigInt(st.default_layout_id),
              description: b.description === undefined ? undefined : blankToNull(b.description),
              is_active: b.is_active,
              amenities: b.amenities === undefined ? undefined : cleanAmenities(b.amenities),
              deleted_at: deleted === wasDeleted ? undefined : deleted ? new Date() : null,
            },
          });
          const event = deleted && !wasDeleted ? 'delete' : restoring ? 'restore' : 'update';
          const verb = { delete: 'Xóa', restore: 'Khôi phục', update: 'Sửa' }[event];
          await this.activity.log(ctx, { category: 'admin', event_type: event, entity: 'vehicle_type', entity_id: String(id), summary: `${verb} loại xe ${name}`, detail: { before: typeView(cur), after: typeView(t) } }, tx);
          return t;
        }),
      );
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('NAME_EXISTS', 'Tên loại xe đã tồn tại.');
      throw e;
    }
  }

  // Xóa loại xe: chặn nếu đang được nơi khác sử dụng, ghi nhật ký.
  async remove(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await tx.vehicleType.findUnique({ where: { id: BigInt(id) } });
      if (!cur || cur.deleted_at) throw notFound('Không tìm thấy loại xe.');
      await this.deleteBlock(tx, cur);
      await dropVehicleTypeFromPricing(tx, cur.id);
      await tx.vehicleType.update({ where: { id: cur.id }, data: { deleted_at: new Date() } });
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'vehicle_type', entity_id: String(id), summary: `Xóa loại xe ${cur.name}` }, tx);
    });
  }

  // Khôi phục loại xe đã xóa mềm (xóa deleted_at), kiểm lại trùng tên.
  restore(ctx: AuthCtx, id: number) {
    return this.update(ctx, id, { is_deleted: false });
  }
}

// ---------- Quản lý xe (vehicles) ----------

const vehicleView = (v: Vehicle) => ({
  id: Number(v.id),
  plate: v.plate,
  vehicle_type_id: Number(v.vehicle_type_id),
  is_active: v.is_active,
  note: v.note,
  default_driver_id: num(v.default_driver_id),
  default_helper_id: num(v.default_helper_id),
});

// Nghiệp vụ xe: đọc / thêm / sửa / xóa trong giao dịch, ghi nhật ký, kiểm trùng và ràng buộc.
@Injectable()
export class VehiclesService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Danh sách xe theo thứ tự hiển thị, kèm dữ liệu liên quan để frontend hiển thị.
  async list() {
    return (await this.db.vehicle.findMany({ orderBy: { id: 'asc' } })).map(vehicleView);
  }

  /**
   * Nhân viên chọn được làm tài xế / phụ xe (lơ xe) mặc định. ponytail: ERD v3.1 bỏ employees.kind và để module xếp xe (M06) tự chốt tiêu chí;
   * tạm: tài xế = loại nhân viên có requires_license, phụ xe = loại có mã 'helper'. Đổi tiêu chí ở đây, ở checkRefs bên dưới VÀ ở trigger vehicles_staff_check (migration hr_v31).
   * Người quản lý xe không cần quyền xem hồ sơ nhân viên.
   */
  async staff() {
    const rows = await this.db.employee.findMany({
      where: { type: { OR: [{ requires_license: true }, { code: 'helper' }] } },
      orderBy: { employee_code: 'asc' },
      select: { id: true, employee_code: true, full_name: true, type: { select: { requires_license: true } }, status: { select: { locks_account: true } } },
    });
    return rows.map((e) => ({ id: Number(e.id), employee_code: e.employee_code, full_name: e.full_name, kind: e.type.requires_license ? 'driver' : 'helper', is_active: !e.status.locks_account }));
  }

  /** Chỉ kiểm tra phần ĐỔI so với bản ghi hiện có, để xe cũ có tham chiếu đã lỗi thời (loại xe bị xoá…) vẫn bật/tắt, sửa ghi chú được. */
  private async checkRefs(tx: Db, next: { type: number; driver: number | null; helper: number | null }, prev?: Vehicle) {
    const typeChanged = !prev || next.type !== Number(prev.vehicle_type_id);
    const type = await tx.vehicleType.findUnique({ where: { id: BigInt(next.type) } });
    if (typeChanged && (!type || type.deleted_at)) throw invalid('INVALID_TYPE', 'Loại xe không tồn tại hoặc đã bị xóa.');
    if (next.driver != null && next.driver !== num(prev?.default_driver_id ?? null)) {
      const e = await tx.employee.findUnique({ where: { id: BigInt(next.driver) }, select: { type: { select: { requires_license: true } }, status: { select: { locks_account: true } } } });
      if (!e?.type.requires_license) throw invalid('INVALID_DRIVER', 'Tài xế mặc định phải là nhân viên loại tài xế.');
      if (e.status.locks_account) throw invalid('INVALID_DRIVER', 'Tài xế mặc định phải là nhân viên đang làm việc.'); // giao diện chỉ liệt kê nhân viên đang làm việc
    }
    if (next.helper != null && (typeChanged || next.helper !== num(prev?.default_helper_id ?? null))) {
      const e = await tx.employee.findUnique({ where: { id: BigInt(next.helper) }, select: { type: { select: { code: true } }, status: { select: { locks_account: true } } } });
      if (e?.type.code !== 'helper') throw invalid('INVALID_HELPER', 'Phụ xe mặc định phải là nhân viên loại phụ xe.');
      if (e.status.locks_account) throw invalid('INVALID_HELPER', 'Phụ xe mặc định phải là nhân viên đang làm việc.');
      if (type?.scope !== 'line') throw invalid('INVALID_HELPER', 'Chỉ xe tuyến mới có phụ xe.');
    }
  }

  // Biển số phải duy nhất (đã chuẩn hóa viết hoa, bỏ khoảng trắng); `exceptId` bỏ qua chính xe đang sửa.
  private async assertPlateFree(tx: Db, plate: string, exceptId?: bigint) {
    if (await tx.vehicle.findFirst({ where: { plate, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) throw conflict('PLATE_EXISTS', 'Biển số đã tồn tại.');
  }

  // Tạo xe: chuẩn hóa dữ liệu, kiểm hợp lệ và trùng, ghi trong một giao dịch và ghi nhật ký.
  async create(ctx: AuthCtx, b: VehicleBody) {
    const plate = normalizePlate(b.plate);
    if (!plate) throw invalid('INVALID_PLATE', 'Biển số không được để trống.');
    try {
      return vehicleView(
        await this.db.$transaction(async (tx) => {
          await this.assertPlateFree(tx, plate);
          await this.checkRefs(tx, { type: b.vehicle_type_id, driver: b.default_driver_id ?? null, helper: b.default_helper_id ?? null });
          const v = await tx.vehicle.create({
            data: {
              plate, vehicle_type_id: BigInt(b.vehicle_type_id), is_active: b.is_active ?? true, note: blankToNull(b.note),
              default_driver_id: b.default_driver_id == null ? null : BigInt(b.default_driver_id),
              default_helper_id: b.default_helper_id == null ? null : BigInt(b.default_helper_id),
            },
          });
          await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'vehicle', entity_id: String(v.id), summary: `Thêm xe ${plate}` }, tx);
          return v;
        }),
      );
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('PLATE_EXISTS', 'Biển số đã tồn tại.');
      throw e;
    }
  }

  // Sửa xe: chỉ cập nhật trường gửi lên, kiểm hợp lệ / trùng và ràng buộc đang dùng, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: UpdateVehicle) {
    try {
      return vehicleView(
        await this.db.$transaction(async (tx) => {
          const cur = await tx.vehicle.findUnique({ where: { id: BigInt(id) } });
          if (!cur) throw notFound('Không tìm thấy xe.');
          const plate = b.plate === undefined ? cur.plate : normalizePlate(b.plate);
          if (!plate) throw invalid('INVALID_PLATE', 'Biển số không được để trống.');
          if (plate !== cur.plate) await this.assertPlateFree(tx, plate, cur.id);
          const next = {
            type: b.vehicle_type_id ?? Number(cur.vehicle_type_id),
            driver: b.default_driver_id === undefined ? num(cur.default_driver_id) : b.default_driver_id,
            helper: b.default_helper_id === undefined ? num(cur.default_helper_id) : b.default_helper_id,
          };
          await this.checkRefs(tx, next, cur);
          const v = await tx.vehicle.update({
            where: { id: cur.id },
            data: {
              plate, is_active: b.is_active, vehicle_type_id: BigInt(next.type),
              note: b.note === undefined ? undefined : blankToNull(b.note),
              default_driver_id: next.driver == null ? null : BigInt(next.driver),
              default_helper_id: next.helper == null ? null : BigInt(next.helper),
            },
          });
          await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'vehicle', entity_id: String(id), summary: `Sửa xe ${plate}`, detail: { before: vehicleView(cur), after: vehicleView(v) } }, tx);
          return v;
        }),
      );
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('PLATE_EXISTS', 'Biển số đã tồn tại.');
      throw e;
    }
  }

  // ponytail: chưa có module chuyến / phơi / vé nên xoá xe luôn được; khi có, thêm kiểm tra tham chiếu → 409 IN_USE ngay tại đây.
  async remove(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await tx.vehicle.findUnique({ where: { id: BigInt(id) } });
      if (!cur) throw notFound('Không tìm thấy xe.');
      await tx.vehicle.delete({ where: { id: cur.id } });
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'vehicle', entity_id: String(id), summary: `Xóa xe ${cur.plate}`, detail: vehicleView(cur) }, tx);
    });
  }
}

// ---------- Controller ----------

// Mọi màn đọc được dữ liệu của các màn kia (màn Quản lý xe cần loại xe + sơ đồ; màn Loại xe cần sơ đồ + xe...), nên GET nhận MỘT TRONG 4 quyền;
// ghi thì cần đúng quyền của màn.
const SCREEN = ['manage_seat_layouts', 'manage_vehicle_types', 'manage_vehicles'] as const;
const id = () => new IdPipe(MAX_ID);

// Controller Transport: gắn route với service, quyền do @RequirePermission khai báo (guard toàn cục kiểm).
@Controller('admin')
export class TransportController {
  constructor(
    private readonly layouts: SeatLayoutsService,
    private readonly types: VehicleTypesService,
    private readonly vehicles: VehiclesService,
  ) {}

  @RequirePermission(...SCREEN) @Get('seat-layouts')
  listLayouts() { return this.layouts.list(); }
  @RequirePermission('manage_seat_layouts') @Post('seat-layouts')
  createLayout(@Auth() ctx: AuthCtx, @Body() b: LayoutBody) { return this.layouts.create(ctx, b); }
  @RequirePermission('manage_seat_layouts') @Patch('seat-layouts/:id')
  updateLayout(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdateLayout) { return this.layouts.update(ctx, i, b); }
  @RequirePermission('manage_seat_layouts') @Delete('seat-layouts/:id') @HttpCode(204)
  removeLayout(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.layouts.remove(ctx, i); }
  @RequirePermission('manage_seat_layouts') @Post('seat-layouts/delete-many') @HttpCode(200)
  removeLayouts(@Auth() ctx: AuthCtx, @Body() b: BulkIds) { return bulk(b.ids, (i) => this.layouts.remove(ctx, i)); }
  @RequirePermission('manage_seat_layouts') @Post('seat-layouts/:id/restore') @HttpCode(200)
  restoreLayout(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.layouts.restore(ctx, i); }

  // Màn Tuyến xe cũng đọc danh sách này để chọn loại xe của tuyến (RoutesPage), nên manage_routes được đọc (không được ghi).
  @RequirePermission(...SCREEN, 'manage_routes', 'manage_prices', ...TRIP_SCREEN) @Get('vehicle-types')
  listTypes() { return this.types.list(); }
  @RequirePermission('manage_vehicle_types') @Post('vehicle-types')
  createType(@Auth() ctx: AuthCtx, @Body() b: TypeBody) { return this.types.create(ctx, b); }
  @RequirePermission('manage_vehicle_types') @Patch('vehicle-types/:id')
  updateType(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdateType) { return this.types.update(ctx, i, b); }
  @RequirePermission('manage_vehicle_types') @Delete('vehicle-types/:id') @HttpCode(204)
  removeType(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.types.remove(ctx, i); }
  @RequirePermission('manage_vehicle_types') @Post('vehicle-types/delete-many') @HttpCode(200)
  removeTypes(@Auth() ctx: AuthCtx, @Body() b: BulkIds) { return bulk(b.ids, (i) => this.types.remove(ctx, i)); }
  @RequirePermission('manage_vehicle_types') @Post('vehicle-types/:id/restore') @HttpCode(200)
  restoreType(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.types.restore(ctx, i); }

  @RequirePermission(...SCREEN, ...TRIP_SCREEN) @Get('vehicles')
  listVehicles() { return this.vehicles.list(); }
  @RequirePermission(...SCREEN, ...TRIP_SCREEN) @Get('vehicle-staff')
  listVehicleStaff() { return this.vehicles.staff(); }
  @RequirePermission('manage_vehicles') @Post('vehicles')
  createVehicle(@Auth() ctx: AuthCtx, @Body() b: VehicleBody) { return this.vehicles.create(ctx, b); }
  @RequirePermission('manage_vehicles') @Patch('vehicles/:id')
  updateVehicle(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdateVehicle) { return this.vehicles.update(ctx, i, b); }
  @RequirePermission('manage_vehicles') @Delete('vehicles/:id') @HttpCode(204)
  removeVehicle(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.vehicles.remove(ctx, i); }
  @RequirePermission('manage_vehicles') @Post('vehicles/delete-many') @HttpCode(200)
  removeVehicles(@Auth() ctx: AuthCtx, @Body() b: BulkIds) { return bulk(b.ids, (i) => this.vehicles.remove(ctx, i)); }
}
