-- Giữ xe (Plan/ERD_GiuXe, BACKEND_TODO C25): bảng giá theo khoảng ngày (singleton) + phiếu giữ xe kèm bản CHỤP bảng giá lúc nhận xe.
-- Tiền lưu bằng ĐỒNG (bigint). Phiếu không FK tới cấu hình hiện hành: đổi bảng giá không làm đổi phiếu cũ.

INSERT INTO permission_groups (key, label, sort_order) VALUES ('parking', 'Giữ xe', 7) ON CONFLICT (key) DO NOTHING;
INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('access_parking', 'parking', 'Dùng Giữ xe', 'Xem sổ giữ xe và bảng giá, nhận xe, trả xe, in tem; admin gốc luôn có', false, 10),
  ('manage_parking_rates', 'parking', 'Sửa bảng giá Giữ xe', 'Tạo / sửa / sắp thứ tự các khoảng giá theo số ngày gửi; admin gốc luôn có', false, 20)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE parking_rate_config (
  config_id           integer PRIMARY KEY DEFAULT 1 CHECK (config_id = 1), -- singleton
  created_by_user_id  uuid REFERENCES users(user_id),
  updated_by_user_id  uuid REFERENCES users(user_id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE parking_config_bands (
  band_id        serial PRIMARY KEY,
  config_id      integer NOT NULL REFERENCES parking_rate_config(config_id) ON DELETE CASCADE,
  band_order     integer NOT NULL CHECK (band_order >= 1),
  from_day       integer NOT NULL CHECK (from_day >= 1),
  through_day    integer NOT NULL,
  daily_rate_vnd bigint  NOT NULL CHECK (daily_rate_vnd >= 0),
  discount_vnd   bigint  NOT NULL DEFAULT 0 CHECK (discount_vnd >= 0),
  CHECK (through_day >= from_day),
  UNIQUE (config_id, band_order)
);

CREATE TABLE parking_tickets (
  ticket_code          varchar(20) PRIMARY KEY CHECK (ticket_code ~ '^GX-[0-9A-F]{8}$'),
  vehicle_type         varchar(50)  NOT NULL,
  license_plate        varchar(20),
  customer_name        varchar(120),
  phone                varchar(30),
  note                 varchar(500),
  received_at_epoch_ms bigint NOT NULL,
  received_by_user_id  uuid   NOT NULL REFERENCES users(user_id),
  checkout_at_epoch_ms bigint,
  returned_by_user_id  uuid REFERENCES users(user_id),
  charged_days         integer CHECK (charged_days >= 1),
  subtotal_vnd         bigint CHECK (subtotal_vnd >= 0),
  discount_vnd         bigint CHECK (discount_vnd >= 0),
  total_vnd            bigint CHECK (total_vnd >= 0),
  -- Trạng thái suy ra từ checkout: các cột trả xe cùng NULL (đang giữ) hoặc cùng có giá trị (đã trả).
  CHECK ((checkout_at_epoch_ms IS NULL AND returned_by_user_id IS NULL AND charged_days IS NULL AND subtotal_vnd IS NULL AND discount_vnd IS NULL AND total_vnd IS NULL)
      OR (checkout_at_epoch_ms IS NOT NULL AND returned_by_user_id IS NOT NULL AND charged_days IS NOT NULL AND subtotal_vnd IS NOT NULL AND discount_vnd IS NOT NULL AND total_vnd IS NOT NULL))
);
CREATE INDEX parking_tickets_received_idx ON parking_tickets (received_at_epoch_ms DESC);
-- Một biển số (bỏ dấu phân cách, không phân biệt hoa thường) chỉ có MỘT phiếu đang giữ: chặn cả khi hai người nhận xe cùng lúc.
CREATE UNIQUE INDEX parking_tickets_plate_parked_uidx ON parking_tickets ((regexp_replace(upper(license_plate), '[^A-Z0-9]', '', 'g')))
  WHERE checkout_at_epoch_ms IS NULL AND license_plate IS NOT NULL AND regexp_replace(upper(license_plate), '[^A-Z0-9]', '', 'g') <> '';

CREATE TABLE ticket_rate_snapshots (
  ticket_code varchar(20) PRIMARY KEY REFERENCES parking_tickets(ticket_code) ON DELETE CASCADE
);
CREATE TABLE ticket_band_snapshots (
  snapshot_band_id serial PRIMARY KEY,
  ticket_code      varchar(20) NOT NULL REFERENCES ticket_rate_snapshots(ticket_code) ON DELETE CASCADE,
  band_order       integer NOT NULL CHECK (band_order >= 1),
  from_day         integer NOT NULL CHECK (from_day >= 1),
  through_day      integer NOT NULL,
  daily_rate_vnd   bigint  NOT NULL CHECK (daily_rate_vnd >= 0),
  discount_vnd     bigint  NOT NULL DEFAULT 0 CHECK (discount_vnd >= 0),
  CHECK (through_day >= from_day),
  UNIQUE (ticket_code, band_order)
);
