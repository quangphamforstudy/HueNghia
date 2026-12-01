-- Khung giá: ghi lần sửa cuối (thời điểm + người sửa) để cột "Cập nhật" ở Quản lý giá hiện mã NV.
ALTER TABLE "route_price_frames" ADD COLUMN "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "route_price_frames" ADD COLUMN "updated_by" UUID;
ALTER TABLE "route_price_frames" ADD CONSTRAINT "route_price_frames_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
