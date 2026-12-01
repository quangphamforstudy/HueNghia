-- Kết phơi (= Đóng băng) + Kết ca — bám Plan/ERD_KetPhoi và Plan/ERD_KetCa (giai đoạn 3).
-- Nối vào booking: ticket thêm booked_at / booked_origin_id / sold_origin_id (đếm vé một lần), ticket_payment thêm after_sale và cho transfer_* mang method
-- (tiền đi theo vé), trip_manifest thêm tiền ứng, trigger khóa ghi vé / tiền khi phơi đã đóng băng và bỏ ngoại lệ edit_after_departure ngoài Re-open.

-- ===================== CỘT MỚI TRÊN BẢNG CŨ =====================

ALTER TABLE trip_manifests ADD COLUMN advance_amount INT NOT NULL DEFAULT 0;
ALTER TABLE trip_manifests ADD COLUMN advance_revision INT NOT NULL DEFAULT 1;
ALTER TABLE trip_manifests ADD CONSTRAINT trip_manifests_advance_chk CHECK (advance_amount >= 0 AND advance_revision >= 1);

ALTER TABLE tickets ADD COLUMN booked_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN booked_origin_id BIGINT;
ALTER TABLE tickets ADD COLUMN sold_origin_id BIGINT;
-- Điền cho vé có sẵn (bản ghi cũ): tắt trigger khóa phơi trong lúc điền.
ALTER TABLE tickets DISABLE TRIGGER tickets_lock;
UPDATE tickets SET booked_at = created_at, booked_origin_id = id, sold_origin_id = CASE WHEN sold_at IS NOT NULL THEN id END;
ALTER TABLE tickets ENABLE TRIGGER tickets_lock;
ALTER TABLE tickets ALTER COLUMN booked_at SET NOT NULL;
ALTER TABLE tickets ALTER COLUMN booked_at SET DEFAULT clock_timestamp();
ALTER TABLE tickets ALTER COLUMN booked_origin_id SET NOT NULL;
CREATE INDEX tickets_sold_by_at_idx ON tickets (sold_by, sold_at);
CREATE INDEX tickets_booked_by_at_idx ON tickets (booked_by, booked_at);

-- Vé mới = lượt đặt mới (booked_origin_id = chính nó); vé thành sold = lượt bán mới (sold_origin_id = chính nó). Vé sinh ra do chuyển / tách vé
-- đã mang sẵn giá trị chép từ vé nguồn (ứng dụng chép cả dòng) nên giữ nguyên: một lượt không bị đếm hai lần (ERD_KetCa S5).
CREATE FUNCTION tickets_origin_trg() RETURNS trigger AS $$
BEGIN
  IF NEW.booked_origin_id IS NULL THEN NEW.booked_origin_id := NEW.id; END IF;
  IF NEW.status = 'sold' AND NEW.sold_origin_id IS NULL THEN NEW.sold_origin_id := NEW.id; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER tickets_origin BEFORE INSERT OR UPDATE ON tickets FOR EACH ROW EXECUTE FUNCTION tickets_origin_trg();

ALTER TABLE ticket_payments ADD COLUMN after_sale BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX ticket_payments_station_idx ON ticket_payments (station_id, paid_at);

-- transfer_* mang method của tiền được chuyển (ERD_KetPhoi P3); dòng cũ còn NULL.
ALTER TABLE ticket_payments DROP CONSTRAINT ticket_payments_method_chk;
ALTER TABLE ticket_payments ADD CONSTRAINT ticket_payments_method_chk CHECK (
  (kind IN ('transfer_out', 'transfer_in') AND (method IS NULL OR method IN ('Tiền mặt', 'Chuyển khoản')) AND counterpart_payment_id IS NOT NULL)
  OR (kind IN ('deposit', 'payment', 'refund') AND method IN ('Tiền mặt', 'Chuyển khoản') AND counterpart_payment_id IS NULL));

-- ===================== BẢNG MỚI: KẾT PHƠI =====================

