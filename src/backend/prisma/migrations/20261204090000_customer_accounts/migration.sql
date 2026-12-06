-- C35 / C36: tài khoản khách (SĐT + mật khẩu, OTP Zalo khi đăng ký / quên mật khẩu), phiên khách, OTP, nhật ký tin Zalo (ZNS), đơn online gắn chủ đơn.
-- Tài khoản gắn customers 1-1 (customers vẫn tự tạo theo SĐT khi bán vé; đăng ký dùng lại bản ghi đó).

CREATE TABLE customer_accounts (
  id                 BIGSERIAL PRIMARY KEY,
  customer_id        BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  password_hash      TEXT,                       -- NULL = bị buộc đặt lại (admin force-reset), không đăng nhập được bằng mật khẩu
  phone_verified_at  TIMESTAMPTZ NOT NULL,
  consent_at         TIMESTAMPTZ NOT NULL,       -- NĐ 13/2023: khách đã tick đồng ý lúc đăng ký
  status             TEXT NOT NULL DEFAULT 'active',
  locked_reason      TEXT,
  locked_at          TIMESTAMPTZ,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  last_login_at      TIMESTAMPTZ,
  password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT customer_accounts_status_chk CHECK (status IN ('active', 'locked')),
  CONSTRAINT customer_accounts_lock_chk CHECK ((status = 'locked') = (locked_at IS NOT NULL))
);
CREATE UNIQUE INDEX customer_accounts_customer_id_key ON customer_accounts (customer_id);

CREATE TABLE customer_sessions (
  id          BIGSERIAL PRIMARY KEY,
  account_id  BIGINT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL,
  client_ip   INET,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX customer_sessions_token_hash_key ON customer_sessions (token_hash);
CREATE INDEX customer_sessions_account_id_idx ON customer_sessions (account_id);
CREATE INDEX customer_sessions_expires_at_idx ON customer_sessions (expires_at);

-- OTP: chỉ lưu băm của mã, không lưu mã thô.
CREATE TABLE customer_otps (
  id          BIGSERIAL PRIMARY KEY,
  phone       TEXT NOT NULL,
  purpose     TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  consumed_at TIMESTAMPTZ,
  client_ip   INET,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT customer_otps_purpose_chk CHECK (purpose IN ('register', 'reset'))
);
CREATE INDEX customer_otps_phone_created_at_idx ON customer_otps (phone, created_at);
CREATE INDEX customer_otps_client_ip_created_at_idx ON customer_otps (client_ip, created_at);

-- Hàng đợi + nhật ký tin Zalo ZNS (không lưu nội dung OTP).
CREATE TABLE zalo_messages (
  id               BIGSERIAL PRIMARY KEY,
  kind             TEXT NOT NULL,
  phone            TEXT NOT NULL,
  payment_order_id BIGINT REFERENCES payment_orders(id) ON DELETE SET NULL,
  status           TEXT NOT NULL DEFAULT 'pending',
  resend           BOOLEAN NOT NULL DEFAULT FALSE,
  error_code       TEXT,
  error_text       TEXT,
  attempts         INTEGER NOT NULL DEFAULT 0,
  next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at          TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT zalo_messages_kind_chk CHECK (kind IN ('otp', 'ticket')),
  CONSTRAINT zalo_messages_status_chk CHECK (status IN ('pending', 'sent', 'failed'))
);
CREATE INDEX zalo_messages_due_idx ON zalo_messages (next_attempt_at) WHERE status = 'pending';
CREATE INDEX zalo_messages_payment_order_id_idx ON zalo_messages (payment_order_id);

-- Chủ đơn = tài khoản khách đăng nhập (đơn cũ: NULL, vẫn đọc theo phiên khách / SĐT).
ALTER TABLE payment_orders ADD COLUMN customer_id BIGINT REFERENCES customers(id) ON DELETE RESTRICT;
CREATE INDEX payment_orders_customer_id_idx ON payment_orders (customer_id);

INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('manage_customer_accounts', 'ticket_seat', 'Quản lý tài khoản khách', 'Khóa / mở khóa tài khoản khách, buộc đặt lại mật khẩu, đổi SĐT khi khách mất số, gửi lại tin Zalo; admin gốc luôn có', false, 51)
ON CONFLICT (key) DO NOTHING;
