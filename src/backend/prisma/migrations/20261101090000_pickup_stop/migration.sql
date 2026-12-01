-- ERD_DatVe C29: điểm rước chọn từ danh mục điểm dừng (khóa ngoại để thống kê "Khu vực hay rước khách").
-- tickets.pickup_stop_id: NULL khi gõ tay / khách trạm / vé cũ. ticket_history chỉ CHỤP giá trị (không FK).
ALTER TABLE "tickets" ADD COLUMN "pickup_stop_id" BIGINT;
ALTER TABLE "ticket_history" ADD COLUMN "pickup_stop_id" BIGINT;
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_pickup_stop_id_fkey" FOREIGN KEY ("pickup_stop_id") REFERENCES "stop_stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "tickets_pickup_stop_idx" ON "tickets" ("pickup_stop_id") WHERE "pickup_stop_id" IS NOT NULL;
