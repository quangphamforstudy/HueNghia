-- C13 nối tuyến: một ghế có nhiều vé theo chặng không chồng nhau.
-- Mô hình: dòng trip_seats "gốc" (is_extra = FALSE, đúng 1 dòng / mã ghế) giữ nguyên như cũ; mỗi vé thêm trên cùng ghế là một dòng PHỤ (is_extra = TRUE, ẩn khỏi
-- sơ đồ / đếm ghế, xóa khi vé rời ghế). Mọi truy vấn "ghế của vé" (WHERE ticket_id = …) vẫn đúng; chặng suy từ from_station_id / to_station_id của vé.
ALTER TABLE "trip_seats" ADD COLUMN "is_extra" BOOLEAN NOT NULL DEFAULT false;
DROP INDEX "trip_seats_trip_id_seat_code_key";
CREATE UNIQUE INDEX trip_seats_base_seat_uq ON trip_seats (trip_id, seat_code) WHERE NOT is_extra;
CREATE INDEX "trip_seats_trip_id_seat_code_idx" ON "trip_seats"("trip_id", "seat_code");
ALTER TABLE trip_seats ADD CONSTRAINT trip_seats_extra_chk CHECK (NOT is_extra OR is_hidden);
