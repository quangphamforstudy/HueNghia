-- Hàng hóa (Plan/ERD_HangHoa.mmd): phơi hàng (cargo_manifests, nhiều trạm đi - một trạm đến) + đơn hàng + tiền + sổ cấn trừ giữa trạm.
-- Phơi hàng LIÊN KẾT phơi vé qua cargo_manifests.trip_id (NULL = phơi hàng tự tạo, không gắn phơi vé).
-- Tiền lưu bằng ĐỒNG (bigint), luôn tròn NGHÌN (CHECK % 1000 = 0; giao diện nhập theo nghìn, ví dụ 150 -> 150000). Biển số / tài xế của phơi hàng là bản CHỤP lúc tạo (như trip_manifests), sửa phơi vé không đổi phơi hàng.

INSERT INTO permission_groups (key, label, sort_order) VALUES ('cargo', 'Hàng hóa', 8) ON CONFLICT (key) DO NOTHING;
INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('access_cargo', 'cargo', 'Vào trang Hàng hóa', 'Vào module Hàng hóa; thao tác (nhận, giao, chuyển lên phơi, gỡ / xóa đơn, COD) chỉ trên hàng và phơi của TRẠM mình; admin gốc luôn có', false, 10),
  ('create_cargo_manifest', 'cargo', 'Tạo phơi hàng', 'Tạo / sửa phơi hàng (gắn phơi vé hoặc tự tạo từ xe) cho trạm mình; admin gốc luôn có', false, 20),
  ('cancel_cargo_manifest', 'cargo', 'Hủy phơi hàng', 'Hủy phơi hàng của trạm mình (nhập lý do); admin gốc luôn có', false, 30),
  ('view_cargo_other_stations', 'cargo', 'Xem hàng hóa trạm khác', 'CHỈ XEM hàng và phơi của trạm khác, không thao tác; admin gốc luôn có', false, 40),
  ('manage_cargo_netting', 'cargo', 'Cấn trừ công nợ giữa trạm', 'Ghi trả nợ / chuyển nợ giữa các trạm; admin gốc luôn có', false, 50)
ON CONFLICT (key) DO NOTHING;

CREATE SEQUENCE cargo_code_seq START 1; -- DH000001..

-- ===== Phơi hàng =====
CREATE TABLE cargo_manifests (
  id               BIGSERIAL PRIMARY KEY,
  trip_id          BIGINT REFERENCES trips(id) ON DELETE RESTRICT, -- NULL = phơi hàng độc lập; có giá trị = đi kèm phơi vé (chuyến) đó
  name             TEXT NOT NULL,
  to_station_id    BIGINT NOT NULL REFERENCES stations(id),     -- MỘT trạm đến; nhiều trạm đi nằm ở cargo_manifest_from_stations
  manifest_date    DATE NOT NULL,
  departure_time   TIME(0) NOT NULL,
  vehicle_id       BIGINT REFERENCES vehicles(id),          -- NULL khi xe ngoài danh mục (chỉ có biển số chữ)
  vehicle_type_id  BIGINT REFERENCES vehicle_types(id),
  plate            TEXT NOT NULL CHECK (btrim(plate) <> ''),
  driver_id        BIGINT REFERENCES employees(id),
  driver_name      TEXT,
  driver_phone     TEXT,
  helper_id        BIGINT REFERENCES employees(id),
  helper_name      TEXT,
  status           TEXT NOT NULL DEFAULT 'open',            -- open | received (xe đã đến, nhận xe) | cancelled
  arrived_at       TIMESTAMPTZ,
  received_by      UUID REFERENCES users(user_id),
  cancel_reason    TEXT,
  cancelled_at     TIMESTAMPTZ,
  cancelled_by     UUID REFERENCES users(user_id),
  created_by       UUID NOT NULL REFERENCES users(user_id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID REFERENCES users(user_id),
  updated_at       TIMESTAMPTZ,
  CONSTRAINT cargo_manifests_status_chk CHECK (status IN ('open', 'received', 'cancelled')),
  CONSTRAINT cargo_manifests_received_chk CHECK ((status = 'received') = (arrived_at IS NOT NULL AND received_by IS NOT NULL)),
  CONSTRAINT cargo_manifests_cancel_chk CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND btrim(coalesce(cancel_reason, '')) <> ''))
);
-- Một phơi vé có tối đa MỘT phơi hàng còn hiệu lực cho mỗi trạm đến (tick nhiều trạm đến khi tạo = sinh nhiều phơi, mỗi phơi một trạm đến).
CREATE UNIQUE INDEX cargo_manifests_trip_to_uq ON cargo_manifests (trip_id, to_station_id)
  WHERE trip_id IS NOT NULL AND status <> 'cancelled';