CREATE TABLE trip_parts (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL REFERENCES trip_manifests (trip_id),
  part_type TEXT NOT NULL CHECK (part_type IN ('BASE', 'REOPEN', 'FINAL_ADJ')),
  reopen_event_id BIGINT REFERENCES trip_reopen_events (id),
  captured_by UUID NOT NULL REFERENCES users (user_id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  ticket_count INT NOT NULL,
  passenger_count INT NOT NULL,
  total_amount INT NOT NULL,
  paid_amount INT NOT NULL,
  unpaid_amount INT NOT NULL DEFAULT 0,
  agent_ticket_count INT NOT NULL DEFAULT 0,
  agent_amount INT NOT NULL DEFAULT 0,
  cash_amount INT NOT NULL,
  transfer_amount INT NOT NULL,
  station_ticket_count INT NOT NULL DEFAULT 0,
  roadside_passenger_count INT NOT NULL DEFAULT 0,
  settled_ticket_count INT NOT NULL DEFAULT 0,
  settled_amount INT NOT NULL DEFAULT 0,
  CONSTRAINT trip_parts_reopen_chk CHECK ((part_type = 'REOPEN') = (reopen_event_id IS NOT NULL))
);
CREATE UNIQUE INDEX trip_parts_base_idx ON trip_parts (trip_id) WHERE part_type = 'BASE';
CREATE UNIQUE INDEX trip_parts_adj_idx ON trip_parts (trip_id) WHERE part_type = 'FINAL_ADJ';
CREATE UNIQUE INDEX trip_parts_reopen_idx ON trip_parts (reopen_event_id) WHERE reopen_event_id IS NOT NULL;
CREATE INDEX trip_parts_trip_idx ON trip_parts (trip_id);

CREATE TABLE trip_part_stations (
  id BIGSERIAL PRIMARY KEY,
  trip_part_id BIGINT NOT NULL REFERENCES trip_parts (id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  ticket_count INT NOT NULL,
  passenger_count INT NOT NULL,
  amount INT NOT NULL,
  UNIQUE (trip_part_id, station_id)
);

CREATE TABLE trip_closings (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL UNIQUE REFERENCES trip_manifests (trip_id),
  closed_by UUID NOT NULL REFERENCES users (user_id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  closed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  ticket_count INT NOT NULL,
  passenger_count INT NOT NULL,
  total_amount INT NOT NULL,
  paid_amount INT NOT NULL,
  unpaid_amount INT NOT NULL DEFAULT 0,
  agent_ticket_count INT NOT NULL DEFAULT 0,
  agent_amount INT NOT NULL DEFAULT 0,
  cash_amount INT NOT NULL,
  transfer_amount INT NOT NULL,
  station_ticket_count INT NOT NULL DEFAULT 0,
  roadside_passenger_count INT NOT NULL DEFAULT 0,
  note TEXT
);
CREATE INDEX trip_closings_by_idx ON trip_closings (closed_by, closed_at);

CREATE TABLE trip_closing_stations (
  id BIGSERIAL PRIMARY KEY,
  trip_closing_id BIGINT NOT NULL REFERENCES trip_closings (id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  ticket_count INT NOT NULL,
  passenger_count INT NOT NULL,
  amount INT NOT NULL,
  UNIQUE (trip_closing_id, station_id)
);

CREATE TABLE trip_closing_denominations (
  id BIGSERIAL PRIMARY KEY,
  trip_closing_id BIGINT NOT NULL REFERENCES trip_closings (id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  category TEXT NOT NULL CHECK (category IN ('FARE', 'ROADSIDE', 'FREE', 'AGENT')),
  unit_price INT,
  seat_count INT NOT NULL,
  amount INT NOT NULL,
  CONSTRAINT trip_closing_denominations_price_chk CHECK ((category = 'FARE') = (unit_price IS NOT NULL))
);
CREATE UNIQUE INDEX trip_closing_denominations_key ON trip_closing_denominations (trip_closing_id, station_id, category, COALESCE(unit_price, -1));

CREATE TABLE trip_closing_roadside_guests (
  id BIGSERIAL PRIMARY KEY,
  trip_closing_id BIGINT NOT NULL REFERENCES trip_closings (id),
  customer_name TEXT,
  phone TEXT,
  first_stop TEXT,
  last_stop TEXT,
  pickup_location TEXT,
  seat_count INT NOT NULL,
  seat_codes TEXT,
  amount INT NOT NULL,
  is_agent_ticket BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE trip_advance_given_logs (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL REFERENCES trip_manifests (trip_id),
  revision INT NOT NULL CHECK (revision >= 1),
  advance_amount INT NOT NULL CHECK (advance_amount >= 0),
  changed_by UUID NOT NULL REFERENCES users (user_id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (trip_id, revision)
);

CREATE TABLE trip_advance_returns (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL UNIQUE REFERENCES trip_manifests (trip_id),
  received_by UUID NOT NULL REFERENCES users (user_id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  received_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  advance_amount INT NOT NULL CHECK (advance_amount > 0),
  returned_amount INT NOT NULL,
  shortfall_reason TEXT,
  note TEXT,
  revision INT NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at TIMESTAMPTZ,
  updated_by UUID REFERENCES users (user_id),
  CONSTRAINT trip_advance_returns_amount_chk CHECK (returned_amount >= 0 AND returned_amount <= advance_amount),
  CONSTRAINT trip_advance_returns_reason_chk CHECK (returned_amount = advance_amount OR (shortfall_reason IS NOT NULL AND btrim(shortfall_reason) <> ''))
);
CREATE INDEX trip_advance_returns_by_idx ON trip_advance_returns (received_by);

CREATE TABLE trip_advance_return_logs (
  id BIGSERIAL PRIMARY KEY,
  trip_advance_return_id BIGINT NOT NULL REFERENCES trip_advance_returns (id),
  revision INT NOT NULL CHECK (revision >= 1),
  returned_amount INT NOT NULL,
  shortfall_reason TEXT,
  note TEXT,
  changed_by UUID NOT NULL REFERENCES users (user_id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (trip_advance_return_id, revision)
);

-- Tiền ứng đã đưa: sửa được khi chưa đóng băng và CHƯA có dòng nhận lại (khóa vĩnh viễn từ khi có dòng nhận lại, kể cả admin gốc — ERD_KetPhoi O3).
CREATE FUNCTION trip_manifests_advance_trg() RETURNS trigger AS $$
BEGIN
  IF NEW.advance_amount IS DISTINCT FROM OLD.advance_amount THEN
    IF OLD.frozen_at IS NOT NULL THEN
      RAISE EXCEPTION 'Phơi đã kết phơi — không sửa tiền ứng đã đưa.' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM trip_advance_returns WHERE trip_id = OLD.trip_id) THEN
      RAISE EXCEPTION 'Đã nhận lại tiền ứng — tiền ứng đã đưa bị khóa, không sửa được.' USING ERRCODE = '23514';
    END IF;
    IF NEW.advance_revision <= OLD.advance_revision THEN
      RAISE EXCEPTION 'Sửa tiền ứng đã đưa phải tăng advance_revision.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trip_manifests_advance BEFORE UPDATE ON trip_manifests FOR EACH ROW EXECUTE FUNCTION trip_manifests_advance_trg();

-- Bất biến (ERD_KetPhoi P5): trip_part / trip_closing và bảng con, hai bảng log tiền ứng không UPDATE, không DELETE; trip_advance_returns không DELETE.
CREATE FUNCTION closing_readonly_trg() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bảng % là sổ chỉ thêm dòng, không sửa hoặc xóa.', TG_TABLE_NAME USING ERRCODE = '23514';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trip_parts_readonly BEFORE UPDATE OR DELETE ON trip_parts FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER trip_part_stations_readonly BEFORE UPDATE OR DELETE ON trip_part_stations FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER trip_closings_readonly BEFORE UPDATE OR DELETE ON trip_closings FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER trip_closing_stations_readonly BEFORE UPDATE OR DELETE ON trip_closing_stations FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER trip_closing_denominations_readonly BEFORE UPDATE OR DELETE ON trip_closing_denominations FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER trip_closing_roadside_guests_readonly BEFORE UPDATE OR DELETE ON trip_closing_roadside_guests FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER trip_advance_given_logs_readonly BEFORE UPDATE OR DELETE ON trip_advance_given_logs FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER trip_advance_return_logs_readonly BEFORE UPDATE OR DELETE ON trip_advance_return_logs FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE FUNCTION trip_advance_returns_nodelete_trg() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Dòng nhận lại tiền ứng không xóa được.' USING ERRCODE = '23514';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trip_advance_returns_nodelete BEFORE DELETE ON trip_advance_returns FOR EACH ROW EXECUTE FUNCTION trip_advance_returns_nodelete_trg();

-- Đóng băng (ERD_KetPhoi P2, P6): cuối giao dịch, mỗi cột số của trip_closing = tổng cùng cột của các trip_part của phơi.
CREATE FUNCTION trip_closings_sum_trg() RETURNS trigger AS $$
DECLARE s RECORD;
BEGIN
  SELECT COALESCE(sum(ticket_count), 0) AS ticket_count, COALESCE(sum(passenger_count), 0) AS passenger_count, COALESCE(sum(total_amount), 0) AS total_amount,
         COALESCE(sum(paid_amount), 0) AS paid_amount, COALESCE(sum(unpaid_amount), 0) AS unpaid_amount, COALESCE(sum(agent_ticket_count), 0) AS agent_ticket_count,
         COALESCE(sum(agent_amount), 0) AS agent_amount, COALESCE(sum(cash_amount), 0) AS cash_amount, COALESCE(sum(transfer_amount), 0) AS transfer_amount,
         COALESCE(sum(station_ticket_count), 0) AS station_ticket_count, COALESCE(sum(roadside_passenger_count), 0) AS roadside_passenger_count
    INTO s FROM trip_parts WHERE trip_id = NEW.trip_id;
  IF s.ticket_count <> NEW.ticket_count OR s.passenger_count <> NEW.passenger_count OR s.total_amount <> NEW.total_amount OR s.paid_amount <> NEW.paid_amount
     OR s.unpaid_amount <> NEW.unpaid_amount OR s.agent_ticket_count <> NEW.agent_ticket_count OR s.agent_amount <> NEW.agent_amount OR s.cash_amount <> NEW.cash_amount
     OR s.transfer_amount <> NEW.transfer_amount OR s.station_ticket_count <> NEW.station_ticket_count OR s.roadside_passenger_count <> NEW.roadside_passenger_count THEN
    RAISE EXCEPTION 'Tổng thực tế của phơi phải bằng tổng các phần đã chụp.' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER trip_closings_sum AFTER INSERT ON trip_closings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trip_closings_sum_trg();

-- Phơi có sẵn (đã khởi hành trước migration này): bản ghi tiền ứng đã đưa số 1 (advance_amount = 0), người = người khởi hành, trạm = trạm hệ thống Admin.
INSERT INTO trip_advance_given_logs (trip_id, revision, advance_amount, changed_by, station_id, changed_at)
SELECT m.trip_id, 1, 0, COALESCE(m.created_by, (SELECT user_id FROM users WHERE is_root LIMIT 1)), (SELECT id FROM stations WHERE is_system LIMIT 1), m.created_at
FROM trip_manifests m WHERE COALESCE(m.created_by, (SELECT user_id FROM users WHERE is_root LIMIT 1)) IS NOT NULL AND EXISTS (SELECT 1 FROM stations WHERE is_system);

-- ===================== BẢNG MỚI: KẾT CA =====================

CREATE TABLE shift_closings (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users (user_id),
  closed_on_behalf_by UUID REFERENCES users (user_id),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  period_from TIMESTAMPTZ,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  is_legacy BOOLEAN NOT NULL DEFAULT FALSE,
  sold_ticket_count INT NOT NULL DEFAULT 0,
  booked_ticket_count INT NOT NULL DEFAULT 0,
  deposit_prepaid_amount BIGINT NOT NULL DEFAULT 0,
  cash_amount BIGINT NOT NULL DEFAULT 0,
  transfer_amount BIGINT NOT NULL DEFAULT 0,
  expense_amount BIGINT NOT NULL DEFAULT 0,
  advance_given_amount BIGINT NOT NULL DEFAULT 0,
  advance_returned_amount BIGINT NOT NULL DEFAULT 0,
  payable_amount BIGINT NOT NULL,
  actual_cash BIGINT NOT NULL,
  actual_transfer BIGINT NOT NULL,
  diff_amount BIGINT NOT NULL,
  note TEXT,
  CONSTRAINT shift_closings_payable_chk CHECK (is_legacy OR payable_amount = cash_amount + transfer_amount - expense_amount - advance_given_amount + advance_returned_amount),
  CONSTRAINT shift_closings_diff_chk CHECK (is_legacy OR diff_amount = actual_cash + actual_transfer - payable_amount),
  CONSTRAINT shift_closings_behalf_chk CHECK (closed_on_behalf_by IS NULL OR closed_on_behalf_by <> user_id)
);
CREATE INDEX shift_closings_user_idx ON shift_closings (user_id, closed_at);
CREATE INDEX shift_closings_station_idx ON shift_closings (station_id, closed_at);

-- FK con → cha hoãn tới cuối giao dịch: ghi dòng con (RETURNING) rồi mới tính header từ chính các dòng đó (ERD_KetCa S10).
CREATE TABLE shift_closing_stations (
  id BIGSERIAL PRIMARY KEY,
  shift_closing_id BIGINT NOT NULL REFERENCES shift_closings (id) DEFERRABLE INITIALLY DEFERRED,
  station_id BIGINT NOT NULL REFERENCES stations (id),
  sold_ticket_count INT NOT NULL DEFAULT 0,
  cash_amount BIGINT NOT NULL DEFAULT 0,
  transfer_amount BIGINT NOT NULL DEFAULT 0,
  UNIQUE (shift_closing_id, station_id)
);

CREATE TABLE shift_closing_payments (
  id BIGSERIAL PRIMARY KEY,
  shift_closing_id BIGINT NOT NULL REFERENCES shift_closings (id) DEFERRABLE INITIALLY DEFERRED,
  payment_id BIGINT NOT NULL UNIQUE REFERENCES ticket_payments (id),
  station_id BIGINT NOT NULL REFERENCES stations (id)
);
CREATE INDEX shift_closing_payments_closing_idx ON shift_closing_payments (shift_closing_id);

CREATE TABLE shift_closing_tickets (
  id BIGSERIAL PRIMARY KEY,
  shift_closing_id BIGINT NOT NULL REFERENCES shift_closings (id) DEFERRABLE INITIALLY DEFERRED,
  ticket_id BIGINT NOT NULL REFERENCES tickets (id),
  origin_ticket_id BIGINT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sold', 'booked')),
  station_id BIGINT NOT NULL REFERENCES stations (id),
  UNIQUE (origin_ticket_id, kind)
);
CREATE INDEX shift_closing_tickets_closing_idx ON shift_closing_tickets (shift_closing_id);

CREATE TABLE shift_closing_expenses (
  id BIGSERIAL PRIMARY KEY,
  shift_closing_id BIGINT NOT NULL REFERENCES shift_closings (id) DEFERRABLE INITIALLY DEFERRED,
  reason TEXT NOT NULL CHECK (btrim(reason) <> ''),
  amount INT NOT NULL CHECK (amount > 0),
  approver TEXT
);

CREATE TABLE shift_closing_advances (
  id BIGSERIAL PRIMARY KEY,
  shift_closing_id BIGINT NOT NULL REFERENCES shift_closings (id) DEFERRABLE INITIALLY DEFERRED,
  trip_id BIGINT NOT NULL REFERENCES trip_manifests (trip_id),
  kind TEXT NOT NULL CHECK (kind IN ('given', 'returned')),
  amount INT NOT NULL CHECK (amount <> 0),
  revision INT NOT NULL DEFAULT 1 CHECK (revision >= 1),
  UNIQUE (trip_id, kind, revision)
);
CREATE INDEX shift_closing_advances_closing_idx ON shift_closing_advances (shift_closing_id);

CREATE TRIGGER shift_closings_readonly BEFORE UPDATE OR DELETE ON shift_closings FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER shift_closing_stations_readonly BEFORE UPDATE OR DELETE ON shift_closing_stations FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER shift_closing_payments_readonly BEFORE UPDATE OR DELETE ON shift_closing_payments FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER shift_closing_tickets_readonly BEFORE UPDATE OR DELETE ON shift_closing_tickets FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER shift_closing_expenses_readonly BEFORE UPDATE OR DELETE ON shift_closing_expenses FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();
CREATE TRIGGER shift_closing_advances_readonly BEFORE UPDATE OR DELETE ON shift_closing_advances FOR EACH ROW EXECUTE FUNCTION closing_readonly_trg();

-- ERD_KetCa S9: cuối giao dịch, header khớp các bảng con (bản ghi legacy không có dòng con nên miễn).
CREATE FUNCTION shift_closings_sum_trg() RETURNS trigger AS $$
DECLARE st RECORD; pay RECORD; tk RECORD; ex BIGINT; ad RECORD;
BEGIN
  IF NEW.is_legacy THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(sold_ticket_count), 0) AS sold, COALESCE(sum(cash_amount), 0) AS cash, COALESCE(sum(transfer_amount), 0) AS transfer INTO st FROM shift_closing_stations WHERE shift_closing_id = NEW.id;
  IF st.cash <> NEW.cash_amount OR st.transfer <> NEW.transfer_amount OR st.sold <> NEW.sold_ticket_count THEN
    RAISE EXCEPTION 'Kết ca: tổng theo trạm phải khớp tiền và số vé bán ở header.' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) FILTER (WHERE kind = 'sold') AS sold, count(*) FILTER (WHERE kind = 'booked') AS booked INTO tk FROM shift_closing_tickets WHERE shift_closing_id = NEW.id;
  IF tk.sold <> NEW.sold_ticket_count OR tk.booked <> NEW.booked_ticket_count THEN
    RAISE EXCEPTION 'Kết ca: số vé bán / đặt phải khớp các dòng vé đã đếm.' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum(CASE WHEN p.method = 'Tiền mặt' THEN CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END END), 0) AS cash,
         COALESCE(sum(CASE WHEN p.method = 'Chuyển khoản' THEN CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END END), 0) AS transfer
    INTO pay FROM shift_closing_payments c JOIN ticket_payments p ON p.id = c.payment_id WHERE c.shift_closing_id = NEW.id;
  IF pay.cash <> NEW.cash_amount OR pay.transfer <> NEW.transfer_amount THEN
    RAISE EXCEPTION 'Kết ca: tiền mặt / chuyển khoản phải khớp các dòng tiền đã đếm.' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum(amount), 0) INTO ex FROM shift_closing_expenses WHERE shift_closing_id = NEW.id;
  IF ex <> NEW.expense_amount THEN RAISE EXCEPTION 'Kết ca: tổng chi phải khớp các dòng chi.' USING ERRCODE = '23514'; END IF;
  SELECT COALESCE(sum(amount) FILTER (WHERE kind = 'given'), 0) AS given, COALESCE(sum(amount) FILTER (WHERE kind = 'returned'), 0) AS returned INTO ad FROM shift_closing_advances WHERE shift_closing_id = NEW.id;
  IF ad.given <> NEW.advance_given_amount OR ad.returned <> NEW.advance_returned_amount THEN
    RAISE EXCEPTION 'Kết ca: tiền ứng phải khớp các dòng tiền ứng.' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER shift_closings_sum AFTER INSERT ON shift_closings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shift_closings_sum_trg();

-- ===================== KHÓA GHI KHI ĐÓNG BĂNG + BỎ NGOẠI LỆ edit_after_departure =====================

-- Phơi mẫu / hủy: không ai ghi. Phơi ĐÃ ĐÓNG BĂNG: khóa hẳn cho mọi tài khoản (ERD_KetPhoi P1). Phơi đã khởi hành: chỉ ghi được TRONG một lần Re-open đang OPEN,
-- kể cả admin gốc và người có edit_after_departure (ERD_KetPhoi, dat-ve-erd C13). Lấy khóa FOR SHARE dòng phơi để không chen giữa lúc Đóng Re-open / Đóng băng chụp số.
CREATE OR REPLACE FUNCTION booking_assert_trip_open(p_trip BIGINT) RETURNS void AS $$
DECLARE tr RECORD;
BEGIN
  SELECT status, is_template INTO tr FROM trips WHERE id = p_trip FOR SHARE;
  IF NOT FOUND OR tr.is_template OR tr.status <> 'open' THEN
    RAISE EXCEPTION 'Chỉ đặt / bán được trên phơi thật chưa hủy.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM trip_manifests WHERE trip_id = p_trip AND frozen_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Phơi đã kết phơi (đóng băng) — khóa hẳn, không ghi vé hoặc tiền được.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM trip_manifests WHERE trip_id = p_trip)
     AND NOT EXISTS (SELECT 1 FROM trip_reopen_events WHERE trip_id = p_trip AND status = 'OPEN') THEN
    RAISE EXCEPTION 'Phơi đã khởi hành, chưa Re-open — không ghi vé được.' USING ERRCODE = '23514';
  END IF;
END $$ LANGUAGE plpgsql;

-- ===================== CÀI ĐẶT =====================

-- shift_closing_start_at: mọi dòng tiền / vé trước mốc coi như đã đếm (ERD_KetCa S12). Đặt về ngày go-live khi chuyển dữ liệu thật; mặc định 2000-01-01 = đếm hết.
INSERT INTO app_settings (key, value) VALUES
  ('shift_closing_start_at', '2000-01-01T00:00:00Z'),
  ('trip_freeze_remind_hours', '72'),
  ('shift_remind_hours', '72')
ON CONFLICT (key) DO NOTHING;
