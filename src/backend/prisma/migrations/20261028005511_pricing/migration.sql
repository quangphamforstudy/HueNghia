-- DropForeignKey
ALTER TABLE "trip_manifests" DROP CONSTRAINT "trip_manifests_created_by_fk";

-- DropForeignKey
ALTER TABLE "trip_manifests" DROP CONSTRAINT "trip_manifests_frozen_by_fk";

-- DropForeignKey
ALTER TABLE "trip_pickup_stations" DROP CONSTRAINT "trip_pickup_stations_station_fk";

-- DropForeignKey
ALTER TABLE "trip_reopen_events" DROP CONSTRAINT "trip_reopen_events_closed_by_fk";

-- DropForeignKey
ALTER TABLE "trip_reopen_events" DROP CONSTRAINT "trip_reopen_events_opened_by_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_cancelled_by_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_created_by_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_direction_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_driver_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_from_station_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_helper_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_route_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_template_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_to_station_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_updated_by_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_vehicle_fk";

-- DropForeignKey
ALTER TABLE "trips" DROP CONSTRAINT "trips_vehicle_type_fk";

-- DropIndex
DROP INDEX "trips_template_real_idx";

-- CreateTable
CREATE TABLE "station_prices" (
    "from_station_id" BIGINT NOT NULL,
    "to_station_id" BIGINT NOT NULL,
    "vehicle_type_id" BIGINT NOT NULL,
    "price" INTEGER NOT NULL,
    "double_seat_price" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "station_prices_pkey" PRIMARY KEY ("from_station_id","to_station_id","vehicle_type_id")
);

-- CreateTable
CREATE TABLE "route_price_frames" (
    "route_id" BIGINT NOT NULL,
    "frame_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "route_price_frames_pkey" PRIMARY KEY ("route_id","frame_id")
);

-- CreateTable
CREATE TABLE "route_price_frame_vehicles" (
    "route_id" BIGINT NOT NULL,
    "frame_id" TEXT NOT NULL,
    "vehicle_type_id" BIGINT NOT NULL,
    "pending_price" INTEGER,
    "pending_double_seat_price" INTEGER,

    CONSTRAINT "route_price_frame_vehicles_pkey" PRIMARY KEY ("route_id","frame_id","vehicle_type_id")
);

-- CreateTable
CREATE TABLE "route_price_frame_froms" (
    "route_id" BIGINT NOT NULL,
    "frame_id" TEXT NOT NULL,
    "station_id" BIGINT NOT NULL,

    CONSTRAINT "route_price_frame_froms_pkey" PRIMARY KEY ("route_id","frame_id","station_id")
);

-- CreateTable
CREATE TABLE "route_price_frame_tos" (
    "route_id" BIGINT NOT NULL,
    "frame_id" TEXT NOT NULL,
    "station_id" BIGINT NOT NULL,

    CONSTRAINT "route_price_frame_tos_pkey" PRIMARY KEY ("route_id","frame_id","station_id")
);

-- AddForeignKey
ALTER TABLE "station_prices" ADD CONSTRAINT "station_prices_from_station_id_fkey" FOREIGN KEY ("from_station_id") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "station_prices" ADD CONSTRAINT "station_prices_to_station_id_fkey" FOREIGN KEY ("to_station_id") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "station_prices" ADD CONSTRAINT "station_prices_vehicle_type_id_fkey" FOREIGN KEY ("vehicle_type_id") REFERENCES "vehicle_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_price_frames" ADD CONSTRAINT "route_price_frames_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_price_frame_vehicles" ADD CONSTRAINT "route_price_frame_vehicles_route_id_frame_id_fkey" FOREIGN KEY ("route_id", "frame_id") REFERENCES "route_price_frames"("route_id", "frame_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_price_frame_vehicles" ADD CONSTRAINT "route_price_frame_vehicles_vehicle_type_id_fkey" FOREIGN KEY ("vehicle_type_id") REFERENCES "vehicle_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_price_frame_froms" ADD CONSTRAINT "route_price_frame_froms_route_id_frame_id_fkey" FOREIGN KEY ("route_id", "frame_id") REFERENCES "route_price_frames"("route_id", "frame_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_price_frame_froms" ADD CONSTRAINT "route_price_frame_froms_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_price_frame_tos" ADD CONSTRAINT "route_price_frame_tos_route_id_frame_id_fkey" FOREIGN KEY ("route_id", "frame_id") REFERENCES "route_price_frames"("route_id", "frame_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_price_frame_tos" ADD CONSTRAINT "route_price_frame_tos_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ràng buộc theo Plan/ERD_Gia.mmd
ALTER TABLE "station_prices" ADD CONSTRAINT "station_prices_diff_station" CHECK ("from_station_id" <> "to_station_id");
ALTER TABLE "station_prices" ADD CONSTRAINT "station_prices_price_pos" CHECK ("price" > 0);
ALTER TABLE "station_prices" ADD CONSTRAINT "station_prices_double_nonneg" CHECK ("double_seat_price" >= 0);
ALTER TABLE "route_price_frame_vehicles" ADD CONSTRAINT "pf_vehicle_pending_price_pos" CHECK ("pending_price" IS NULL OR "pending_price" > 0);
ALTER TABLE "route_price_frame_vehicles" ADD CONSTRAINT "pf_vehicle_pending_double_nonneg" CHECK ("pending_double_seat_price" IS NULL OR "pending_double_seat_price" >= 0);

-- Mã khung giá (pf1, pf2...) do backend sinh từ dãy số này
CREATE SEQUENCE "price_frame_seq";

-- Tra ngược theo trạm (giá của cặp, khung chứa trạm)
CREATE INDEX "station_prices_to_idx" ON "station_prices"("to_station_id");