CREATE INDEX cargo_manifests_trip_idx ON cargo_manifests (trip_id) WHERE trip_id IS NOT NULL;
CREATE INDEX cargo_manifests_date_idx ON cargo_manifests (manifest_date DESC);
CREATE INDEX cargo_manifests_plate_idx ON cargo_manifests (plate);

-- Các trạm đi của phơi hàng (>= 1, ứng dụng kiểm). Khi tạo từ phơi vé, ứng dụng đọc trạm gợi ý từ trips.from_station_id + trip_pickup_stations
-- (trạm đi / đến phơi vé nhận được), người dùng tick thêm / bỏ bớt; kết quả chốt ở đây, đổi phơi vé sau đó không làm đổi phơi hàng.
CREATE TABLE cargo_manifest_from_stations (
  manifest_id BIGINT NOT NULL REFERENCES cargo_manifests(id) ON DELETE CASCADE,
  station_id  BIGINT NOT NULL REFERENCES stations(id),
  seq         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (manifest_id, station_id)
);
CREATE FUNCTION cargo_from_station_check() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM cargo_manifests WHERE id = NEW.manifest_id AND to_station_id = NEW.station_id) THEN
    RAISE EXCEPTION 'Trạm đi không được trùng trạm đến của phơi hàng' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER cargo_manifest_from_stations_chk BEFORE INSERT OR UPDATE ON cargo_manifest_from_stations
  FOR EACH ROW EXECUTE FUNCTION cargo_from_station_check();

-- Xe: có vehicle_id thì plate / vehicle_type_id lấy theo xe đó. Gắn phơi vé: phơi vé phải đang mở (không phải phơi mẫu / đã hủy),
-- đã chỉ định xe, và phơi hàng PHẢI cùng xe với phơi vé. Không gắn phơi vé: xe tự chọn (xe trong danh mục, hoặc chỉ biển số chữ).
CREATE FUNCTION cargo_manifest_check_trip() RETURNS trigger AS $$
DECLARE tv BIGINT; ok BOOLEAN;
BEGIN
  IF NEW.vehicle_id IS NOT NULL THEN
    SELECT plate, vehicle_type_id INTO NEW.plate, NEW.vehicle_type_id FROM vehicles WHERE id = NEW.vehicle_id;
  END IF;
  IF NEW.trip_id IS NOT NULL THEN
    SELECT TRUE, vehicle_id INTO ok, tv FROM trips WHERE id = NEW.trip_id AND NOT is_template AND status = 'open';
    IF ok IS NULL THEN
      RAISE EXCEPTION 'Phơi hàng chỉ gắn được vào phơi vé đang mở (không phải phơi mẫu / đã hủy)' USING ERRCODE = 'check_violation';
    END IF;
    IF tv IS NULL THEN
      RAISE EXCEPTION 'Phơi vé chưa chỉ định xe: chỉ định xe cho phơi vé trước khi gắn phơi hàng' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.vehicle_id IS DISTINCT FROM tv THEN
      RAISE EXCEPTION 'Phơi hàng gắn phơi vé phải cùng xe với phơi vé' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER cargo_manifests_trip_chk BEFORE INSERT OR UPDATE OF trip_id, vehicle_id ON cargo_manifests
  FOR EACH ROW EXECUTE FUNCTION cargo_manifest_check_trip();

