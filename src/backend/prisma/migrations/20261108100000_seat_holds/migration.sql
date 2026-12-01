-- Giữ ghế tạm khi đang chọn ghế (realtime). Khóa chính (trip_id, seat_code): một ghế một người giữ. Hết hạn xử lý lúc đọc, không cần job dọn.
CREATE TABLE "seat_holds" (
    "trip_id" BIGINT NOT NULL,
    "seat_code" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "user_name" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "seat_holds_pkey" PRIMARY KEY ("trip_id","seat_code")
);

ALTER TABLE "seat_holds" ADD CONSTRAINT "seat_holds_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;
