-- CreateTable
CREATE TABLE "trips" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "trip_date" DATE NOT NULL,
    "departure_time" TIME(0) NOT NULL,
    "direction_id" BIGINT NOT NULL,
    "route_id" BIGINT,
    "from_station_id" BIGINT NOT NULL,
    "to_station_id" BIGINT NOT NULL,
    "vehicle_type_id" BIGINT NOT NULL,
    "base_price" INTEGER,
    "vehicle_id" BIGINT,
    "driver_id" BIGINT,
    "helper_id" BIGINT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ,
    "cancelled_by" UUID,
    "is_template" BOOLEAN NOT NULL DEFAULT false,
    "template_id" BIGINT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ,
    "updated_by" UUID,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_pickup_stations" (
    "trip_id" BIGINT NOT NULL,
    "station_id" BIGINT NOT NULL,

    CONSTRAINT "trip_pickup_stations_pkey" PRIMARY KEY ("trip_id","station_id")
);

-- CreateTable
CREATE TABLE "trip_seats" (
    "id" BIGSERIAL NOT NULL,
    "trip_id" BIGINT NOT NULL,
    "seat_code" TEXT NOT NULL,
    "floor_type" TEXT NOT NULL,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "price" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,

    CONSTRAINT "trip_seats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_manifests" (
    "trip_id" BIGINT NOT NULL,
    "status" TEXT NOT NULL,
    "trip_label" TEXT,
    "trip_date" DATE,
    "departure_time" TIME(0),
    "plate" TEXT,
    "driver_name" TEXT,
    "helper_name" TEXT,
    "orig_ticket_count" INTEGER NOT NULL DEFAULT 0,
    "orig_passenger_count" INTEGER NOT NULL DEFAULT 0,
    "orig_total_amount" INTEGER NOT NULL DEFAULT 0,
    "orig_cash_amount" INTEGER NOT NULL DEFAULT 0,
    "orig_transfer_amount" INTEGER NOT NULL DEFAULT 0,
    "orig_paid_amount" INTEGER NOT NULL DEFAULT 0,
    "orig_unpaid_amount" INTEGER NOT NULL DEFAULT 0,
    "orig_station_ticket_count" INTEGER NOT NULL DEFAULT 0,
    "orig_roadside_passenger_count" INTEGER NOT NULL DEFAULT 0,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "frozen_at" TIMESTAMPTZ,
    "frozen_by" UUID,

    CONSTRAINT "trip_manifests_pkey" PRIMARY KEY ("trip_id")
);

-- CreateTable
CREATE TABLE "trip_reopen_events" (
    "id" BIGSERIAL NOT NULL,
    "trip_id" BIGINT NOT NULL,
    "seq" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "opened_at" TIMESTAMPTZ NOT NULL,
    "opened_by" UUID NOT NULL,
    "closed_at" TIMESTAMPTZ,
    "closed_by" UUID,
    "tickets_added" INTEGER NOT NULL DEFAULT 0,
    "passengers_added" INTEGER NOT NULL DEFAULT 0,
    "amount_added" INTEGER NOT NULL DEFAULT 0,
    "cash_added" INTEGER NOT NULL DEFAULT 0,
    "transfer_added" INTEGER NOT NULL DEFAULT 0,
    "paid_added" INTEGER NOT NULL DEFAULT 0,
    "unpaid_added" INTEGER NOT NULL DEFAULT 0,
    "station_ticket_added" INTEGER NOT NULL DEFAULT 0,
    "roadside_passenger_added" INTEGER NOT NULL DEFAULT 0,
    "settled_tickets" INTEGER NOT NULL DEFAULT 0,
    "settled_amount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "trip_reopen_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trips_trip_date_idx" ON "trips"("trip_date");

-- CreateIndex
CREATE INDEX "trips_template_id_idx" ON "trips"("template_id");

-- CreateIndex
CREATE UNIQUE INDEX "trip_seats_trip_id_seat_code_key" ON "trip_seats"("trip_id", "seat_code");

-- CreateIndex
CREATE UNIQUE INDEX "trip_reopen_events_trip_id_seq_key" ON "trip_reopen_events"("trip_id", "seq");

-- AddForeignKey
ALTER TABLE "trip_pickup_stations" ADD CONSTRAINT "trip_pickup_stations_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_seats" ADD CONSTRAINT "trip_seats_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_manifests" ADD CONSTRAINT "trip_manifests_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_reopen_events" ADD CONSTRAINT "trip_reopen_events_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trip_manifests"("trip_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ===== Phần viết tay: FK sang bảng module khác, CHECK, index một phần (Plan/ERD_Phoi) =====
-- Lệch ERD có chủ đích để khớp frontend màn Phơi xe: trips.template_id (phơi sinh từ phơi mẫu nào, để chống tạo trùng và chặn xoá mẫu đã dùng), trips.is_active (bật / tắt phơi mẫu).
-- ponytail: chưa có trigger khoá sửa phơi đã hủy / đã khởi hành, chưa có trigger Khởi hành / Re-open (ERD quy tắc 2, 4, 5, 15) vì chưa có API khởi hành; app (TripsService) kiểm. Thêm trigger khi làm màn bán vé.
ALTER TABLE trips ADD CONSTRAINT trips_direction_fk FOREIGN KEY (direction_id) REFERENCES directions(id);
ALTER TABLE trips ADD CONSTRAINT trips_route_fk FOREIGN KEY (route_id) REFERENCES routes(id);
ALTER TABLE trips ADD CONSTRAINT trips_from_station_fk FOREIGN KEY (from_station_id) REFERENCES stations(id);
ALTER TABLE trips ADD CONSTRAINT trips_to_station_fk FOREIGN KEY (to_station_id) REFERENCES stations(id);
ALTER TABLE trips ADD CONSTRAINT trips_vehicle_type_fk FOREIGN KEY (vehicle_type_id) REFERENCES vehicle_types(id);
ALTER TABLE trips ADD CONSTRAINT trips_vehicle_fk FOREIGN KEY (vehicle_id) REFERENCES vehicles(id);
ALTER TABLE trips ADD CONSTRAINT trips_driver_fk FOREIGN KEY (driver_id) REFERENCES employees(id);
ALTER TABLE trips ADD CONSTRAINT trips_helper_fk FOREIGN KEY (helper_id) REFERENCES employees(id);
ALTER TABLE trips ADD CONSTRAINT trips_template_fk FOREIGN KEY (template_id) REFERENCES trips(id);
ALTER TABLE trips ADD CONSTRAINT trips_created_by_fk FOREIGN KEY (created_by) REFERENCES users(user_id);
ALTER TABLE trips ADD CONSTRAINT trips_updated_by_fk FOREIGN KEY (updated_by) REFERENCES users(user_id);
ALTER TABLE trips ADD CONSTRAINT trips_cancelled_by_fk FOREIGN KEY (cancelled_by) REFERENCES users(user_id);
ALTER TABLE trips ADD CONSTRAINT trips_status_chk CHECK (status IN ('open', 'cancelled'));
ALTER TABLE trips ADD CONSTRAINT trips_cancel_chk CHECK (status <> 'cancelled' OR (cancel_reason IS NOT NULL AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL));
-- Phơi mẫu: luôn Chưa chỉ định, không hủy, không sinh từ mẫu khác.
ALTER TABLE trips ADD CONSTRAINT trips_template_chk CHECK (NOT is_template OR (vehicle_id IS NULL AND status = 'open' AND template_id IS NULL));
ALTER TABLE trips ADD CONSTRAINT trips_stations_chk CHECK (from_station_id <> to_station_id);
ALTER TABLE trips ADD CONSTRAINT trips_price_chk CHECK (base_price IS NULL OR base_price >= 0);
CREATE INDEX trips_template_real_idx ON trips (is_template, trip_date);

ALTER TABLE trip_pickup_stations ADD CONSTRAINT trip_pickup_stations_station_fk FOREIGN KEY (station_id) REFERENCES stations(id);

ALTER TABLE trip_seats ADD CONSTRAINT trip_seats_floor_chk CHECK (floor_type IN ('down', 'up', 'extra', 'sub'));
ALTER TABLE trip_seats ADD CONSTRAINT trip_seats_price_chk CHECK (price >= 0);

ALTER TABLE trip_manifests ADD CONSTRAINT trip_manifests_status_chk CHECK (status IN ('DEPARTED', 'REOPEN', 'REOPEN_CLOSED'));
ALTER TABLE trip_manifests ADD CONSTRAINT trip_manifests_created_by_fk FOREIGN KEY (created_by) REFERENCES users(user_id);
ALTER TABLE trip_manifests ADD CONSTRAINT trip_manifests_frozen_by_fk FOREIGN KEY (frozen_by) REFERENCES users(user_id);
ALTER TABLE trip_manifests ADD CONSTRAINT trip_manifests_frozen_chk CHECK ((frozen_at IS NULL) = (frozen_by IS NULL));

ALTER TABLE trip_reopen_events ADD CONSTRAINT trip_reopen_events_status_chk CHECK (status IN ('OPEN', 'CLOSED'));
ALTER TABLE trip_reopen_events ADD CONSTRAINT trip_reopen_events_opened_by_fk FOREIGN KEY (opened_by) REFERENCES users(user_id);
ALTER TABLE trip_reopen_events ADD CONSTRAINT trip_reopen_events_closed_by_fk FOREIGN KEY (closed_by) REFERENCES users(user_id);
ALTER TABLE trip_reopen_events ADD CONSTRAINT trip_reopen_events_closed_chk CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL));
CREATE UNIQUE INDEX trip_reopen_events_one_open_idx ON trip_reopen_events (trip_id) WHERE status = 'OPEN';
