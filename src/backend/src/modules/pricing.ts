// Module Giá vé (Admin > Quản lý giá) — hợp đồng ở src/frontend/entities/pricing/api/pricingApi.ts, dữ liệu theo Plan/ERD_Gia.mmd.
// Giá nằm ở station_prices (trạm đi, trạm đến, loại xe); khung giá chỉ gom hiển thị: 2 tập trạm + các loại xe, KHÔNG lưu giá (trừ giá chờ).
// Quy tắc: kiểm tra và ghi trong MỘT giao dịch có khoá tư vấn; 1 (cặp, loại xe) chỉ thuộc 1 khung trên TOÀN hệ thống (409 PAIR_CLASH);
// cặp rời mọi khung thì xoá station_price (releaseOrphanPrices, common/pricing-sync.ts — network.ts / transport.ts cũng gọi khi tuyến, trạm của tuyến, loại xe thay đổi).
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsISO8601, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { Prisma, StationPrice } from '@prisma/client';
import { Db, PrismaService } from '../prisma.service';
import { assertFresh, conflict, invalid, notFound } from '../common/api-error';
import { ActivityService } from '../common/activity';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { IdPipe } from '../common/id.pipe';
import { BULK_MAX, bulk } from '../common/bulk';
import { FarePair, fareError, framePairs, overlapError, overlapStations, pairKey, priceStations } from '../common/price-rules';
import { releaseOrphanPrices } from '../common/pricing-sync';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const MAX_PRICE = 2_000_000_000;
const LOCK_KEY = 7_426_002;
const lock = (tx: Db) => tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
const ids = (xs: number[]) => [...new Set(xs)];
const nums = (xs: { station_id: bigint }[]) => xs.map((x) => Number(x.station_id)).sort((a, b) => a - b);

// ---------- DTO ----------

// Một loại xe được áp khung giá (vehicle_type_id + giá ghế đơn / giá ghế đôi).
class VehicleBody {
  @IsString() @MaxLength(200) vehicle_type: string;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PRICE) price?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PRICE) double_seat_price?: number | null;
}
// Body tạo khung giá: tuyến, danh sách trạm đi / đến, loại xe + giá.
class CreateBody {
  @IsInt() @Min(1) @Max(MAX_ID) route_id: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => VehicleBody) vehicles: VehicleBody[];
}
// Body sửa khung giá (các trường tùy chọn).
class UpdateBody {
  @IsArray() @ArrayMaxSize(500) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) from_station_ids: number[];
  @IsArray() @ArrayMaxSize(500) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) to_station_ids: number[];
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => VehicleBody) vehicles: VehicleBody[];
  @IsOptional() @IsISO8601() expected_updated_at?: string; // C1: updated_at của khung đọc lần trước; khác bản hiện tại → 409 STALE
}

interface Want {
  id: bigint;
  name: string;
  price: number | null;
  dbl: number;
}

// ---------- hiển thị ----------

const FRAME_INCLUDE = { vehicles: { include: { type: { select: { name: true } } } }, froms: true, tos: true } as const satisfies Prisma.PriceFrameInclude;
type FrameRow = Prisma.PriceFrameGetPayload<{ include: typeof FRAME_INCLUDE }>;

const priceMap = (prices: StationPrice[]) => new Map(prices.map((p) => [pairKey({ from: Number(p.from_station_id), to: Number(p.to_station_id), vehicleType: Number(p.vehicle_type_id) }), p]));

/** Khung + giá từng loại xe: giá cặp có giá đầu tiên (mọi cặp cùng mức), không có thì giá chờ, không có nữa thì null. */
function frameView(f: FrameRow, byKey: Map<string, StationPrice>, who: Map<string, { name: string; code: string | null }>) {
  const from = nums(f.froms);
  const to = nums(f.tos);
  const u = who.get(f.updated_by ?? '');
  return {
    route_id: Number(f.route_id), frame_id: f.frame_id, from_station_ids: from, to_station_ids: to,
    updated_at: f.updated_at.toISOString(), updated_by_name: u?.name ?? null, updated_by_code: u?.code ?? null, // admin gốc (không có nhân viên): code = null
    vehicles: [...f.vehicles].sort((a, b) => Number(a.vehicle_type_id - b.vehicle_type_id)).map((v) => {
      const hit = framePairs(from, to, [Number(v.vehicle_type_id)]).map((p) => byKey.get(pairKey(p))).find(Boolean);
      if (hit) return { vehicle_type: v.type.name, price: hit.price, double_seat_price: hit.double_seat_price, pending: false };
      return { vehicle_type: v.type.name, price: v.pending_price, double_seat_price: v.pending_double_seat_price ?? 0, pending: v.pending_price != null };
    }),
  };
}

