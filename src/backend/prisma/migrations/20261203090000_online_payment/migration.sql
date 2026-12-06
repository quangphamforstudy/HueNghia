-- C32/C33: đặt vé + thanh toán online (VNPAY) theo Plan/ERD_ThanhToanOnline.
-- Phiên khách ẩn danh, đơn thanh toán, giao dịch cổng, IPN, nhật ký gọi API, hoàn tiền ngoại lệ, sự kiện ghế, giữ ghế theo chặng, tài khoản hệ thống, khóa quyền xem đơn.

-- ---------- tài khoản hệ thống (T4): không đăng nhập được, không phải admin gốc, không hiện ở màn Tài khoản ----------
ALTER TABLE users ADD COLUMN is_system BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users DROP CONSTRAINT users_root_chk;
ALTER TABLE users ADD CONSTRAINT users_root_chk CHECK (
  (is_root AND NOT is_system AND employee_id IS NULL AND display_name IS NOT NULL)
  OR (NOT is_root AND NOT is_system AND employee_id IS NOT NULL)
  OR (is_system AND NOT is_root AND employee_id IS NULL AND display_name IS NOT NULL AND NOT is_active));
INSERT INTO users (user_id, is_system, display_name, username, password_hash, must_change_password, is_active, locked_at, lock_reason) VALUES
  (gen_random_uuid(), TRUE, 'Khách đặt online', 'system_online', '!disabled', FALSE, FALSE, now(), 'Tài khoản hệ thống, không đăng nhập'),
  (gen_random_uuid(), TRUE, 'Hệ thống (tự động)', 'system_scheduler', '!disabled', FALSE, FALSE, now(), 'Tài khoản hệ thống, không đăng nhập')
ON CONFLICT (username) DO NOTHING;

