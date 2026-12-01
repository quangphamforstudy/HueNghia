-- CreateTable
CREATE TABLE "seat_codes" (
    "code" TEXT NOT NULL,
    "floor" SMALLINT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ,
    "permission_key" TEXT NOT NULL DEFAULT 'manage_vehicle_seats',

    CONSTRAINT "seat_codes_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "seat_layouts" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_double_deck" BOOLEAN NOT NULL DEFAULT false,
    "cols_per_row" SMALLINT NOT NULL,
    "driver_seat_label" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ,
    "permission_key" TEXT NOT NULL DEFAULT 'manage_seat_layouts',

    CONSTRAINT "seat_layouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "layout_seats" (
    "layout_id" BIGINT NOT NULL,
    "seat_code" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "label" TEXT,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "permission_key" TEXT NOT NULL DEFAULT 'manage_seat_layouts',

    CONSTRAINT "layout_seats_pkey" PRIMARY KEY ("layout_id","seat_code")
);

-- CreateTable
CREATE TABLE "vehicle_types" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "scope" TEXT NOT NULL,
    "is_passenger" BOOLEAN NOT NULL,
    "is_cargo" BOOLEAN NOT NULL,
    "seat_count" INTEGER,
    "default_layout_id" BIGINT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ,
    "permission_key" TEXT NOT NULL DEFAULT 'manage_vehicle_types',

    CONSTRAINT "vehicle_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" BIGSERIAL NOT NULL,
    "plate" TEXT NOT NULL,
    "vehicle_type_id" BIGINT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "default_driver_id" BIGINT,
    "default_helper_id" BIGINT,
    "permission_key" TEXT NOT NULL DEFAULT 'manage_vehicles',

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_plate_key" ON "vehicles"("plate");

-- AddForeignKey
ALTER TABLE "seat_codes" ADD CONSTRAINT "seat_codes_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_layouts" ADD CONSTRAINT "seat_layouts_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "layout_seats" ADD CONSTRAINT "layout_seats_layout_id_fkey" FOREIGN KEY ("layout_id") REFERENCES "seat_layouts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "layout_seats" ADD CONSTRAINT "layout_seats_seat_code_fkey" FOREIGN KEY ("seat_code") REFERENCES "seat_codes"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "layout_seats" ADD CONSTRAINT "layout_seats_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_types" ADD CONSTRAINT "vehicle_types_default_layout_id_fkey" FOREIGN KEY ("default_layout_id") REFERENCES "seat_layouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_types" ADD CONSTRAINT "vehicle_types_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_vehicle_type_id_fkey" FOREIGN KEY ("vehicle_type_id") REFERENCES "vehicle_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_default_driver_id_fkey" FOREIGN KEY ("default_driver_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_default_helper_id_fkey" FOREIGN KEY ("default_helper_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===== CHECK / UNIQUE một phần / trigger / view của Plan/ERD_ThietLapVanTai_v2.mmd (Prisma không biểu diễn được) =====
ALTER TABLE seat_codes
  ADD CONSTRAINT seat_codes_floor_chk CHECK (floor IN (1, 2)),
  ADD CONSTRAINT seat_codes_code_chk CHECK (code = btrim(code) AND code <> ''),
  ADD CONSTRAINT seat_codes_permission_chk CHECK (permission_key = 'manage_vehicle_seats');

ALTER TABLE seat_layouts
  ADD CONSTRAINT seat_layouts_cols_chk CHECK (cols_per_row IN (2, 3)),
  ADD CONSTRAINT seat_layouts_permission_chk CHECK (permission_key = 'manage_seat_layouts');
CREATE UNIQUE INDEX seat_layouts_name_live_key ON seat_layouts (lower(name)) WHERE deleted_at IS NULL;

ALTER TABLE layout_seats ADD CONSTRAINT layout_seats_permission_chk CHECK (permission_key = 'manage_seat_layouts');

ALTER TABLE vehicle_types
  ADD CONSTRAINT vehicle_types_scope_chk CHECK (scope IN ('line', 'shuttle')),
  ADD CONSTRAINT vehicle_types_kind_chk CHECK (is_passenger OR is_cargo),
  ADD CONSTRAINT vehicle_types_layout_passenger_chk CHECK (is_passenger OR default_layout_id IS NULL),
  ADD CONSTRAINT vehicle_types_line_layout_chk CHECK (NOT (is_passenger AND scope = 'line') OR default_layout_id IS NOT NULL),
  ADD CONSTRAINT vehicle_types_seat_count_chk CHECK (
    CASE WHEN NOT is_passenger THEN seat_count = 0
         WHEN default_layout_id IS NOT NULL THEN seat_count IS NULL
         ELSE seat_count >= 1 END),
  ADD CONSTRAINT vehicle_types_permission_chk CHECK (permission_key = 'manage_vehicle_types');
CREATE UNIQUE INDEX vehicle_types_name_live_key ON vehicle_types (lower(name)) WHERE deleted_at IS NULL;

ALTER TABLE vehicles
  ADD CONSTRAINT vehicles_plate_chk CHECK (plate = upper(regexp_replace(plate, '\s', '', 'g')) AND plate <> ''),
  ADD CONSTRAINT vehicles_permission_chk CHECK (permission_key = 'manage_vehicles');

-- Ghế tầng 2 chỉ có trong sơ đồ 2 tầng.
CREATE FUNCTION layout_seats_floor_check() RETURNS trigger AS $$
BEGIN
  IF (SELECT floor FROM seat_codes WHERE code = NEW.seat_code) = 2
     AND NOT (SELECT is_double_deck FROM seat_layouts WHERE id = NEW.layout_id) THEN
    RAISE EXCEPTION 'Ghế tầng 2 chỉ có trong sơ đồ 2 tầng (%).', NEW.seat_code USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER layout_seats_floor_trg BEFORE INSERT OR UPDATE ON layout_seats FOR EACH ROW EXECUTE FUNCTION layout_seats_floor_check();

-- Tài xế mặc định phải là employees.kind = driver; phụ xe là kind = helper và chỉ xe tuyến mới có phụ xe.
CREATE FUNCTION vehicles_staff_check() RETURNS trigger AS $$
BEGIN
  IF NEW.default_driver_id IS NOT NULL AND (SELECT kind FROM employees WHERE id = NEW.default_driver_id) <> 'driver' THEN
    RAISE EXCEPTION 'Tài xế mặc định phải là nhân viên loại tài xế.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.default_helper_id IS NOT NULL AND (
       (SELECT kind FROM employees WHERE id = NEW.default_helper_id) <> 'helper'
       OR (SELECT scope FROM vehicle_types WHERE id = NEW.vehicle_type_id) <> 'line') THEN
    RAISE EXCEPTION 'Phụ xe phải là nhân viên loại phụ xe và chỉ xe tuyến mới có phụ xe.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER vehicles_staff_trg BEFORE INSERT OR UPDATE ON vehicles FOR EACH ROW EXECUTE FUNCTION vehicles_staff_check();

-- Số ghế của xe KHÔNG có cột: sơ đồ mặc định của loại xe → số ô không ẩn; không có sơ đồ → số chỗ nhập tay của loại xe.
CREATE VIEW v_vehicle_seats AS
SELECT v.id AS vehicle_id,
       CASE WHEN t.default_layout_id IS NOT NULL
            THEN (SELECT COUNT(*) FROM layout_seats ls WHERE ls.layout_id = t.default_layout_id AND NOT ls.is_hidden)::int
            ELSE t.seat_count END AS seat_count
FROM vehicles v JOIN vehicle_types t ON t.id = v.vehicle_type_id;
