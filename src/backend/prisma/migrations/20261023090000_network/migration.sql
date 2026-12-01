-- AlterTable
ALTER TABLE "stations" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "address" TEXT,
ADD COLUMN     "code" TEXT NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" UUID,
ADD COLUMN     "hotline_cargo" TEXT,
ADD COLUMN     "hotline_ticket" TEXT,
ADD COLUMN     "region_id" BIGINT NOT NULL,
ADD COLUMN     "sort_order" INTEGER NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" UUID,
ALTER COLUMN "name" SET DATA TYPE CITEXT;

-- CreateTable
CREATE TABLE "regions" (
    "id" BIGSERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" CITEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "regions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stop_stations" (
    "id" BIGSERIAL NOT NULL,
    "station_id" BIGINT NOT NULL,
    "name" CITEXT NOT NULL,
    "code" TEXT NOT NULL,
    "address" TEXT,
    "hotline" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "stop_stations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "directions" (
    "id" BIGSERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "from_region_id" BIGINT NOT NULL,
    "to_region_id" BIGINT NOT NULL,
    "label" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "directions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "direction_via_regions" (
    "direction_id" BIGINT NOT NULL,
    "region_id" BIGINT NOT NULL,
    "seq" INTEGER NOT NULL,

    CONSTRAINT "direction_via_regions_pkey" PRIMARY KEY ("direction_id","region_id")
);

-- CreateTable
CREATE TABLE "routes" (
    "id" BIGSERIAL NOT NULL,
    "direction_id" BIGINT NOT NULL,
    "label" CITEXT NOT NULL,
    "abbr" TEXT,
    "vehicle_type" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "route_from_stations" (
    "route_id" BIGINT NOT NULL,
    "station_id" BIGINT NOT NULL,

    CONSTRAINT "route_from_stations_pkey" PRIMARY KEY ("route_id","station_id")
);

-- CreateTable
CREATE TABLE "route_to_stations" (
    "route_id" BIGINT NOT NULL,
    "station_id" BIGINT NOT NULL,

    CONSTRAINT "route_to_stations_pkey" PRIMARY KEY ("route_id","station_id")
);

-- CreateTable
CREATE TABLE "route_pickup_stations" (
    "route_id" BIGINT NOT NULL,
    "station_id" BIGINT NOT NULL,

    CONSTRAINT "route_pickup_stations_pkey" PRIMARY KEY ("route_id","station_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "regions_code_key" ON "regions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "regions_name_key" ON "regions"("name");

-- CreateIndex
CREATE UNIQUE INDEX "stop_stations_code_key" ON "stop_stations"("code");

-- CreateIndex
CREATE UNIQUE INDEX "stop_stations_station_id_name_key" ON "stop_stations"("station_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "directions_code_key" ON "directions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "routes_label_key" ON "routes"("label");

-- CreateIndex
CREATE UNIQUE INDEX "routes_abbr_key" ON "routes"("abbr");

-- CreateIndex
CREATE UNIQUE INDEX "stations_name_key" ON "stations"("name");

-- CreateIndex
CREATE UNIQUE INDEX "stations_code_key" ON "stations"("code");

-- AddForeignKey
ALTER TABLE "stations" ADD CONSTRAINT "stations_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stop_stations" ADD CONSTRAINT "stop_stations_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "directions" ADD CONSTRAINT "directions_from_region_id_fkey" FOREIGN KEY ("from_region_id") REFERENCES "regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "directions" ADD CONSTRAINT "directions_to_region_id_fkey" FOREIGN KEY ("to_region_id") REFERENCES "regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "direction_via_regions" ADD CONSTRAINT "direction_via_regions_direction_id_fkey" FOREIGN KEY ("direction_id") REFERENCES "directions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "direction_via_regions" ADD CONSTRAINT "direction_via_regions_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routes" ADD CONSTRAINT "routes_direction_id_fkey" FOREIGN KEY ("direction_id") REFERENCES "directions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_from_stations" ADD CONSTRAINT "route_from_stations_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_from_stations" ADD CONSTRAINT "route_from_stations_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_to_stations" ADD CONSTRAINT "route_to_stations_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_to_stations" ADD CONSTRAINT "route_to_stations_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_pickup_stations" ADD CONSTRAINT "route_pickup_stations_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_pickup_stations" ADD CONSTRAINT "route_pickup_stations_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ===== CHECK của Plan/station-erd.mmd + Plan/route-erd.mmd (Prisma không biểu diễn được) =====
ALTER TABLE directions ADD CONSTRAINT directions_regions_chk CHECK (to_region_id <> from_region_id);
ALTER TABLE routes ADD CONSTRAINT routes_abbr_chk CHECK (abbr IS NULL OR abbr ~ '^[A-Z0-9-]+$');