-- ---------- phiên khách ẩn danh ----------
CREATE TABLE guest_sessions (
  id                BIGSERIAL PRIMARY KEY,
  token_hash        TEXT NOT NULL,
  client_ip         INET NOT NULL,
  user_agent_hash   TEXT,
  captcha_required  BOOLEAN NOT NULL DEFAULT FALSE,
  captcha_passed_at TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at        TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX guest_sessions_token_hash_key ON guest_sessions (token_hash);
CREATE INDEX guest_sessions_expires_at_idx ON guest_sessions (expires_at);
CREATE INDEX guest_sessions_client_ip_created_at_idx ON guest_sessions (client_ip, created_at);

-- ---------- cổng thanh toán ----------
CREATE TABLE payment_providers (
  id                      SMALLSERIAL PRIMARY KEY,
  code                    TEXT NOT NULL,
  name                    TEXT NOT NULL,
  environment             TEXT NOT NULL,
  is_active               BOOLEAN NOT NULL DEFAULT TRUE,
  supports_refund         BOOLEAN NOT NULL DEFAULT TRUE,
  adapter_key             TEXT NOT NULL,
  api_base_url            TEXT NOT NULL,
  merchant_code           TEXT,
  return_url              TEXT,
  ipn_url                 TEXT,
  signature_algorithm     TEXT NOT NULL,
  request_timeout_seconds INTEGER NOT NULL DEFAULT 15,
  min_amount_vnd          INTEGER,
  max_amount_vnd          INTEGER,
  config                  JSONB NOT NULL DEFAULT '{}',
  secret_ref              TEXT NOT NULL,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by              UUID REFERENCES users(user_id),
  sort_order              INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT payment_providers_env_chk CHECK (environment IN ('sandbox', 'production'))
);
CREATE UNIQUE INDEX payment_providers_code_environment_key ON payment_providers (code, environment);
-- T8: một dòng sandbox (bật) và một dòng production (tắt) cho VNPAY; khóa bí mật nằm trong biến môi trường VNPAY_SANDBOX_* / VNPAY_PRODUCTION_* (bảng chỉ lưu TÊN nhóm ở secret_ref).
INSERT INTO payment_providers (code, name, environment, is_active, adapter_key, api_base_url, signature_algorithm, secret_ref, sort_order, config) VALUES
  ('VNPAY', 'VNPAY', 'sandbox', TRUE, 'vnpay-v2', 'https://sandbox.vnpayment.vn', 'HMAC_SHA512', 'VNPAY_SANDBOX', 1, '{"version":"2.1.0","locale":"vn","order_type":"other","pay_path":"/paymentv2/vpcpay.html","api_path":"/merchant_webapi/api/transaction"}'),
  ('VNPAY', 'VNPAY', 'production', FALSE, 'vnpay-v2', 'https://pay.vnpay.vn', 'HMAC_SHA512', 'VNPAY_PRODUCTION', 2, '{"version":"2.1.0","locale":"vn","order_type":"other","pay_path":"/vpcpay.html","api_path":"/merchant_webapi/api/transaction"}');

-- ---------- đơn thanh toán ----------
CREATE TABLE payment_orders (
  id               BIGSERIAL PRIMARY KEY,
  order_code       TEXT NOT NULL,
  guest_session_id BIGINT NOT NULL REFERENCES guest_sessions(id) ON DELETE RESTRICT,
  trip_id          BIGINT NOT NULL REFERENCES trips(id) ON DELETE RESTRICT,
  contact_phone    TEXT NOT NULL,
  contact_name     TEXT NOT NULL,
  contact_email    TEXT,
  status           TEXT NOT NULL DEFAULT 'awaiting_payment',
  total_amount_vnd BIGINT NOT NULL,
  idempotency_key  TEXT NOT NULL,
  client_ip        INET NOT NULL,
  cancel_reason    TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at          TIMESTAMPTZ,
  closed_at        TIMESTAMPTZ,
  CONSTRAINT payment_orders_status_chk CHECK (status IN ('awaiting_payment', 'paid', 'expired', 'cancelled', 'needs_refund', 'refunded')),
  CONSTRAINT payment_orders_total_chk CHECK (total_amount_vnd > 0)
);
CREATE UNIQUE INDEX payment_orders_order_code_key ON payment_orders (order_code);
CREATE UNIQUE INDEX payment_orders_guest_session_id_idempotency_key_key ON payment_orders (guest_session_id, idempotency_key);
-- R13 (b): mỗi phiên tối đa một đơn đang chờ thanh toán.
CREATE UNIQUE INDEX payment_orders_one_open_per_session ON payment_orders (guest_session_id) WHERE status = 'awaiting_payment';
CREATE INDEX payment_orders_status_created_at_idx ON payment_orders (status, created_at);
CREATE INDEX payment_orders_client_ip_created_at_idx ON payment_orders (client_ip, created_at);
CREATE INDEX payment_orders_trip_id_idx ON payment_orders (trip_id);

ALTER TABLE tickets ADD COLUMN payment_order_id BIGINT;
ALTER TABLE tickets ADD CONSTRAINT tickets_payment_order_id_fkey FOREIGN KEY (payment_order_id) REFERENCES payment_orders(id) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX tickets_payment_order_id_idx ON tickets (payment_order_id);

-- ---------- giao dịch (mỗi lần thử thanh toán một dòng) ----------
CREATE TABLE payment_transactions (
  id                BIGSERIAL PRIMARY KEY,
  payment_order_id  BIGINT NOT NULL REFERENCES payment_orders(id) ON DELETE RESTRICT,
  provider_id       SMALLINT NOT NULL REFERENCES payment_providers(id) ON DELETE RESTRICT,
  merchant_ref      TEXT NOT NULL,
  provider_trans_no TEXT,
  amount_vnd        BIGINT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'created',
  disposition       TEXT,
  pay_channel       TEXT,
  checkout_url      TEXT,
  expires_at        TIMESTAMPTZ NOT NULL,
  provider_fee_vnd  BIGINT,
  failure_code      TEXT,
  failure_message   TEXT,
  return_seen_at    TIMESTAMPTZ,
  last_polled_at    TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at      TIMESTAMPTZ,
  settlement_ref    TEXT,
  settled_at        TIMESTAMPTZ,
  CONSTRAINT payment_transactions_status_chk CHECK (status IN ('created', 'pending', 'succeeded', 'failed', 'cancelled', 'expired')),
  CONSTRAINT payment_transactions_disposition_chk CHECK (disposition IS NULL OR disposition IN ('applied_to_order', 'late_payment', 'duplicate_payment')),
  CONSTRAINT payment_transactions_amount_chk CHECK (amount_vnd > 0)
);
CREATE UNIQUE INDEX payment_transactions_provider_id_merchant_ref_key ON payment_transactions (provider_id, merchant_ref);
CREATE UNIQUE INDEX payment_transactions_trans_no_uq ON payment_transactions (provider_id, provider_trans_no) WHERE provider_trans_no IS NOT NULL;
-- R8: tối đa một lần thử đang mở mỗi đơn; tối đa một giao dịch applied_to_order mỗi đơn.
CREATE UNIQUE INDEX payment_transactions_one_open_uq ON payment_transactions (payment_order_id) WHERE status IN ('created', 'pending');
CREATE UNIQUE INDEX payment_transactions_one_applied_uq ON payment_transactions (payment_order_id) WHERE disposition = 'applied_to_order';
CREATE INDEX payment_transactions_status_expires_at_idx ON payment_transactions (status, expires_at);
CREATE INDEX payment_transactions_payment_order_id_idx ON payment_transactions (payment_order_id);

ALTER TABLE ticket_payments ADD COLUMN payment_txn_id BIGINT;
ALTER TABLE ticket_payments ADD CONSTRAINT ticket_payments_payment_txn_id_fkey FOREIGN KEY (payment_txn_id) REFERENCES payment_transactions(id) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX ticket_payments_payment_txn_id_idx ON ticket_payments (payment_txn_id);

CREATE TABLE payment_webhook_events (
  id              BIGSERIAL PRIMARY KEY,
  provider_id     SMALLINT NOT NULL REFERENCES payment_providers(id) ON DELETE RESTRICT,
  payment_txn_id  BIGINT REFERENCES payment_transactions(id) ON DELETE SET NULL,
  event_key       TEXT NOT NULL,
  event_type      TEXT NOT NULL DEFAULT 'payment',
  signature_valid BOOLEAN NOT NULL,
  payload         JSONB NOT NULL,
  result          TEXT NOT NULL DEFAULT 'received',
  error_text      TEXT,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at    TIMESTAMPTZ,
  CONSTRAINT payment_webhook_events_result_chk CHECK (result IN ('received', 'processed', 'ignored', 'rejected', 'error'))
);
CREATE INDEX payment_webhook_events_provider_id_event_key_idx ON payment_webhook_events (provider_id, event_key);
CREATE INDEX payment_webhook_events_received_at_idx ON payment_webhook_events (received_at);

CREATE TABLE payment_refunds (
  id                  BIGSERIAL PRIMARY KEY,
  payment_txn_id      BIGINT NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  amount_vnd          BIGINT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'requested',
  origin              TEXT NOT NULL,
  reason              TEXT NOT NULL,
  merchant_refund_ref TEXT NOT NULL,
  provider_refund_ref TEXT,
  requested_by        UUID NOT NULL REFERENCES users(user_id),
  failure_message     TEXT,
  requested_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at        TIMESTAMPTZ,
  CONSTRAINT payment_refunds_status_chk CHECK (status IN ('requested', 'submitted', 'succeeded', 'failed', 'needs_reconciliation')),
  CONSTRAINT payment_refunds_origin_chk CHECK (origin IN ('late_payment', 'duplicate_payment')),
  CONSTRAINT payment_refunds_amount_chk CHECK (amount_vnd > 0)
);
CREATE UNIQUE INDEX payment_refunds_payment_txn_id_key ON payment_refunds (payment_txn_id);
CREATE UNIQUE INDEX payment_refunds_merchant_refund_ref_key ON payment_refunds (merchant_refund_ref);
CREATE INDEX payment_refunds_status_idx ON payment_refunds (status);

CREATE TABLE payment_api_logs (
  id             BIGSERIAL PRIMARY KEY,
  provider_id    SMALLINT NOT NULL REFERENCES payment_providers(id) ON DELETE RESTRICT,
  payment_txn_id BIGINT REFERENCES payment_transactions(id) ON DELETE SET NULL,
  refund_id      BIGINT REFERENCES payment_refunds(id) ON DELETE SET NULL,
  operation      TEXT NOT NULL,
  http_method    TEXT,
  http_status    INTEGER,
  request_body   JSONB,
  response_body  JSONB,
  duration_ms    INTEGER,
  result         TEXT NOT NULL,
  error_text     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT payment_api_logs_operation_chk CHECK (operation IN ('build_checkout', 'query_payment', 'refund')),
  CONSTRAINT payment_api_logs_result_chk CHECK (result IN ('ok', 'provider_error', 'timeout', 'network_error', 'bad_signature'))
);
CREATE INDEX payment_api_logs_payment_txn_id_idx ON payment_api_logs (payment_txn_id);
CREATE INDEX payment_api_logs_created_at_idx ON payment_api_logs (created_at);

-- ---------- sự kiện ghế (đồng bộ lại / đẩy realtime) ----------
CREATE TABLE seat_events (
  id         BIGSERIAL PRIMARY KEY,
  trip_id    BIGINT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  seat_code  TEXT NOT NULL,
  from_seq   INTEGER,
  to_seq     INTEGER,
  event_type TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  ticket_id  BIGINT REFERENCES tickets(id) ON DELETE SET NULL,
  channel    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT seat_events_type_chk CHECK (event_type IN ('pick', 'unpick', 'hold', 'release', 'sold', 'expire', 'cancel', 'transfer')),
  CONSTRAINT seat_events_actor_chk CHECK (actor_type IN ('staff', 'customer', 'system'))
);
CREATE INDEX seat_events_trip_id_id_idx ON seat_events (trip_id, id);
CREATE INDEX seat_events_created_at_idx ON seat_events (created_at);

-- ---------- giữ ghế tạm theo chặng (T3): nhân viên giữ cả ghế (chặng NULL), khách giữ theo chặng ----------
ALTER TABLE seat_holds DROP CONSTRAINT seat_holds_pkey;
ALTER TABLE seat_holds ADD COLUMN id BIGSERIAL PRIMARY KEY;
ALTER TABLE seat_holds ADD COLUMN from_station_id BIGINT REFERENCES stations(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE seat_holds ADD COLUMN to_station_id BIGINT REFERENCES stations(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE seat_holds ADD COLUMN holder_type TEXT NOT NULL DEFAULT 'staff';
ALTER TABLE seat_holds ADD COLUMN guest_session_id BIGINT REFERENCES guest_sessions(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE seat_holds ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE seat_holds ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE seat_holds ADD CONSTRAINT seat_holds_holder_chk CHECK (
  (holder_type = 'staff' AND user_id IS NOT NULL AND guest_session_id IS NULL AND from_station_id IS NULL AND to_station_id IS NULL)
  OR (holder_type = 'guest' AND user_id IS NULL AND guest_session_id IS NOT NULL AND from_station_id IS NOT NULL AND to_station_id IS NOT NULL AND from_station_id <> to_station_id));
-- Nhân viên: tối đa một lượt giữ mỗi ghế (như khóa cũ); khách: mỗi phiên một lượt mỗi ghế.
CREATE UNIQUE INDEX seat_holds_staff_uq ON seat_holds (trip_id, seat_code) WHERE holder_type = 'staff';
CREATE UNIQUE INDEX seat_holds_guest_uq ON seat_holds (trip_id, seat_code, guest_session_id) WHERE holder_type = 'guest';
CREATE INDEX seat_holds_trip_id_seat_code_idx ON seat_holds (trip_id, seat_code);
CREATE INDEX seat_holds_guest_session_id_idx ON seat_holds (guest_session_id);

-- ---------- khóa quyền + cài đặt ----------
INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('view_online_orders', 'ticket_seat', 'Xem đơn thanh toán online', 'Xem đơn, giao dịch, hoàn tiền, IPN và nhật ký gọi API của vé đặt online; admin gốc luôn có', false, 50)
ON CONFLICT (key) DO NOTHING;

-- T5: hạn giữ 15 phút / tối thiểu 5 phút cố định (backend từ chối ghi giá trị khác); C33: mốc đóng bán mặc định 60 phút (bản admin đã lưu thì giữ).
INSERT INTO app_settings (key, value) VALUES
  ('online_payment_enabled', 'true'), ('online_hold_minutes', '15'), ('online_min_hold_minutes', '5'), ('online_booking_cutoff_minutes', '60'),
  ('online_seat_pick_seconds', '300'), ('online_max_open_orders_per_ip', '3'), ('online_max_orders_per_ip_per_hour', '10'), ('online_captcha_enabled', 'true'),
  ('online_guest_session_hours', '24'), ('online_guest_session_retention_days', '30'), ('online_seat_event_retention_days', '7'), ('online_api_log_retention_days', '90')
ON CONFLICT (key) DO NOTHING;
UPDATE app_settings SET value = '60' WHERE key = 'online_booking_cutoff_minutes' AND value = '180' AND updated_by IS NULL;
