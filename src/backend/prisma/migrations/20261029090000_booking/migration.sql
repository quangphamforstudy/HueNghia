-- AlterTable
ALTER TABLE "regions" ADD COLUMN     "is_system" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "stations" ADD COLUMN     "is_system" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "trip_seats" ADD COLUMN     "qr_text" TEXT,
ADD COLUMN     "ticket_id" BIGINT;

-- CreateTable
CREATE TABLE "agents" (
    "id" BIGSERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" CITEXT NOT NULL,
    "phone" TEXT,
    "note" TEXT,
    "commission_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" BIGSERIAL NOT NULL,
    "customer_code" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "full_name" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "tickets" (
    "id" BIGSERIAL NOT NULL,
    "trip_id" BIGINT NOT NULL,
    "ticket_no" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'counter',
    "hold_expires_at" TIMESTAMPTZ,
    "group_ticket_id" BIGINT,
    "transferred_from_ticket_id" BIGINT,
    "restored_from_cancellation_id" BIGINT,
    "customer_id" BIGINT,
    "customer_name" TEXT,
    "phone" TEXT,
    "phone_extra" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "guest_type" TEXT NOT NULL,
    "first_stop" TEXT NOT NULL,
    "last_stop" TEXT NOT NULL,
    "from_station_id" BIGINT,
    "to_station_id" BIGINT,
    "pickup_address" TEXT,
    "dropoff_address" TEXT,
    "has_luggage" BOOLEAN NOT NULL DEFAULT false,
    "luggage_note" TEXT,
    "note" TEXT,
    "unit_price" INTEGER NOT NULL,
    "is_double_seat" BOOLEAN NOT NULL DEFAULT false,
    "zero_price_reason" TEXT,
    "sold_at" TIMESTAMPTZ,
    "agent_id" BIGINT,
    "agent_name" TEXT,
    "agent_commission_rate" DECIMAL(5,2),
    "selling_station_id" BIGINT NOT NULL,
    "sold_by" UUID NOT NULL,
    "booked_station_id" BIGINT NOT NULL,
    "booked_by" UUID NOT NULL,
    "sold_phase" TEXT NOT NULL,
    "reopen_event_id" BIGINT,
    "settled_reopen_event_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seat_cancellations" (
    "id" BIGSERIAL NOT NULL,
    "ticket_id" BIGINT NOT NULL,
    "trip_id" BIGINT NOT NULL,
    "seat_code" TEXT NOT NULL,
    "prev_status" TEXT NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "cancelled_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_by" UUID NOT NULL,

    CONSTRAINT "seat_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_payments" (
    "id" BIGSERIAL NOT NULL,
    "ticket_id" BIGINT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT,
    "reason" TEXT,
    "reference" TEXT,
    "counterpart_payment_id" BIGINT,
    "station_id" BIGINT NOT NULL,
    "created_by" UUID NOT NULL,
    "reopen_event_id" BIGINT,
    "paid_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_history" (
    "id" BIGSERIAL NOT NULL,
    "ticket_id" BIGINT NOT NULL,
    "trip_id" BIGINT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "event_type" TEXT NOT NULL,
    "reason" TEXT,
    "changed_fields" TEXT,
    "payment_id" BIGINT,
    "cancellation_id" BIGINT,
    "activity_log_id" BIGINT,
    "ticket_no" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "group_ticket_id" BIGINT,
    "transferred_from_ticket_id" BIGINT,
    "restored_from_cancellation_id" BIGINT,
    "customer_id" BIGINT,
    "customer_name" TEXT,
    "phone" TEXT,
    "phone_extra" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "guest_type" TEXT NOT NULL,
    "first_stop" TEXT NOT NULL,
    "last_stop" TEXT NOT NULL,
    "from_station_id" BIGINT,
    "to_station_id" BIGINT,
    "pickup_address" TEXT,
    "dropoff_address" TEXT,
    "has_luggage" BOOLEAN NOT NULL DEFAULT false,
    "luggage_note" TEXT,
    "note" TEXT,
    "unit_price" INTEGER NOT NULL,
    "is_double_seat" BOOLEAN NOT NULL DEFAULT false,
    "zero_price_reason" TEXT,
    "sold_at" TIMESTAMPTZ,
    "agent_id" BIGINT,
    "agent_name" TEXT,
    "agent_commission_rate" DECIMAL(5,2),
    "selling_station_id" BIGINT NOT NULL,
    "sold_by" UUID NOT NULL,
    "booked_station_id" BIGINT NOT NULL,
    "booked_by" UUID NOT NULL,
    "sold_phase" TEXT NOT NULL,
    "reopen_event_id" BIGINT,
    "settled_reopen_event_id" BIGINT,
    "seat_codes" TEXT NOT NULL,
    "seat_count" INTEGER NOT NULL,
    "sub_seat_count" INTEGER NOT NULL DEFAULT 0,
    "total_amount" INTEGER NOT NULL,
    "paid_amount" INTEGER NOT NULL,
    "trip_depart_at" TIMESTAMPTZ,
    "trip_route_name" TEXT,
    "vehicle_plate" TEXT,
    "acted_by" UUID NOT NULL,
    "acted_station_id" BIGINT NOT NULL,
    "acted_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agents_code_key" ON "agents"("code");

-- CreateIndex
CREATE UNIQUE INDEX "agents_name_key" ON "agents"("name");

-- CreateIndex
CREATE UNIQUE INDEX "customers_customer_code_key" ON "customers"("customer_code");

-- CreateIndex
CREATE UNIQUE INDEX "customers_phone_key" ON "customers"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "tickets_id_trip_id_key" ON "tickets"("id", "trip_id");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_payments_counterpart_payment_id_key" ON "ticket_payments"("counterpart_payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_history_ticket_id_version_no_key" ON "ticket_history"("ticket_id", "version_no");

-- AddForeignKey
ALTER TABLE "trip_seats" ADD CONSTRAINT "trip_seats_ticket_id_trip_id_fkey" FOREIGN KEY ("ticket_id", "trip_id") REFERENCES "tickets"("id", "trip_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_group_ticket_id_trip_id_fkey" FOREIGN KEY ("group_ticket_id", "trip_id") REFERENCES "tickets"("id", "trip_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_transferred_from_ticket_id_fkey" FOREIGN KEY ("transferred_from_ticket_id") REFERENCES "tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_restored_from_cancellation_id_fkey" FOREIGN KEY ("restored_from_cancellation_id") REFERENCES "seat_cancellations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_from_station_id_fkey" FOREIGN KEY ("from_station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_to_station_id_fkey" FOREIGN KEY ("to_station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_selling_station_id_fkey" FOREIGN KEY ("selling_station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_booked_station_id_fkey" FOREIGN KEY ("booked_station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_sold_by_fkey" FOREIGN KEY ("sold_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_booked_by_fkey" FOREIGN KEY ("booked_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_reopen_event_id_fkey" FOREIGN KEY ("reopen_event_id") REFERENCES "trip_reopen_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_settled_reopen_event_id_fkey" FOREIGN KEY ("settled_reopen_event_id") REFERENCES "trip_reopen_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_cancellations" ADD CONSTRAINT "seat_cancellations_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_cancellations" ADD CONSTRAINT "seat_cancellations_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_cancellations" ADD CONSTRAINT "seat_cancellations_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_payments" ADD CONSTRAINT "ticket_payments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_payments" ADD CONSTRAINT "ticket_payments_counterpart_payment_id_fkey" FOREIGN KEY ("counterpart_payment_id") REFERENCES "ticket_payments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ticket_payments" ADD CONSTRAINT "ticket_payments_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_payments" ADD CONSTRAINT "ticket_payments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_payments" ADD CONSTRAINT "ticket_payments_reopen_event_id_fkey" FOREIGN KEY ("reopen_event_id") REFERENCES "trip_reopen_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_ticket_id_trip_id_fkey" FOREIGN KEY ("ticket_id", "trip_id") REFERENCES "tickets"("id", "trip_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "ticket_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_cancellation_id_fkey" FOREIGN KEY ("cancellation_id") REFERENCES "seat_cancellations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_activity_log_id_fkey" FOREIGN KEY ("activity_log_id") REFERENCES "activity_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_acted_by_fkey" FOREIGN KEY ("acted_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_acted_station_id_fkey" FOREIGN KEY ("acted_station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ===== Phần viết tay (Plan/ERD_DatVe): extension, dãy số, CHECK, trigger, index, view, dữ liệu hệ thống =====
-- Lỗi trigger dùng mã 23514 (check_violation) như các migration trước. API vẫn kiểm trước và báo lỗi tiếng Việt; đây là lớp phòng thủ thứ hai.
-- Khóa sau khởi hành (B12): người có edit_after_departure / admin gốc được miễn — API đặt SELECT set_config('app.lock_exempt', 'on', true) trong giao dịch (DB không tự biết quyền của app).

CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SEQUENCE ticket_no_seq START 1;      -- B3: SGCD-0001, một dãy duy nhất
CREATE SEQUENCE customer_code_seq START 1;  -- B14: KH0001..
CREATE SEQUENCE agent_code_seq START 1;     -- DL001..

-- ---------- trạm / tỉnh hệ thống "Admin" (ERD: station cần dòng hệ thống Admin; admin gốc không có trạm làm việc) ----------
INSERT INTO regions (code, name, active, is_system, sort_order, updated_at) VALUES ('HT', 'Hệ thống', false, true, 0, CURRENT_TIMESTAMP);
INSERT INTO stations (name, code, region_id, active, is_system, sort_order, updated_at)
  SELECT 'Admin', 'HT01', id, false, true, 0, CURRENT_TIMESTAMP FROM regions WHERE code = 'HT';

-- ---------- cài đặt (B26, B29, B33) ----------
INSERT INTO app_settings (key, value) VALUES
  ('ticket_require_phone', 'true'),
  ('ticket_require_name', 'false'),
  ('ticket_permission_enforced', 'false'),   -- HR cấp quyền xong mới bật (B16): migration KHÔNG seed quyền
  ('ticket_history_retention_years', '3');   -- tối thiểu 3 (C23)
ALTER TABLE app_settings ADD CONSTRAINT app_settings_retention_chk CHECK (key <> 'ticket_history_retention_years' OR (value ~ '^[0-9]+$' AND value::int >= 3));

-- ---------- agents ----------
ALTER TABLE agents ADD CONSTRAINT agents_rate_chk CHECK (commission_rate >= 0 AND commission_rate <= 100);

-- ---------- tickets: CHECK ----------
ALTER TABLE tickets ADD CONSTRAINT tickets_status_chk CHECK (status IN ('hold', 'sold', 'cancelled', 'transferred'));
ALTER TABLE tickets ADD CONSTRAINT tickets_channel_chk CHECK (channel IN ('counter', 'pickup', 'online'));
ALTER TABLE tickets ADD CONSTRAINT tickets_guest_chk CHECK (guest_type IN ('Khách trạm', 'Trung chuyển', 'Rước đường'));
ALTER TABLE tickets ADD CONSTRAINT tickets_phase_chk CHECK (sold_phase IN ('PRE_DEPART', 'POST_DEPART'));
-- B27: sold_phase = POST_DEPART khi và chỉ khi có reopen_event_id
ALTER TABLE tickets ADD CONSTRAINT tickets_phase_reopen_chk CHECK ((sold_phase = 'POST_DEPART') = (reopen_event_id IS NOT NULL));
ALTER TABLE tickets ADD CONSTRAINT tickets_price_chk CHECK (unit_price >= 0);
ALTER TABLE tickets ADD CONSTRAINT tickets_zero_chk CHECK (unit_price > 0 OR (zero_price_reason IS NOT NULL AND btrim(zero_price_reason) <> ''));
ALTER TABLE tickets ADD CONSTRAINT tickets_sold_chk CHECK (status <> 'sold' OR sold_at IS NOT NULL);
ALTER TABLE tickets ADD CONSTRAINT tickets_settled_chk CHECK (settled_reopen_event_id IS NULL OR sold_at IS NOT NULL);
ALTER TABLE tickets ADD CONSTRAINT tickets_rate_chk CHECK (agent_commission_rate IS NULL OR (agent_commission_rate >= 0 AND agent_commission_rate <= 100));
ALTER TABLE tickets ADD CONSTRAINT tickets_agent_chk CHECK (agent_id IS NOT NULL OR (agent_name IS NULL AND agent_commission_rate IS NULL));
ALTER TABLE tickets ADD CONSTRAINT tickets_last_stop_chk CHECK (btrim(last_stop) <> '');
-- B4: Trung chuyển / Rước đường phải có điểm đón; Rước đường phải có trạm đi. Ngoại lệ DUY NHẤT: vé do Rước liền chỉ định xe (channel = pickup, B28).
ALTER TABLE tickets ADD CONSTRAINT tickets_pickup_chk CHECK (channel = 'pickup' OR guest_type = 'Khách trạm' OR (pickup_address IS NOT NULL AND btrim(pickup_address) <> ''));
ALTER TABLE tickets ADD CONSTRAINT tickets_roadside_chk CHECK (guest_type <> 'Rước đường' OR btrim(first_stop) <> '');
ALTER TABLE tickets ADD CONSTRAINT tickets_stations_chk CHECK (from_station_id IS NULL OR to_station_id IS NULL OR from_station_id <> to_station_id);

-- B3: mã vé duy nhất trong phơi khi còn hiệu lực (KHÔNG duy nhất toàn hệ thống: dữ liệu cũ đã trùng mã giữa các phơi)
CREATE UNIQUE INDEX tickets_no_trip_active_key ON tickets (ticket_no, trip_id) WHERE status IN ('hold', 'sold');

-- B17, B33: index
CREATE INDEX tickets_trip_status_idx ON tickets (trip_id, status);
CREATE INDEX tickets_phone_idx ON tickets (phone);
CREATE INDEX tickets_name_trgm_idx ON tickets USING gin (customer_name gin_trgm_ops);
CREATE INDEX tickets_phone_extra_idx ON tickets USING gin (phone_extra);
CREATE INDEX tickets_customer_idx ON tickets (customer_id);
CREATE INDEX tickets_selling_idx ON tickets (selling_station_id, created_at);
CREATE INDEX tickets_booked_idx ON tickets (booked_station_id, created_at);
CREATE INDEX tickets_sold_by_idx ON tickets (sold_by, created_at);
CREATE INDEX tickets_booked_by_idx ON tickets (booked_by, created_at);
CREATE INDEX tickets_reopen_idx ON tickets (reopen_event_id) WHERE reopen_event_id IS NOT NULL;
CREATE INDEX tickets_settled_idx ON tickets (settled_reopen_event_id) WHERE settled_reopen_event_id IS NOT NULL;
CREATE INDEX tickets_group_idx ON tickets (group_ticket_id) WHERE group_ticket_id IS NOT NULL;
CREATE INDEX tickets_restored_idx ON tickets (restored_from_cancellation_id) WHERE restored_from_cancellation_id IS NOT NULL;
CREATE INDEX trip_seats_ticket_idx ON trip_seats (ticket_id) WHERE ticket_id IS NOT NULL;
CREATE INDEX seat_cancellations_trip_idx ON seat_cancellations (trip_id, cancelled_at);
CREATE INDEX seat_cancellations_ticket_idx ON seat_cancellations (ticket_id);
CREATE INDEX ticket_payments_ticket_idx ON ticket_payments (ticket_id);
CREATE INDEX ticket_payments_by_idx ON ticket_payments (created_by, paid_at);
CREATE INDEX ticket_payments_ref_idx ON ticket_payments (reference) WHERE reference IS NOT NULL;
CREATE INDEX ticket_history_ver_idx ON ticket_history (ticket_id, version_no DESC);
CREATE INDEX ticket_history_cust_idx ON ticket_history (customer_id, acted_at DESC) WHERE customer_id IS NOT NULL;
CREATE INDEX ticket_history_phone_idx ON ticket_history (phone);
CREATE INDEX ticket_history_name_trgm_idx ON ticket_history USING gin (customer_name gin_trgm_ops);
CREATE INDEX ticket_history_actor_idx ON ticket_history (acted_by, acted_at);
CREATE INDEX ticket_history_payment_idx ON ticket_history (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX ticket_history_depart_idx ON ticket_history (trip_depart_at);

-- ---------- trip_seats ----------
-- B27(b): cờ ghế sub và mã S1, S2.. luôn khớp (B35)
ALTER TABLE trip_seats ADD CONSTRAINT trip_seats_sub_chk CHECK ((floor_type = 'sub') = (seat_code ~ '^S[0-9]+$'));
ALTER TABLE trip_seats ADD CONSTRAINT trip_seats_qr_chk CHECK (qr_text IS NULL OR ticket_id IS NOT NULL);

-- ---------- seat_cancellations ----------
ALTER TABLE seat_cancellations ADD CONSTRAINT seat_cancellations_prev_chk CHECK (prev_status IN ('hold', 'sold'));
ALTER TABLE seat_cancellations ADD CONSTRAINT seat_cancellations_price_chk CHECK (unit_price >= 0);
ALTER TABLE seat_cancellations ADD CONSTRAINT seat_cancellations_reason_chk CHECK (btrim(reason) <> '');

-- ---------- ticket_payments ----------
ALTER TABLE ticket_payments ADD CONSTRAINT ticket_payments_kind_chk CHECK (kind IN ('deposit', 'payment', 'refund', 'transfer_out', 'transfer_in'));
ALTER TABLE ticket_payments ADD CONSTRAINT ticket_payments_amount_chk CHECK (amount > 0);
ALTER TABLE ticket_payments ADD CONSTRAINT ticket_payments_method_chk CHECK (
  (kind IN ('transfer_out', 'transfer_in') AND method IS NULL AND counterpart_payment_id IS NOT NULL)
  OR (kind IN ('deposit', 'payment', 'refund') AND method IN ('Tiền mặt', 'Chuyển khoản') AND counterpart_payment_id IS NULL));
ALTER TABLE ticket_payments ADD CONSTRAINT ticket_payments_refund_chk CHECK (kind <> 'refund' OR (reason IS NOT NULL AND btrim(reason) <> ''));
-- B27(c): ghi cả cặp transfer trong 1 giao dịch
ALTER TABLE ticket_payments ALTER CONSTRAINT ticket_payments_counterpart_payment_id_fkey DEFERRABLE INITIALLY DEFERRED;

-- ---------- ticket_history ----------
ALTER TABLE ticket_history ADD CONSTRAINT ticket_history_event_chk CHECK (event_type IN
  ('migrated', 'book', 'edit', 'add_group', 'sell', 'split_sell', 'cancel_seat', 'transfer', 'restore', 'rebook', 'refund', 'assign_pickup'));
ALTER TABLE ticket_history ADD CONSTRAINT ticket_history_status_chk CHECK (status IN ('hold', 'sold', 'cancelled', 'transferred'));
ALTER TABLE ticket_history ADD CONSTRAINT ticket_history_ver_chk CHECK (version_no >= 1 AND seat_count >= 0 AND sub_seat_count >= 0 AND sub_seat_count <= seat_count);

-- ===================== TRIGGER =====================

-- B12: khóa sau khởi hành. Phơi hủy / phơi mẫu: không ai ghi được (quyết định 23). Phơi đã khởi hành (có manifest) mà không có Re-open đang mở:
-- chỉ người được miễn (app.lock_exempt = on: edit_after_departure hoặc admin gốc) ghi được.
CREATE FUNCTION booking_assert_trip_open(p_trip BIGINT) RETURNS void AS $$
DECLARE tr RECORD;
BEGIN
  SELECT status, is_template INTO tr FROM trips WHERE id = p_trip;
  IF NOT FOUND OR tr.is_template OR tr.status <> 'open' THEN
    RAISE EXCEPTION 'Chỉ đặt / bán được trên phơi thật chưa hủy.' USING ERRCODE = '23514';
  END IF;
  IF COALESCE(current_setting('app.lock_exempt', true), '') = 'on' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM trip_manifests WHERE trip_id = p_trip)
     AND NOT EXISTS (SELECT 1 FROM trip_reopen_events WHERE trip_id = p_trip AND status = 'OPEN') THEN
    RAISE EXCEPTION 'Phơi đã khởi hành, chưa Re-open — không ghi vé được.' USING ERRCODE = '23514';
  END IF;
END $$ LANGUAGE plpgsql;

CREATE FUNCTION tickets_lock_trg() RETURNS trigger AS $$
BEGIN
  PERFORM booking_assert_trip_open(NEW.trip_id);
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER tickets_lock BEFORE INSERT OR UPDATE ON tickets FOR EACH ROW EXECUTE FUNCTION tickets_lock_trg();

CREATE FUNCTION trip_seats_lock_trg() RETURNS trigger AS $$
BEGIN
  PERFORM booking_assert_trip_open(NEW.trip_id);
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trip_seats_lock BEFORE UPDATE OF ticket_id, qr_text ON trip_seats FOR EACH ROW
  WHEN (NEW.ticket_id IS DISTINCT FROM OLD.ticket_id OR NEW.qr_text IS DISTINCT FROM OLD.qr_text) EXECUTE FUNCTION trip_seats_lock_trg();

CREATE FUNCTION seat_cancellations_lock_trg() RETURNS trigger AS $$
BEGIN
  PERFORM booking_assert_trip_open(NEW.trip_id);
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER seat_cancellations_lock BEFORE INSERT ON seat_cancellations FOR EACH ROW EXECUTE FUNCTION seat_cancellations_lock_trg();

-- B2: đường chuyển trạng thái; cancelled / transferred là cuối
CREATE FUNCTION tickets_status_trg() RETURNS trigger AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'hold' AND NEW.status IN ('sold', 'cancelled', 'transferred'))
    OR (OLD.status = 'sold' AND NEW.status IN ('cancelled', 'transferred'))) THEN
    RAISE EXCEPTION 'Không đổi được trạng thái vé từ % sang %.', OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER tickets_status BEFORE UPDATE OF status ON tickets FOR EACH ROW EXECUTE FUNCTION tickets_status_trg();

-- B27(a): group_ticket_id chỉ trỏ vào vé có group_ticket_id = chính nó; vé đặt lại chỉ từ dòng hủy prev_status = hold
CREATE FUNCTION tickets_refs_trg() RETURNS trigger AS $$
BEGIN
  IF NEW.group_ticket_id IS NOT NULL AND NEW.group_ticket_id <> NEW.id
     AND NOT EXISTS (SELECT 1 FROM tickets g WHERE g.id = NEW.group_ticket_id AND g.group_ticket_id = g.id) THEN
    RAISE EXCEPTION 'Nhóm vé phải trỏ vào vé đầu nhóm.' USING ERRCODE = '23514';
  END IF;
  IF NEW.restored_from_cancellation_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM seat_cancellations c WHERE c.id = NEW.restored_from_cancellation_id AND c.prev_status = 'hold') THEN
    RAISE EXCEPTION 'Chỉ đặt lại được ghế hủy từ vé chưa bán.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER tickets_refs BEFORE INSERT OR UPDATE OF group_ticket_id, restored_from_cancellation_id ON tickets FOR EACH ROW EXECUTE FUNCTION tickets_refs_trg();

-- B4: hạ đơn giá vé hold không được làm tiền vé nhỏ hơn đã thu ròng
CREATE FUNCTION tickets_price_trg() RETURNS trigger AS $$
DECLARE seats INT; paid INT;
BEGIN
  IF NEW.status = 'hold' AND NEW.unit_price < OLD.unit_price THEN
    SELECT count(*) INTO seats FROM trip_seats WHERE ticket_id = NEW.id;
    SELECT COALESCE(sum(CASE WHEN kind IN ('deposit', 'payment', 'transfer_in') THEN amount ELSE -amount END), 0) INTO paid FROM ticket_payments WHERE ticket_id = NEW.id;
    IF NEW.unit_price * seats < paid THEN
      RAISE EXCEPTION 'Tiền vé mới nhỏ hơn số đã thu — giảm cọc trước.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER tickets_price BEFORE UPDATE OF unit_price ON tickets FOR EACH ROW EXECUTE FUNCTION tickets_price_trg();

-- B2: vé hold / sold phải còn >= 1 ghế (kiểm cuối giao dịch)
CREATE FUNCTION ticket_has_seat_chk(p_ticket BIGINT) RETURNS void AS $$
BEGIN
  IF p_ticket IS NOT NULL
     AND EXISTS (SELECT 1 FROM tickets WHERE id = p_ticket AND status IN ('hold', 'sold'))
     AND NOT EXISTS (SELECT 1 FROM trip_seats WHERE ticket_id = p_ticket) THEN
    RAISE EXCEPTION 'Vé còn hiệu lực phải giữ ít nhất 1 ghế.' USING ERRCODE = '23514';
  END IF;
END $$ LANGUAGE plpgsql;
CREATE FUNCTION tickets_seat_trg() RETURNS trigger AS $$
BEGIN
  PERFORM ticket_has_seat_chk(NEW.id);
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER tickets_seat AFTER INSERT OR UPDATE OF status ON tickets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION tickets_seat_trg();
CREATE FUNCTION trip_seats_seat_trg() RETURNS trigger AS $$
BEGIN
  PERFORM ticket_has_seat_chk(OLD.ticket_id);
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER trip_seats_seat AFTER UPDATE OF ticket_id ON trip_seats DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.ticket_id IS NOT NULL AND NEW.ticket_id IS DISTINCT FROM OLD.ticket_id) EXECUTE FUNCTION trip_seats_seat_trg();

-- B23: sổ tiền chỉ thêm. Khóa dòng vé (B19), khóa sau khởi hành (B12, trừ người được miễn), đã thu ròng không âm, thu không vượt tiền vé.
CREATE FUNCTION ticket_payments_insert_trg() RETURNS trigger AS $$
DECLARE tk RECORD; net INT; seats INT;
BEGIN
  SELECT id, trip_id, unit_price INTO tk FROM tickets WHERE id = NEW.ticket_id FOR UPDATE;
  PERFORM booking_assert_trip_open(tk.trip_id);
  SELECT COALESCE(sum(CASE WHEN kind IN ('deposit', 'payment', 'transfer_in') THEN amount ELSE -amount END), 0) INTO net FROM ticket_payments WHERE ticket_id = NEW.ticket_id;
  net := net + CASE WHEN NEW.kind IN ('deposit', 'payment', 'transfer_in') THEN NEW.amount ELSE -NEW.amount END;
  IF net < 0 THEN
    RAISE EXCEPTION 'Số hoàn / chuyển vượt số đã thu của vé.' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind IN ('deposit', 'payment') THEN
    SELECT count(*) INTO seats FROM trip_seats WHERE ticket_id = NEW.ticket_id;
    IF net > tk.unit_price * seats THEN
      RAISE EXCEPTION 'Số đã thu vượt tiền vé.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER ticket_payments_insert BEFORE INSERT ON ticket_payments FOR EACH ROW EXECUTE FUNCTION ticket_payments_insert_trg();

-- B27(c): cặp transfer_out / transfer_in cùng số tiền, hai vé khác nhau, trỏ nhau (kiểm cuối giao dịch vì ghi cả cặp)
CREATE FUNCTION ticket_payments_pair_trg() RETURNS trigger AS $$
DECLARE o RECORD;
BEGIN
  SELECT * INTO o FROM ticket_payments WHERE id = NEW.counterpart_payment_id;
  IF NOT FOUND OR o.counterpart_payment_id IS DISTINCT FROM NEW.id OR o.amount <> NEW.amount OR o.ticket_id = NEW.ticket_id
     OR o.kind = NEW.kind THEN
    RAISE EXCEPTION 'Cặp chuyển tiền không hợp lệ.' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER ticket_payments_pair AFTER INSERT ON ticket_payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.kind IN ('transfer_out', 'transfer_in')) EXECUTE FUNCTION ticket_payments_pair_trg();

CREATE FUNCTION ticket_payments_readonly_trg() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Sổ tiền của vé chỉ thêm dòng, không sửa hoặc xóa — ghi sai thì thêm dòng đính chính.' USING ERRCODE = '23514';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER ticket_payments_readonly BEFORE UPDATE OR DELETE ON ticket_payments FOR EACH ROW EXECUTE FUNCTION ticket_payments_readonly_trg();

-- B33: lịch sử chỉ thêm; ngoại lệ duy nhất là hàm dọn quá hạn (app.purge_history = on)
CREATE FUNCTION ticket_history_readonly_trg() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND COALESCE(current_setting('app.purge_history', true), '') = 'on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Lịch sử vé chỉ thêm dòng, không sửa hoặc xóa.' USING ERRCODE = '23514';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER ticket_history_readonly BEFORE UPDATE OR DELETE ON ticket_history FOR EACH ROW EXECUTE FUNCTION ticket_history_readonly_trg();

-- B33: dọn lịch sử quá hạn giữ (chạy theo lịch bằng tài khoản hệ thống; chưa có bộ lập lịch trong app nên chưa ai gọi). Trả số dòng đã xóa.
CREATE FUNCTION fn_purge_ticket_history() RETURNS INT AS $$
DECLARE years INT; n INT;
BEGIN
  SELECT GREATEST(3, COALESCE((SELECT value::int FROM app_settings WHERE key = 'ticket_history_retention_years'), 3)) INTO years;
  PERFORM set_config('app.purge_history', 'on', true);
  DELETE FROM ticket_history WHERE trip_depart_at < now() - make_interval(years => years);
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.purge_history', 'off', true);
  INSERT INTO activity_logs (category, event_type, entity, summary, detail)
    VALUES ('admin', 'purge', 'ticket_history', 'Dọn lịch sử vé quá hạn: ' || n || ' dòng', jsonb_build_object('rows', n, 'years', years));
  RETURN n;
END $$ LANGUAGE plpgsql;

-- ===================== VIEW =====================

-- B1: một công thức tiền cho mọi báo cáo
CREATE VIEW v_ticket AS
SELECT t.id AS ticket_id, t.trip_id, t.status,
       COALESCE(s.seat_count, 0) AS seat_count,
       COALESCE(s.sub_seat_count, 0) AS sub_seat_count,
       COALESCE(s.sub_seat_count, 0) > 0 AS has_sub_seat,
       t.unit_price * COALESCE(s.seat_count, 0) AS total_amount,
       COALESCE(p.deposit, 0) AS deposit_amount,
       COALESCE(p.paid, 0) AS paid_amount,
       GREATEST(0, t.unit_price * COALESCE(s.seat_count, 0) - COALESCE(p.paid, 0)) AS remaining_amount,
       GREATEST(0, COALESCE(p.paid, 0) - t.unit_price * COALESCE(s.seat_count, 0)) AS retained_amount
FROM tickets t
LEFT JOIN LATERAL (SELECT count(*)::int AS seat_count, (count(*) FILTER (WHERE floor_type = 'sub'))::int AS sub_seat_count FROM trip_seats WHERE ticket_id = t.id) s ON true
LEFT JOIN LATERAL (SELECT sum(amount) FILTER (WHERE kind = 'deposit')::int AS deposit,
                          sum(CASE WHEN kind IN ('deposit', 'payment', 'transfer_in') THEN amount ELSE -amount END)::int AS paid
                   FROM ticket_payments WHERE ticket_id = t.id) p ON true;

-- B33/B34: bản chụp CUỐI của mỗi vé còn hiệu lực (hold, sold), 1 dòng / vé
CREATE VIEW v_customer_history AS
SELECT * FROM (SELECT DISTINCT ON (ticket_id) * FROM ticket_history ORDER BY ticket_id, version_no DESC) h WHERE h.status IN ('hold', 'sold');

-- B33: mọi bản chụp của một vé theo version_no
CREATE VIEW v_ticket_timeline AS SELECT * FROM ticket_history;

-- Quyết định 19: hoa hồng = round(đơn giá x số ghế x tỷ lệ chụp / 100) của vé còn hiệu lực, cộng theo đại lý (tỷ lệ NULL coi như 0)
CREATE VIEW v_agent_commission AS
SELECT t.agent_id, count(*)::int AS ticket_count, sum(v.total_amount)::int AS total_amount,
       sum(round(v.total_amount * COALESCE(t.agent_commission_rate, 0) / 100))::int AS commission_amount
FROM tickets t JOIN v_ticket v ON v.ticket_id = t.id
WHERE t.agent_id IS NOT NULL AND t.status IN ('hold', 'sold')
GROUP BY t.agent_id;
