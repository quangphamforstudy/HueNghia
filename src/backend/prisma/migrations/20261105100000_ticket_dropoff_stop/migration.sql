-- tickets.dropoff_stop_id: điểm dừng khớp ô "Trung chuyển đến" (như pickup_stop_id, C29). NULL khi gõ tay / khách trạm / vé cũ. ticket_history chỉ CHỤP giá trị (không FK).
ALTER TABLE "tickets" ADD COLUMN "dropoff_stop_id" BIGINT;
ALTER TABLE "ticket_history" ADD COLUMN "dropoff_stop_id" BIGINT;
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_dropoff_stop_id_fkey" FOREIGN KEY ("dropoff_stop_id") REFERENCES "stop_stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "tickets_dropoff_stop_idx" ON "tickets" ("dropoff_stop_id") WHERE "dropoff_stop_id" IS NOT NULL;