// Nghiệp vụ Quản lý giá (khung giá theo tuyến): mỗi khung là tập (trạm đi × trạm đến × loại xe) → giá, ghi vào station_prices; không để hai khung trùng cặp.
@Injectable()
export class PricingService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Danh sách khung giá kèm bảng giá hiện hành của từng khung.
  async list() {
    const [frames, prices] = await Promise.all([
      this.db.priceFrame.findMany({ orderBy: [{ route_id: 'asc' }, { created_at: 'asc' }, { frame_id: 'asc' }], include: FRAME_INCLUDE }),
      this.db.stationPrice.findMany(),
    ]);
    const byKey = priceMap(prices);
    const who = await this.whoUpdated(this.db, frames);
    return frames.map((f) => frameView(f, byKey, who));
  }

  // Tên + mã NV người sửa cuối của các khung (họ tên nhân viên, không có thì username).
  private async whoUpdated(db: Db, frames: { updated_by: string | null }[]) {
    const uids = [...new Set(frames.map((f) => f.updated_by).filter((x): x is string => !!x))];
    const users = uids.length ? await db.user.findMany({ where: { user_id: { in: uids } }, select: { user_id: true, username: true, employee: { select: { full_name: true, employee_code: true } } } }) : [];
    return new Map(users.map((u) => [u.user_id, { name: u.employee?.full_name ?? u.username, code: u.employee?.employee_code ?? null }]));
  }

  // Dựng một khung giá đầy đủ (trạm đi / đến, loại xe, giá thật đang có trong station_prices).
  private async view(tx: Db, routeId: bigint, frameId: string) {
    const f = await tx.priceFrame.findUniqueOrThrow({ where: { route_id_frame_id: { route_id: routeId, frame_id: frameId } }, include: FRAME_INCLUDE });
    const prices = await tx.stationPrice.findMany({ where: { from_station_id: { in: f.froms.map((x) => x.station_id) }, to_station_id: { in: f.tos.map((x) => x.station_id) } } });
    return frameView(f, priceMap(prices), await this.whoUpdated(tx, [f]));
  }

  /** Tên loại xe → loại xe tuyến. Loại xe chưa có trong khung phải đang bật; loại xe khung đã có (`keep`) được giữ dù đã tắt. */
  private async resolveVehicles(tx: Db, list: VehicleBody[], allowNull: boolean, keep: Set<bigint> = new Set()): Promise<Want[]> {
    const types = await tx.vehicleType.findMany({ where: { scope: 'line', deleted_at: null }, select: { id: true, name: true, is_active: true } });
    const seen = new Set<bigint>();
    return list.map((v) => {
      const name = v.vehicle_type.trim();
      const t = types.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!t) throw invalid('VALIDATION_ERROR', `Loại xe "${name}" không tồn tại trong danh mục loại xe tuyến.`);
      if (!t.is_active && !keep.has(t.id)) throw invalid('VALIDATION_ERROR', `Loại xe "${t.name}" đang tắt.`);
      if (seen.has(t.id)) throw invalid('VALIDATION_ERROR', `Loại xe "${t.name}" bị lặp.`);
      seen.add(t.id);
      const dbl = v.double_seat_price ?? 0;
      if (v.price == null) {
        if (!allowNull) throw invalid('VALIDATION_ERROR', `${t.name}: Nhập giá ghế đơn.`);
        return { id: t.id, name: t.name, price: null, dbl };
      }
      const why = fareError(v.price, dbl);
      if (why) throw invalid('VALIDATION_ERROR', `${t.name}: ${why}`);
      return { id: t.id, name: t.name, price: v.price, dbl };
    });
  }

  // Tạo khung giá: khóa toàn cục, kiểm tuyến + trạm + loại xe, chặn trùng cặp với khung khác, ghi giá, nhật ký.
  async create(ctx: AuthCtx, b: CreateBody) {
    return this.db.$transaction(async (tx) => {
      await lock(tx);
      const route = await tx.route.findUnique({ where: { id: BigInt(b.route_id) }, select: { id: true, label: true } });
      if (!route) throw invalid('VALIDATION_ERROR', 'Tuyến không tồn tại.');
      const vehicles = await this.resolveVehicles(tx, b.vehicles, false);
      const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('price_frame_seq') AS n`;
      const frame_id = `pf${n}`;
      await tx.priceFrame.create({
        data: {
          route_id: route.id, frame_id, updated_by: ctx.userId,
          vehicles: { create: vehicles.map((v) => ({ vehicle_type_id: v.id, pending_price: v.price, pending_double_seat_price: v.dbl })) },
        },
      });
      await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'price_frame', entity_id: `${route.id}/${frame_id}`, summary: `Thêm khung giá tuyến ${route.label} (${vehicles.map((v) => v.name).join(', ')})` }, tx);
      return this.view(tx, route.id, frame_id);
    });
  }

  // Sửa khung giá: thêm / bớt trạm và loại xe, đồng bộ lại station_prices, chặn trùng cặp, ghi nhật ký.
  async update(ctx: AuthCtx, routeId: number, frameId: string, b: UpdateBody) {
    return this.db.$transaction(async (tx) => {
      await lock(tx);
      const cur = await tx.priceFrame.findUnique({ where: { route_id_frame_id: { route_id: BigInt(routeId), frame_id: frameId } }, include: { vehicles: true } });
      if (!cur) throw notFound('Không tìm thấy khung giá.');
      assertFresh(cur.updated_at, b.expected_updated_at);
      const route = await tx.route.findUniqueOrThrow({ where: { id: cur.route_id }, include: { from: true, to: true, pickup: true } });
      const from = ids(b.from_station_ids);
      const to = ids(b.to_station_ids);
      const set = { from: nums(route.from), to: nums(route.to), pickup: nums(route.pickup) };
      if (from.some((s) => !priceStations(set, 'from').includes(s))) throw invalid('VALIDATION_ERROR', 'Điểm đi phải thuộc trạm đi hoặc trạm nhận thêm của tuyến.');
      if (to.some((s) => !priceStations(set, 'to').includes(s))) throw invalid('VALIDATION_ERROR', 'Điểm đến phải thuộc trạm đến hoặc trạm nhận thêm của tuyến.');
      // Một trạm không thể vừa là điểm đi vừa là điểm đến của khung (frontend đã khoá; backend chặn cả request gọi thẳng API).
      const both = overlapStations(from, to);
      if (both.length) {
        const names = await tx.station.findMany({ where: { id: { in: both.map(BigInt) } }, select: { id: true, name: true }, orderBy: { id: 'asc' } });
        throw invalid('VALIDATION_ERROR', overlapError(names.map((s) => s.name)));
      }
      const vehicles = await this.resolveVehicles(tx, b.vehicles, true, new Set(cur.vehicles.map((v) => v.vehicle_type_id)));

      // DUY NHẤT: mỗi (cặp, loại xe) chỉ thuộc 1 khung trên toàn hệ thống (mọi tuyến).
      const mine = framePairs(from, to, vehicles.map((v) => Number(v.id)));
      await this.assertNoClash(tx, cur.route_id, frameId, mine);

      // Khung có cặp: ghi giá cho MỌI cặp của từng loại xe có giá (loại xe price null = chưa có giá, không ghi) rồi bỏ giá chờ.
      const hasPairs = mine.length > 0;
      for (const v of vehicles) {
        if (!hasPairs || v.price == null) continue;
        for (const p of framePairs(from, to, [Number(v.id)])) {
          const data = { price: v.price, double_seat_price: v.dbl };
          await tx.stationPrice.upsert({
            where: { from_station_id_to_station_id_vehicle_type_id: { from_station_id: BigInt(p.from), to_station_id: BigInt(p.to), vehicle_type_id: v.id } },
            update: { ...data, updated_by: ctx.userId },
            create: { from_station_id: BigInt(p.from), to_station_id: BigInt(p.to), vehicle_type_id: v.id, ...data, created_by: ctx.userId, updated_by: ctx.userId },
          });
        }
      }
      const key = { route_id: cur.route_id, frame_id: frameId };
      await tx.priceFrame.update({ where: { route_id_frame_id: key }, data: { updated_at: new Date(), updated_by: ctx.userId } });
      await tx.priceFrameFrom.deleteMany({ where: key });
      await tx.priceFrameTo.deleteMany({ where: key });
      await tx.priceFrameVehicle.deleteMany({ where: key });
      await tx.priceFrameFrom.createMany({ data: from.map((s) => ({ ...key, station_id: BigInt(s) })) });
      await tx.priceFrameTo.createMany({ data: to.map((s) => ({ ...key, station_id: BigInt(s) })) });
      await tx.priceFrameVehicle.createMany({
        data: vehicles.map((v) => ({ ...key, vehicle_type_id: v.id, ...(!hasPairs && v.price != null ? { pending_price: v.price, pending_double_seat_price: v.dbl } : {}) })),
      });
      await releaseOrphanPrices(tx);
      await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'price_frame', entity_id: `${routeId}/${frameId}`, summary: `Sửa khung giá tuyến ${route.label} (${vehicles.map((v) => v.name).join(', ')})`, detail: { from, to } }, tx);
      return this.view(tx, cur.route_id, frameId);
    });
  }

  // Chặn trùng: một cặp (đi, đến, loại xe) chỉ được thuộc MỘT khung giá của tuyến khác / khung khác.
  private async assertNoClash(tx: Db, routeId: bigint, frameId: string, mine: FarePair[]) {
    if (!mine.length) return;
    const want = new Set(mine.map(pairKey));
    const others = await tx.priceFrame.findMany({ where: { NOT: { route_id: routeId, frame_id: frameId } }, include: { vehicles: true, froms: true, tos: true, route: { select: { label: true } } } });
    for (const f of others) {
      const hit = framePairs(nums(f.froms), nums(f.tos), f.vehicles.map((v) => Number(v.vehicle_type_id))).find((p) => want.has(pairKey(p)));
      if (!hit) continue;
      const [st, vt] = await Promise.all([
        tx.station.findMany({ where: { id: { in: [BigInt(hit.from), BigInt(hit.to)] } }, select: { id: true, name: true } }),
        tx.vehicleType.findUnique({ where: { id: BigInt(hit.vehicleType) }, select: { name: true } }),
      ]);
      const name = (id: number) => st.find((s) => Number(s.id) === id)?.name ?? `#${id}`;
      throw conflict('PAIR_CLASH', `Cặp trạm "${name(hit.from)}" → "${name(hit.to)}" (${vt?.name ?? hit.vehicleType}) đã thuộc khung giá của tuyến "${f.route.label}" — mỗi cặp + loại xe chỉ có 1 giá, hãy sửa ở khung đó.`);
    }
  }

// Xóa khung giá rồi dọn các dòng giá không còn khung nào dùng (releaseOrphanPrices); ghi nhật ký.
  async remove(ctx: AuthCtx, routeId: number, frameId: string) {
    await this.db.$transaction(async (tx) => {
      await lock(tx);
      const cur = await tx.priceFrame.findUnique({ where: { route_id_frame_id: { route_id: BigInt(routeId), frame_id: frameId } }, include: { route: { select: { label: true } } } });
      if (!cur) throw notFound('Không tìm thấy khung giá.');
      await tx.priceFrame.delete({ where: { route_id_frame_id: { route_id: cur.route_id, frame_id: frameId } } });
      await releaseOrphanPrices(tx);
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'price_frame', entity_id: `${routeId}/${frameId}`, summary: `Xóa khung giá tuyến ${cur.route.label}` }, tx);
    });
  }
}