-- Đổi xe của phơi vé: phơi hàng đang mở gắn vào đi theo xe mới; không cho bỏ xe, và không cho đổi khi có phơi hàng đã nhận xe.
CREATE FUNCTION trip_vehicle_sync_cargo() RETURNS trigger AS $$
BEGIN
  IF NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id AND EXISTS (SELECT 1 FROM cargo_manifests WHERE trip_id = NEW.id AND status <> 'cancelled') THEN
    IF NEW.vehicle_id IS NULL THEN
      RAISE EXCEPTION 'Phơi vé còn phơi hàng đang gắn: không thể bỏ xe' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM cargo_manifests WHERE trip_id = NEW.id AND status = 'received') THEN
      RAISE EXCEPTION 'Phơi hàng gắn phơi vé đã nhận xe: không thể đổi xe' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE cargo_manifests SET vehicle_id = NEW.vehicle_id WHERE trip_id = NEW.id AND status = 'open'; -- trigger trên cargo_manifests tự cập nhật plate / loại xe
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trips_vehicle_sync_cargo AFTER UPDATE OF vehicle_id ON trips
  FOR EACH ROW EXECUTE FUNCTION trip_vehicle_sync_cargo();

-- Hủy phơi vé khi còn phơi hàng hiệu lực gắn vào: chặn (phải hủy / gỡ phơi hàng trước).
CREATE FUNCTION trip_cancel_check_cargo() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled'
     AND EXISTS (SELECT 1 FROM cargo_manifests WHERE trip_id = NEW.id AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'Phơi vé còn phơi hàng đang gắn: hủy hoặc gỡ phơi hàng trước' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trips_cancel_cargo_chk BEFORE UPDATE OF status ON trips
  FOR EACH ROW EXECUTE FUNCTION trip_cancel_check_cargo();

-- ===== Đơn hàng =====
CREATE TABLE cargo_items (
  id                  BIGSERIAL PRIMARY KEY,
  code                TEXT NOT NULL UNIQUE DEFAULT 'DH' || lpad(nextval('cargo_code_seq')::text, 6, '0'), -- đơn tách ra từ đơn khác: ứng dụng ghi <mã gốc>.<n>
  parent_item_id      BIGINT REFERENCES cargo_items(id),     -- đơn tách một phần số lượng
  category            TEXT NOT NULL DEFAULT 'goods',         -- goods | cash | hot | partner_cash | baga
  name                TEXT NOT NULL,
  quantity            INTEGER NOT NULL CHECK (quantity >= 1),
  original_quantity   INTEGER NOT NULL CHECK (original_quantity >= 1),
  unit                TEXT NOT NULL DEFAULT 'cái',
  money_amount        BIGINT NOT NULL DEFAULT 0 CHECK (money_amount >= 0 AND money_amount % 1000 = 0), -- tiền gửi (chỉ cash / hot / partner_cash)
  length_cm           NUMERIC(8,2) CHECK (length_cm >= 0),
  width_cm            NUMERIC(8,2) CHECK (width_cm >= 0),
  height_cm           NUMERIC(8,2) CHECK (height_cm >= 0),
  weight_kg           NUMERIC(10,2) CHECK (weight_kg >= 0),
  note                TEXT,
  sender_name         TEXT,
  sender_phone        TEXT,
  receiver_name       TEXT,
  receiver_phone      TEXT,
  ticket_id           BIGINT REFERENCES tickets(id),         -- baga của vé nào (tùy chọn)
  direction_id        BIGINT REFERENCES directions(id),
  order_from_station_id BIGINT NOT NULL REFERENCES stations(id), -- trạm gửi / trạm nhận của ĐƠN (không đổi theo phơi)
  order_to_station_id   BIGINT NOT NULL REFERENCES stations(id),
  fee                 BIGINT NOT NULL DEFAULT 0 CHECK (fee >= 0 AND fee % 1000 = 0),          -- cước; 0 = miễn (đơn tách)
  cod_amount          BIGINT NOT NULL DEFAULT 0 CHECK (cod_amount >= 0 AND cod_amount % 1000 = 0),   -- thu hộ người nhận
  pickup_address      TEXT,
  pickup_fee          BIGINT NOT NULL DEFAULT 0 CHECK (pickup_fee >= 0 AND pickup_fee % 1000 = 0),
  delivery_address    TEXT,
  delivery_fee        BIGINT NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0 AND delivery_fee % 1000 = 0),
  status              TEXT NOT NULL DEFAULT 'pending',       -- pending | in_transit | delivered | returned | unreceived
  manifest_id         BIGINT REFERENCES cargo_manifests(id) ON DELETE RESTRICT, -- phơi hàng đang chở (NULL = chưa chuyển); hàng trả về đặt lại phơi khác = đổi manifest_id
  transferred_at      TIMESTAMPTZ,
  transferred_by      UUID REFERENCES users(user_id),
  arrived_at          TIMESTAMPTZ,                           -- quét kiểm tại trạm đến
  arrived_by          UUID REFERENCES users(user_id),
  delivered_at        TIMESTAMPTZ,
  delivered_by        UUID REFERENCES users(user_id),
  cod_collected       BIGINT CHECK (cod_collected >= 0 AND cod_collected % 1000 = 0),     -- số thực thu lúc giao
  returned_at         TIMESTAMPTZ,
  returned_by         UUID REFERENCES users(user_id),
  return_reason       TEXT,
  created_station_id  BIGINT NOT NULL REFERENCES stations(id),
  created_by          UUID NOT NULL REFERENCES users(user_id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by          UUID REFERENCES users(user_id),
  updated_at          TIMESTAMPTZ,
  deleted_at          TIMESTAMPTZ,
  deleted_by          UUID REFERENCES users(user_id),
  delete_reason       TEXT,
  CONSTRAINT cargo_items_category_chk CHECK (category IN ('goods', 'cash', 'hot', 'partner_cash', 'baga')),
  CONSTRAINT cargo_items_status_chk CHECK (status IN ('pending', 'in_transit', 'delivered', 'returned', 'unreceived')),
  CONSTRAINT cargo_items_qty_chk CHECK (original_quantity >= quantity),
  CONSTRAINT cargo_items_stations_chk CHECK (order_from_station_id <> order_to_station_id),
  -- tiền gửi chỉ ở đơn tiền; đơn tiền gốc phải > 0, đơn con tách ra (parent_item_id) được = 0 (tiền chỉ nằm ở đơn gốc, tránh cộng đôi)
  CONSTRAINT cargo_items_money_chk CHECK ((money_amount = 0 OR category IN ('cash', 'hot', 'partner_cash'))
                                      AND (parent_item_id IS NOT NULL OR category NOT IN ('cash', 'hot', 'partner_cash') OR money_amount > 0)),
  CONSTRAINT cargo_items_pending_chk CHECK (status <> 'pending' OR manifest_id IS NULL),
  -- đang chở / đã giao / chưa nhận phải nằm trên một phơi hàng; ngoại lệ: đơn tiền "đã chuyển" không qua phơi
  CONSTRAINT cargo_items_manifest_chk CHECK (manifest_id IS NOT NULL OR status IN ('pending', 'returned')
                                            OR (status = 'in_transit' AND category IN ('cash', 'hot', 'partner_cash'))),
  CONSTRAINT cargo_items_delivered_chk CHECK ((status = 'delivered') = (delivered_at IS NOT NULL AND delivered_by IS NOT NULL)),
  CONSTRAINT cargo_items_returned_chk CHECK (status <> 'returned' OR (returned_at IS NOT NULL AND btrim(coalesce(return_reason, '')) <> '')),
  -- Xóa đơn = gỡ khỏi phơi luôn (manifest_id NULL) và bắt buộc lý do; ghi dòng cargo_events 'deleted' kèm phơi cũ.
  CONSTRAINT cargo_items_deleted_chk CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)
                                        AND (deleted_at IS NULL OR (manifest_id IS NULL AND btrim(coalesce(delete_reason, '')) <> '')))
);
CREATE INDEX cargo_items_manifest_idx ON cargo_items (manifest_id) WHERE manifest_id IS NOT NULL;
CREATE INDEX cargo_items_status_idx ON cargo_items (status) WHERE deleted_at IS NULL;
CREATE INDEX cargo_items_created_idx ON cargo_items (created_at DESC);
CREATE INDEX cargo_items_ticket_idx ON cargo_items (ticket_id) WHERE ticket_id IS NOT NULL;
CREATE INDEX cargo_items_parent_idx ON cargo_items (parent_item_id) WHERE parent_item_id IS NOT NULL;
CREATE INDEX cargo_items_receiver_phone_idx ON cargo_items (receiver_phone);
CREATE INDEX cargo_items_sender_phone_idx ON cargo_items (sender_phone);

