-- ===== Chuyển module Nhân sự từ mô hình vai trò (roles) sang ERD v3.1 (loại nhân viên + admin gốc) =====
-- Dữ liệu CŨ bị bỏ: hồ sơ nhân viên, tài khoản không phải admin, vai trò, quyền riêng (đều là dữ liệu thử). GIỮ: tài khoản vai trò admin → admin gốc (cùng user_id, mật khẩu), nhật ký, mạng lưới tuyến, thiết lập vận tải.

-- 1. Bỏ bảng của mô hình vai trò + ràng buộc của xe tới nhân viên (tài xế / phụ xe mặc định về NULL, gán lại theo hồ sơ mới).
DROP TABLE "role_permissions";
DROP TABLE "user_permission_overrides";
DROP TRIGGER vehicles_staff_trg ON vehicles;
DROP FUNCTION vehicles_staff_check();
UPDATE vehicles SET default_driver_id = NULL, default_helper_id = NULL;
ALTER TABLE vehicles DROP CONSTRAINT vehicles_default_driver_id_fkey, DROP CONSTRAINT vehicles_default_helper_id_fkey;
DROP TABLE "employees" CASCADE;

-- 2. Nhóm quyền; permissions: module → group_key, description (nhãn cũ) → label, thêm description + protects_holder.
CREATE TABLE "permission_groups" ("key" TEXT NOT NULL, "label" TEXT NOT NULL, "sort_order" INTEGER NOT NULL DEFAULT 0, CONSTRAINT "permission_groups_pkey" PRIMARY KEY ("key"));
INSERT INTO "permission_groups" ("key", "label", "sort_order") VALUES
  ('ticket_seat', 'Vé & ghế', 1), ('trip_management', 'Chuyến / phơi xe', 2), ('catalog_admin', 'Quản lý danh mục (Admin)', 3), ('accounting', 'Kế toán', 4), ('hr_system', 'Nhân sự & hệ thống', 5);
DELETE FROM "permissions" WHERE "key" NOT IN ('book_ticket', 'sell_ticket', 'print_transship_ticket', 'view_activity_logs', 'manage_vehicles', 'manage_vehicle_types', 'manage_seat_layouts', 'manage_vehicle_seats');
ALTER TABLE "permissions" RENAME COLUMN "module" TO "group_key";
ALTER TABLE "permissions" RENAME COLUMN "description" TO "label";
ALTER TABLE "permissions" ALTER COLUMN "label" SET NOT NULL;
ALTER TABLE "permissions" ADD COLUMN "description" TEXT, ADD COLUMN "protects_holder" BOOLEAN NOT NULL DEFAULT false;
UPDATE "permissions" SET "group_key" = 'hr_system' WHERE "key" = 'view_activity_logs';

-- 3. users: bảng mới theo ERD, chép admin cũ thành admin gốc (is_root, không có hồ sơ nhân viên).
ALTER TABLE "user_sessions" DROP CONSTRAINT "user_sessions_user_id_fkey";
ALTER TABLE "users" RENAME TO "users_old";
ALTER TABLE "users_old" RENAME CONSTRAINT "users_pkey" TO "users_old_pkey";
ALTER INDEX "users_username_key" RENAME TO "users_old_username_key";
CREATE TABLE "users" (
    "user_id" UUID NOT NULL,
    "employee_id" BIGINT,
    "is_root" BOOLEAN NOT NULL DEFAULT false,
    "display_name" TEXT,
    "username" CITEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "password_changed_at" TIMESTAMPTZ,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "locked_at" TIMESTAMPTZ,
    "locked_by" UUID,
    "lock_reason" TEXT,
    "last_login_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "users_pkey" PRIMARY KEY ("user_id")
);
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
CREATE UNIQUE INDEX "users_employee_id_key" ON "users"("employee_id");
INSERT INTO "users" ("user_id", "is_root", "display_name", "username", "password_hash", "must_change_password", "is_active", "last_login_at", "created_at")
SELECT u."user_id", true, 'Quản trị viên hệ thống', lower(u."username"::text), u."password_hash", u."must_change_password", true, u."last_login_at", u."created_at"
FROM "users_old" u JOIN "roles" r ON r."id" = u."role_id" WHERE r."code" = 'admin' AND lower(u."username"::text) ~ '^[a-z0-9._-]{3,32}$';
DELETE FROM "user_sessions" WHERE "user_id" NOT IN (SELECT "user_id" FROM "users");

