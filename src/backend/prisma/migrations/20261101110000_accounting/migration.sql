-- ERD_KeToan (đã chốt 31/10/2026): duyệt doanh thu phơi đã đóng băng, danh mục chi, yêu cầu chi → phiếu chi, sổ dầu, tài sản cố định, công nợ đối tác, đăng kiểm / bảo hiểm xe.
-- Số tiền dùng BIGINT (xe > 2,1 tỷ); các giá trị suy ra (đã trả, còn nợ, khấu hao, trạng thái hạn) KHÔNG lưu, backend tính (K12).

CREATE SEQUENCE expense_request_seq START 1; -- YCC-0001
CREATE SEQUENCE expense_voucher_seq START 1; -- CHI-0001
CREATE SEQUENCE partner_debt_seq START 1;    -- CN-001

-- ---------- doanh thu ----------
CREATE TABLE "revenue_approvals" (
    "id" BIGSERIAL NOT NULL,
    "trip_id" BIGINT NOT NULL,
    "approved_by" UUID NOT NULL,
    "approved_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    "note" TEXT,
    CONSTRAINT "revenue_approvals_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "revenue_approvals_trip_id_key" ON "revenue_approvals"("trip_id");
ALTER TABLE "revenue_approvals" ADD CONSTRAINT "revenue_approvals_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "revenue_approvals" ADD CONSTRAINT "revenue_approvals_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- danh mục chi (K10: không xóa cứng, chỉ tắt) ----------
CREATE TABLE "expense_groups" (
    "id" BIGSERIAL NOT NULL,
    "name" CITEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "expense_groups_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "expense_groups_name_key" ON "expense_groups"("name");
CREATE TABLE "expense_categories" (
    "id" BIGSERIAL NOT NULL,
    "group_id" BIGINT NOT NULL,
    "name" CITEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "expense_categories_group_name_key" ON "expense_categories"("group_id", "name");
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "expense_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- yêu cầu chi (K4–K7) ----------
CREATE TABLE "expense_requests" (
    "id" BIGSERIAL NOT NULL,
    "request_code" TEXT NOT NULL,
    "requested_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    "requester_user_id" UUID NOT NULL,
    "station_id" BIGINT NOT NULL,
    "category_id" BIGINT NOT NULL,
    "vehicle_id" BIGINT,
    "payee" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "reject_reason" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "cancel_reason" TEXT,
    "is_legacy" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "expense_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "expense_requests_request_code_key" ON "expense_requests"("request_code");
CREATE INDEX expense_requests_status_idx ON expense_requests (status, station_id);
ALTER TABLE expense_requests ADD CONSTRAINT expense_requests_chk CHECK (
  amount > 0 AND status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')
  AND (status NOT IN ('APPROVED', 'REJECTED') OR (decided_by IS NOT NULL AND decided_at IS NOT NULL))
  AND (status <> 'REJECTED' OR btrim(coalesce(reject_reason, '')) <> '')
  AND (status <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND btrim(coalesce(cancel_reason, '')) <> ''))
  -- K5: người duyệt / từ chối KHÁC người nhập (kể cả admin gốc); dòng chuyển từ bản cũ được miễn.
  AND (is_legacy OR decided_by IS NULL OR decided_by <> requester_user_id));
ALTER TABLE "expense_requests" ADD CONSTRAINT "expense_requests_requester_fkey" FOREIGN KEY ("requester_user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_requests" ADD CONSTRAINT "expense_requests_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_requests" ADD CONSTRAINT "expense_requests_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_requests" ADD CONSTRAINT "expense_requests_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "expense_requests" ADD CONSTRAINT "expense_requests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_requests" ADD CONSTRAINT "expense_requests_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- phiếu chi (K8: không sửa, nhập sai thì hủy VOID) ----------
CREATE TABLE "expense_vouchers" (
    "id" BIGSERIAL NOT NULL,
    "voucher_code" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "request_id" BIGINT,
    "category_id" BIGINT NOT NULL,
    "vehicle_id" BIGINT,
    "station_id" BIGINT NOT NULL,
    "payee" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "voucher_date" DATE NOT NULL,
    "payment_method" TEXT NOT NULL DEFAULT 'Tiền mặt',
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    "status" TEXT NOT NULL DEFAULT 'PAID',
    "void_by" UUID,
    "void_at" TIMESTAMPTZ,
    "void_reason" TEXT,
    CONSTRAINT "expense_vouchers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "expense_vouchers_voucher_code_key" ON "expense_vouchers"("voucher_code");
CREATE UNIQUE INDEX "expense_vouchers_request_id_key" ON "expense_vouchers"("request_id");
CREATE INDEX expense_vouchers_date_idx ON expense_vouchers (voucher_date, station_id);
ALTER TABLE expense_vouchers ADD CONSTRAINT expense_vouchers_chk CHECK (
  amount > 0 AND source IN ('REQUEST', 'DIRECT') AND status IN ('PAID', 'VOID') AND payment_method IN ('Tiền mặt', 'Chuyển khoản', 'VETC')
  AND ((source = 'REQUEST') = (request_id IS NOT NULL))
  AND (status <> 'VOID' OR (void_by IS NOT NULL AND void_at IS NOT NULL AND btrim(coalesce(void_reason, '')) <> '')));
ALTER TABLE "expense_vouchers" ADD CONSTRAINT "expense_vouchers_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "expense_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_vouchers" ADD CONSTRAINT "expense_vouchers_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_vouchers" ADD CONSTRAINT "expense_vouchers_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "expense_vouchers" ADD CONSTRAINT "expense_vouchers_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_vouchers" ADD CONSTRAINT "expense_vouchers_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_vouchers" ADD CONSTRAINT "expense_vouchers_void_by_fkey" FOREIGN KEY ("void_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Phiếu chi chỉ đổi PAID → VOID (kèm void_*), không sửa các cột khác, không xóa.
CREATE FUNCTION expense_voucher_guard_trg() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Phiếu chi không được xóa, chỉ hủy (VOID).'; END IF;
  IF OLD.status = 'PAID' AND NEW.status = 'VOID' AND (OLD.voucher_code, OLD.source, OLD.request_id, OLD.category_id, OLD.vehicle_id, OLD.station_id, OLD.payee, OLD.amount, OLD.voucher_date, OLD.payment_method, OLD.note, OLD.created_by)
     IS NOT DISTINCT FROM (NEW.voucher_code, NEW.source, NEW.request_id, NEW.category_id, NEW.vehicle_id, NEW.station_id, NEW.payee, NEW.amount, NEW.voucher_date, NEW.payment_method, NEW.note, NEW.created_by) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Phiếu chi không được sửa, nhập sai thì hủy rồi lập lại.';
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER expense_voucher_guard BEFORE UPDATE OR DELETE ON expense_vouchers FOR EACH ROW EXECUTE FUNCTION expense_voucher_guard_trg();

-- ---------- các sổ nghiệp vụ (K12) ----------
CREATE TABLE "fuel_logs" (
    "id" BIGSERIAL NOT NULL,
    "log_date" DATE NOT NULL,
    "vehicle_id" BIGINT NOT NULL,
    "driver_employee_id" BIGINT,
    "trip_code_text" TEXT,
    "distance_km" INTEGER NOT NULL,
    "fuel_liters" DECIMAL(8,2) NOT NULL,
    "standard_l_per_100km" DECIMAL(6,2) NOT NULL,
    "fuel_cost" INTEGER NOT NULL,
    "fuel_station" TEXT,
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "fuel_logs_pkey" PRIMARY KEY ("id")
);
ALTER TABLE fuel_logs ADD CONSTRAINT fuel_logs_chk CHECK (distance_km > 0 AND fuel_liters > 0 AND standard_l_per_100km > 0 AND fuel_cost >= 0);
ALTER TABLE "fuel_logs" ADD CONSTRAINT "fuel_logs_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fuel_logs" ADD CONSTRAINT "fuel_logs_driver_fkey" FOREIGN KEY ("driver_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "fuel_logs" ADD CONSTRAINT "fuel_logs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "fixed_assets" (
    "id" BIGSERIAL NOT NULL,
    "asset_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "vehicle_id" BIGINT,
    "original_value" BIGINT NOT NULL,
    "useful_months" INTEGER NOT NULL,
    "in_service_date" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "fixed_assets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "fixed_assets_asset_code_key" ON "fixed_assets"("asset_code");
ALTER TABLE fixed_assets ADD CONSTRAINT fixed_assets_chk CHECK (original_value > 0 AND useful_months > 0);
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "partner_debts" (
    "id" BIGSERIAL NOT NULL,
    "debt_code" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "partner_name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "total_amount" BIGINT NOT NULL,
    "due_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "partner_debts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "partner_debts_debt_code_key" ON "partner_debts"("debt_code");
ALTER TABLE partner_debts ADD CONSTRAINT partner_debts_chk CHECK (total_amount > 0 AND direction IN ('RECEIVABLE', 'PAYABLE') AND status IN ('OPEN', 'SETTLED', 'CANCELLED'));
ALTER TABLE "partner_debts" ADD CONSTRAINT "partner_debts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "partner_debt_payments" (
    "id" BIGSERIAL NOT NULL,
    "debt_id" BIGINT NOT NULL,
    "paid_at" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "expense_voucher_id" BIGINT,
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ,
    "voided_by" UUID,
    "void_reason" TEXT,
    CONSTRAINT "partner_debt_payments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "partner_debt_payments_voucher_key" ON "partner_debt_payments"("expense_voucher_id");
CREATE INDEX partner_debt_payments_idx ON partner_debt_payments (debt_id);
ALTER TABLE partner_debt_payments ADD CONSTRAINT partner_debt_payments_chk CHECK (amount > 0 AND method IN ('Tiền mặt', 'Chuyển khoản')
  AND (voided_at IS NULL OR (voided_by IS NOT NULL AND btrim(coalesce(void_reason, '')) <> '')));
ALTER TABLE "partner_debt_payments" ADD CONSTRAINT "partner_debt_payments_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "partner_debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "partner_debt_payments" ADD CONSTRAINT "partner_debt_payments_voucher_fkey" FOREIGN KEY ("expense_voucher_id") REFERENCES "expense_vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner_debt_payments" ADD CONSTRAINT "partner_debt_payments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner_debt_payments" ADD CONSTRAINT "partner_debt_payments_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Dòng thanh toán chỉ thêm; chỉ cho đổi voided_* khi hủy.
CREATE FUNCTION partner_debt_payment_guard_trg() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Dòng thanh toán công nợ không được xóa, chỉ hủy.'; END IF;
  IF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL AND (OLD.debt_id, OLD.paid_at, OLD.amount, OLD.method, OLD.expense_voucher_id, OLD.created_by) IS NOT DISTINCT FROM (NEW.debt_id, NEW.paid_at, NEW.amount, NEW.method, NEW.expense_voucher_id, NEW.created_by) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Dòng thanh toán công nợ không được sửa.';
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER partner_debt_payment_guard BEFORE UPDATE OR DELETE ON partner_debt_payments FOR EACH ROW EXECUTE FUNCTION partner_debt_payment_guard_trg();

CREATE TABLE "vehicle_compliances" (
    "id" BIGSERIAL NOT NULL,
    "vehicle_id" BIGINT NOT NULL,
    "inspection_due_date" DATE,
    "compulsory_insurance_due_date" DATE,
    "hull_insurance_due_date" DATE,
    "badge_due_date" DATE,
    "note" TEXT,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "vehicle_compliances_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "vehicle_compliances_vehicle_id_key" ON "vehicle_compliances"("vehicle_id");
ALTER TABLE "vehicle_compliances" ADD CONSTRAINT "vehicle_compliances_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_compliances" ADD CONSTRAINT "vehicle_compliances_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tham số cảnh báo đăng kiểm / bảo hiểm (K12): cảnh báo khi còn ≤ N ngày.
INSERT INTO app_settings (key, value) VALUES ('vehicle_compliance_warn_days', '30') ON CONFLICT (key) DO NOTHING;