-- ===== Tiền của đơn hàng (sổ tiền theo người + trạm thu, nguồn cho kết ca hàng hóa và COD) =====
-- "Đã thu cước" suy từ tổng kind = freight so với cargo_items.fee; KHÔNG lưu cờ paid.
CREATE TABLE cargo_payments (
  id          BIGSERIAL PRIMARY KEY,
  item_id     BIGINT NOT NULL REFERENCES cargo_items(id),
  kind        TEXT NOT NULL,        -- freight | pickup_fee | delivery_fee | cod | refund
  amount      BIGINT NOT NULL CHECK (amount > 0 AND amount % 1000 = 0), -- chiều tiền do kind quyết định (refund = chi ra)
  method      TEXT NOT NULL,        -- Tiền mặt | Chuyển khoản
  reference   TEXT,                 -- mã giao dịch chuyển khoản
  station_id  BIGINT NOT NULL REFERENCES stations(id), -- trạm thu thực tế (cước thu sau / COD: trạm đến)
  created_by  UUID NOT NULL REFERENCES users(user_id),
  paid_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cargo_payments_kind_chk CHECK (kind IN ('freight', 'pickup_fee', 'delivery_fee', 'cod', 'refund')),
  CONSTRAINT cargo_payments_method_chk CHECK (method IN ('Tiền mặt', 'Chuyển khoản')),
  CONSTRAINT cargo_payments_ref_chk CHECK (method = 'Chuyển khoản' OR reference IS NULL)
);
CREATE INDEX cargo_payments_item_idx ON cargo_payments (item_id);
CREATE INDEX cargo_payments_user_paid_idx ON cargo_payments (created_by, paid_at);
CREATE INDEX cargo_payments_station_paid_idx ON cargo_payments (station_id, paid_at);

