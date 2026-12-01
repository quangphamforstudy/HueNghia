-- ERD_NhatKyHoatDong v4.2: khóa nhập sai (5 lần / 15 phút), thiết bị đăng nhập (chặn / mở chặn), người thu hồi phiên.
ALTER TABLE "users" ADD COLUMN "failed_login_count" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "failed_login_at" TIMESTAMPTZ, ADD COLUMN "failed_login_locked_at" TIMESTAMPTZ;

CREATE TABLE "user_devices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "label" TEXT,
    "platform" TEXT,
    "first_ip" TEXT,
    "last_ip" TEXT,
    "first_seen_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "status" TEXT NOT NULL DEFAULT 'active',
    "blocked_by" UUID,
    "blocked_at" TIMESTAMPTZ,
    "block_note" TEXT,
    CONSTRAINT "user_devices_pkey" PRIMARY KEY ("id")
);
ALTER TABLE user_devices ADD CONSTRAINT user_devices_chk CHECK (status IN ('active', 'blocked') AND (status = 'active' OR (blocked_by IS NOT NULL AND blocked_at IS NOT NULL AND btrim(coalesce(block_note, '')) <> '')));
CREATE UNIQUE INDEX "user_devices_user_token_key" ON "user_devices"("user_id", "token_hash");
CREATE INDEX user_devices_token_idx ON user_devices (token_hash);
ALTER TABLE "user_devices" ADD CONSTRAINT "user_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_devices" ADD CONSTRAINT "user_devices_blocked_by_fkey" FOREIGN KEY ("blocked_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "user_sessions" ADD COLUMN "device_id" UUID, ADD COLUMN "revoked_by" UUID;
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "user_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