// Đọc danh sách dùng chung với các màn bán vé / phơi (khớp ghi chú ở pricingApi.ts); mọi request ghi cần manage_prices.
const READ = ['manage_prices', 'manage_routes', 'sell_ticket', 'book_ticket', 'change_price', 'create_trip', 'edit_trip', 'delete_trip'] as const;
const id = () => new IdPipe(MAX_ID);

// A3: xoá nhiều khung giá — khóa ghép (route_id, frame_id).
class FrameRef {
  @IsInt() @Min(1) @Max(MAX_ID) route_id: number;
  @IsString() @MaxLength(40) frame_id: string;
}
class DeleteManyBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(BULK_MAX) @ValidateNested({ each: true }) @Type(() => FrameRef) items: FrameRef[];
}

// Route /api/admin/price-frames (cần manage_prices).
@Controller('admin/price-frames')
export class PricingController {
  constructor(private readonly svc: PricingService) {}

  @RequirePermission(...READ) @Get()
  list() { return this.svc.list(); }
  @RequirePermission('manage_prices') @Post()
  create(@Auth() ctx: AuthCtx, @Body() b: CreateBody) { return this.svc.create(ctx, b); }
  @RequirePermission('manage_prices') @Patch(':routeId/:frameId')
  update(@Auth() ctx: AuthCtx, @Param('routeId', id()) r: number, @Param('frameId') f: string, @Body() b: UpdateBody) { return this.svc.update(ctx, r, f, b); }
  @RequirePermission('manage_prices') @Delete(':routeId/:frameId') @HttpCode(204)
  remove(@Auth() ctx: AuthCtx, @Param('routeId', id()) r: number, @Param('frameId') f: string) { return this.svc.remove(ctx, r, f); }
  // Kết quả theo "route_id/frame_id".
  @RequirePermission('manage_prices') @Post('delete-many') @HttpCode(200)
  removeMany(@Auth() ctx: AuthCtx, @Body() b: DeleteManyBody) { return bulk(b.items.map((x) => `${x.route_id}/${x.frame_id}`), (k) => { const [r, f] = k.split('/'); return this.svc.remove(ctx, Number(r), f); }); }
}