-- ===== Lịch sử đơn hàng (chỉ thêm) =====
CREATE TABLE cargo_events (
  id           BIGSERIAL PRIMARY KEY,
  item_id      BIGINT NOT NULL REFERENCES cargo_items(id),
  event        TEXT NOT NULL,       -- created | edited | transferred | arrived | delivered | returned | unreceived | split | deleted
  manifest_id  BIGINT REFERENCES cargo_manifests(id) ON DELETE SET NULL,
  quantity     INTEGER,             -- số lượng liên quan (chuyển / tách một phần)
  note         TEXT,
  created_by   UUID NOT NULL REFERENCES users(user_id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cargo_events_event_chk CHECK (event IN ('created', 'edited', 'transferred', 'removed', 'arrived', 'delivered', 'returned', 'unreceived', 'split', 'deleted')),
  -- gỡ khỏi phơi / xóa đơn: bắt buộc lý do
  CONSTRAINT cargo_events_reason_chk CHECK (event NOT IN ('removed', 'deleted') OR btrim(coalesce(note, '')) <> '')
);
CREATE INDEX cargo_events_item_idx ON cargo_events (item_id, created_at);
CREATE INDEX cargo_events_manifest_idx ON cargo_events (manifest_id) WHERE manifest_id IS NOT NULL;

-- Phơi hàng ĐÃ NHẬN XE: không gỡ / xóa đơn khỏi phơi nữa (trừ đơn 'returned': hàng trả về còn được chuyển lại phơi khác).
CREATE FUNCTION cargo_item_received_lock() RETURNS trigger AS $$
BEGIN
  IF OLD.manifest_id IS NOT NULL AND OLD.status <> 'returned'
     AND (NEW.manifest_id IS DISTINCT FROM OLD.manifest_id OR (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL))
     AND EXISTS (SELECT 1 FROM cargo_manifests WHERE id = OLD.manifest_id AND status = 'received') THEN
    RAISE EXCEPTION 'Phơi hàng đã nhận xe: không gỡ hoặc xóa đơn khỏi phơi' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER cargo_items_received_lock BEFORE UPDATE OF manifest_id, deleted_at ON cargo_items
  FOR EACH ROW EXECUTE FUNCTION cargo_item_received_lock();

-- Hủy phơi hàng: chỉ phơi đang mở (lý do đã bắt buộc ở CHECK); mọi đơn đang chở tự về 'pending' (chưa chuyển) và ghi cargo_events 'removed' từng đơn.
CREATE FUNCTION cargo_manifest_cancel_release() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    IF OLD.status <> 'open' THEN
      RAISE EXCEPTION 'Chỉ hủy được phơi hàng đang mở (phơi đã nhận xe không hủy được)' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO cargo_events (item_id, event, manifest_id, quantity, note, created_by)
      SELECT id, 'removed', NEW.id, quantity, 'Hủy phơi: ' || NEW.cancel_reason, NEW.cancelled_by
      FROM cargo_items WHERE manifest_id = NEW.id AND deleted_at IS NULL;
    UPDATE cargo_items SET manifest_id = NULL, status = 'pending', transferred_at = NULL, transferred_by = NULL
      WHERE manifest_id = NEW.id AND deleted_at IS NULL;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER cargo_manifests_cancel_release AFTER UPDATE OF status ON cargo_manifests
  FOR EACH ROW EXECUTE FUNCTION cargo_manifest_cancel_release();

-- ===== Cấn trừ công nợ giữa trạm (cod.html > Cấn trừ) =====
-- Nợ gộp suy ra từ cargo_items / cargo_payments; bảng này chỉ lưu các bút toán điều chỉnh.
CREATE TABLE cargo_station_nettings (
  id               BIGSERIAL PRIMARY KEY,
  kind             TEXT NOT NULL,   -- pay: from_station trả to_station | reroute: nợ from→to chuyển thành from→via, via→to
  from_station_id  BIGINT NOT NULL REFERENCES stations(id),
  to_station_id    BIGINT NOT NULL REFERENCES stations(id),
  via_station_id   BIGINT REFERENCES stations(id),
  amount           BIGINT NOT NULL CHECK (amount > 0 AND amount % 1000 = 0),
  note             TEXT,
  created_by       UUID NOT NULL REFERENCES users(user_id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cargo_nettings_kind_chk CHECK (kind IN ('pay', 'reroute')),
  CONSTRAINT cargo_nettings_via_chk CHECK ((kind = 'reroute') = (via_station_id IS NOT NULL)),
  CONSTRAINT cargo_nettings_stations_chk CHECK (from_station_id <> to_station_id AND via_station_id IS DISTINCT FROM from_station_id AND via_station_id IS DISTINCT FROM to_station_id)
);
CREATE INDEX cargo_nettings_pair_idx ON cargo_station_nettings (from_station_id, to_station_id);