-- ===== Cấu trúc bảng mới (sinh bởi prisma migrate diff) =====
-- DropForeignKey
ALTER TABLE "users_old" DROP CONSTRAINT "users_created_by_fkey";

-- DropForeignKey
ALTER TABLE "users_old" DROP CONSTRAINT "users_role_id_fkey";

-- DropTable
DROP TABLE "employee_code_series";

-- DropTable
DROP TABLE "role_code_series";

-- DropTable
DROP TABLE "roles";

-- DropTable
DROP TABLE "users_old";

-- CreateTable
CREATE TABLE "employee_types" (
    "id" SMALLSERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" CITEXT NOT NULL,
    "requires_license" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,

    CONSTRAINT "employee_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_type_permissions" (
    "employee_type_id" SMALLINT NOT NULL,
    "permission_key" TEXT NOT NULL,

    CONSTRAINT "employee_type_permissions_pkey" PRIMARY KEY ("employee_type_id","permission_key")
);

-- CreateTable
CREATE TABLE "employee_type_grantable_permissions" (
    "employee_type_id" SMALLINT NOT NULL,
    "permission_key" TEXT NOT NULL,

    CONSTRAINT "employee_type_grantable_permissions_pkey" PRIMARY KEY ("employee_type_id","permission_key")
);

-- CreateTable
CREATE TABLE "employment_statuses" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "locks_account" BOOLEAN NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "employment_statuses_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" BIGSERIAL NOT NULL,
    "employee_type_id" SMALLINT NOT NULL,
    "employee_code" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone_number" TEXT,
    "email" CITEXT,
    "address" TEXT,
    "license" TEXT,
    "license_expiry" DATE,
    "hired_date" DATE,
    "left_date" DATE,
    "status_code" TEXT NOT NULL DEFAULT 'working',
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_stations" (
    "id" BIGSERIAL NOT NULL,
    "employee_id" BIGINT NOT NULL,
    "station_id" BIGINT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "valid_from" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_to" TIMESTAMPTZ,
    "reason" TEXT,
    "changed_by" UUID,

    CONSTRAINT "employee_stations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_scope_regions" (
    "id" BIGSERIAL NOT NULL,
    "employee_id" BIGINT NOT NULL,
    "region_id" BIGINT NOT NULL,
    "valid_from" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_to" TIMESTAMPTZ,
    "reason" TEXT,
    "changed_by" UUID,

    CONSTRAINT "employee_scope_regions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_type_history" (
    "id" BIGSERIAL NOT NULL,
    "employee_id" BIGINT NOT NULL,
    "employee_type_id" SMALLINT NOT NULL,
    "valid_from" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_to" TIMESTAMPTZ,
    "reason" TEXT,
    "changed_by" UUID,

    CONSTRAINT "employee_type_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_status_history" (
    "id" BIGSERIAL NOT NULL,
    "employee_id" BIGINT NOT NULL,
    "status_code" TEXT NOT NULL,
    "valid_from" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_to" TIMESTAMPTZ,
    "reason" TEXT,
    "changed_by" UUID,

    CONSTRAINT "employee_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employee_types_code_key" ON "employee_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "employee_types_name_key" ON "employee_types"("name");

-- CreateIndex
CREATE UNIQUE INDEX "employees_employee_code_key" ON "employees"("employee_code");

-- CreateIndex
CREATE INDEX "employees_employee_type_id_idx" ON "employees"("employee_type_id");

-- CreateIndex
CREATE INDEX "employees_status_code_idx" ON "employees"("status_code");

-- CreateIndex
CREATE INDEX "employees_phone_number_idx" ON "employees"("phone_number");

-- CreateIndex
CREATE INDEX "employee_stations_employee_id_idx" ON "employee_stations"("employee_id");

-- CreateIndex
CREATE INDEX "employee_scope_regions_employee_id_idx" ON "employee_scope_regions"("employee_id");

-- CreateIndex
CREATE INDEX "employee_type_history_employee_id_valid_from_idx" ON "employee_type_history"("employee_id", "valid_from");

-- CreateIndex
CREATE INDEX "employee_status_history_employee_id_valid_from_idx" ON "employee_status_history"("employee_id", "valid_from");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_group_key_fkey" FOREIGN KEY ("group_key") REFERENCES "permission_groups"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_type_permissions" ADD CONSTRAINT "employee_type_permissions_employee_type_id_fkey" FOREIGN KEY ("employee_type_id") REFERENCES "employee_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_type_permissions" ADD CONSTRAINT "employee_type_permissions_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_type_grantable_permissions" ADD CONSTRAINT "employee_type_grantable_permissions_employee_type_id_fkey" FOREIGN KEY ("employee_type_id") REFERENCES "employee_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_type_grantable_permissions" ADD CONSTRAINT "employee_type_grantable_permissions_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_employee_type_id_fkey" FOREIGN KEY ("employee_type_id") REFERENCES "employee_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_status_code_fkey" FOREIGN KEY ("status_code") REFERENCES "employment_statuses"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_stations" ADD CONSTRAINT "employee_stations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_stations" ADD CONSTRAINT "employee_stations_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_scope_regions" ADD CONSTRAINT "employee_scope_regions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_scope_regions" ADD CONSTRAINT "employee_scope_regions_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_type_history" ADD CONSTRAINT "employee_type_history_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_type_history" ADD CONSTRAINT "employee_type_history_employee_type_id_fkey" FOREIGN KEY ("employee_type_id") REFERENCES "employee_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_status_history" ADD CONSTRAINT "employee_status_history_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_status_history" ADD CONSTRAINT "employee_status_history_status_code_fkey" FOREIGN KEY ("status_code") REFERENCES "employment_statuses"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_default_driver_id_fkey" FOREIGN KEY ("default_driver_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_default_helper_id_fkey" FOREIGN KEY ("default_helper_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ===== CHECK / UNIQUE một phần / sequence / trigger của Plan/ERD_NhanSu_PhanQuyen.mmd (Prisma không biểu diễn được) =====
ALTER TABLE "users"
  ADD CONSTRAINT users_root_chk CHECK ((is_root AND employee_id IS NULL AND display_name IS NOT NULL) OR (NOT is_root AND employee_id IS NOT NULL)),
  ADD CONSTRAINT users_username_chk CHECK (username::text ~ '^[a-z0-9._-]{3,32}$'),
  ADD CONSTRAINT users_lock_chk CHECK (is_active OR (locked_at IS NOT NULL AND lock_reason IS NOT NULL));

ALTER TABLE "employee_types" ADD CONSTRAINT employee_types_code_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,31}$');
ALTER TABLE "employment_statuses" ADD CONSTRAINT employment_statuses_chk CHECK ((code <> 'working' OR NOT locks_account) AND (code <> 'left' OR locks_account));

-- Mã nhân viên NV00001...: một dãy chung, API lấy nextval (không dùng trigger).
CREATE SEQUENCE employee_code_seq START 1;
ALTER TABLE "employees"
  ADD CONSTRAINT employees_code_chk CHECK (employee_code ~ '^NV[0-9]{5,}$'),
  ADD CONSTRAINT employees_left_chk CHECK ((status_code = 'left') = (left_date IS NOT NULL)),
  ADD CONSTRAINT employees_dates_chk CHECK (left_date IS NULL OR hired_date IS NULL OR left_date >= hired_date);

-- Lịch sử: mỗi dòng đang áp dụng (valid_to IS NULL) duy nhất; trạm chính tối đa 1 dòng đang áp dụng. >= vì mở và đóng có thể cùng một giao dịch (now() cố định).
CREATE UNIQUE INDEX employee_stations_open_key ON employee_stations (employee_id, station_id) WHERE valid_to IS NULL;
CREATE UNIQUE INDEX employee_stations_primary_key ON employee_stations (employee_id) WHERE valid_to IS NULL AND is_primary;
CREATE INDEX employee_stations_station_idx ON employee_stations (station_id) WHERE valid_to IS NULL;
CREATE UNIQUE INDEX employee_scope_regions_open_key ON employee_scope_regions (employee_id, region_id) WHERE valid_to IS NULL;
CREATE INDEX employee_scope_regions_region_idx ON employee_scope_regions (region_id) WHERE valid_to IS NULL;
CREATE UNIQUE INDEX employee_type_history_open_key ON employee_type_history (employee_id) WHERE valid_to IS NULL;
CREATE UNIQUE INDEX employee_status_history_open_key ON employee_status_history (employee_id) WHERE valid_to IS NULL;
ALTER TABLE employee_stations ADD CONSTRAINT employee_stations_range_chk CHECK (valid_to IS NULL OR valid_to >= valid_from);
ALTER TABLE employee_scope_regions ADD CONSTRAINT employee_scope_regions_range_chk CHECK (valid_to IS NULL OR valid_to >= valid_from);
ALTER TABLE employee_type_history ADD CONSTRAINT employee_type_history_range_chk CHECK (valid_to IS NULL OR valid_to >= valid_from);
ALTER TABLE employee_status_history ADD CONSTRAINT employee_status_history_range_chk CHECK (valid_to IS NULL OR valid_to >= valid_from);
CREATE INDEX users_locked_idx ON users (is_active) WHERE is_active = false;

-- Trạng thái làm việc hệ thống (working luôn mở tài khoản, left luôn khóa, suspended mặc định khóa).
INSERT INTO employment_statuses (code, name, locks_account, is_system, sort_order) VALUES
  ('working', 'Đang làm việc', false, true, 1), ('suspended', 'Tạm ngưng', true, true, 2), ('left', 'Nghỉ việc', true, true, 3);

-- Tài xế / phụ xe mặc định của xe (thay trigger cũ dùng employees.kind). ponytail: M06 chưa chốt tiêu chí nên tạm: tài xế = loại nhân viên có requires_license,
-- phụ xe = loại có mã 'helper'; đổi tiêu chí ở đây VÀ ở VehiclesService.staffKind (transport.ts).
CREATE FUNCTION vehicles_staff_check() RETURNS trigger AS $$
BEGIN
  IF NEW.default_driver_id IS NOT NULL AND NOT COALESCE(
       (SELECT t.requires_license FROM employees e JOIN employee_types t ON t.id = e.employee_type_id WHERE e.id = NEW.default_driver_id), false) THEN
    RAISE EXCEPTION 'Tài xế mặc định phải là nhân viên thuộc loại có bằng lái.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.default_helper_id IS NOT NULL AND (
       NOT COALESCE((SELECT t.code = 'helper' FROM employees e JOIN employee_types t ON t.id = e.employee_type_id WHERE e.id = NEW.default_helper_id), false)
       OR (SELECT scope FROM vehicle_types WHERE id = NEW.vehicle_type_id) <> 'line') THEN
    RAISE EXCEPTION 'Phụ xe phải là nhân viên loại phụ xe và chỉ xe tuyến mới có phụ xe.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER vehicles_staff_trg BEFORE INSERT OR UPDATE ON vehicles FOR EACH ROW EXECUTE FUNCTION vehicles_staff_check();
