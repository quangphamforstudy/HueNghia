-- Trung chuyển / Rước liền (Plan/ERD_Trungchuyen). Hai khóa quyền mới của ERD: view_transship, print_transship_list.
INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('view_transship', 'ticket_seat', 'Xem màn Trung chuyển', 'Vào và xem màn Trung chuyển, ghi ghi chú Phòng vé; các quyền trung chuyển và Bán vé đều bao gồm quyền này', false, 5),
  ('print_transship_list', 'ticket_seat', 'In rước (in danh sách rước)', NULL, false, 8)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE "pickup_requests" (
    "pickup_request_id" BIGSERIAL NOT NULL,
    "customer_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "phone_extra" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ticket_count" INTEGER NOT NULL DEFAULT 1,
    "from_station_id" BIGINT,
    "to_station_id" BIGINT,
    "pickup_address" TEXT,
    "dropoff_address" TEXT,
    "note" TEXT,
    "ticket_id" BIGINT,
    "station_id" BIGINT,
    "created_by" UUID,
    "pickup_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pickup_requests_pkey" PRIMARY KEY ("pickup_request_id")
);
CREATE UNIQUE INDEX "pickup_requests_ticket_id_key" ON "pickup_requests"("ticket_id");
CREATE INDEX "pickup_requests_pickup_date_idx" ON "pickup_requests"("pickup_date");
CREATE INDEX "pickup_requests_phone_idx" ON "pickup_requests"("phone");
ALTER TABLE "pickup_requests" ADD CONSTRAINT "pickup_requests_from_fkey" FOREIGN KEY ("from_station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pickup_requests" ADD CONSTRAINT "pickup_requests_to_fkey" FOREIGN KEY ("to_station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pickup_requests" ADD CONSTRAINT "pickup_requests_ticket_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pickup_requests" ADD CONSTRAINT "pickup_requests_station_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pickup_requests" ADD CONSTRAINT "pickup_requests_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE pickup_requests ADD CONSTRAINT pickup_requests_count_chk CHECK (ticket_count >= 1);
ALTER TABLE pickup_requests ADD CONSTRAINT pickup_requests_stations_chk CHECK (from_station_id IS NULL OR to_station_id IS NULL OR from_station_id <> to_station_id);

CREATE TABLE "shuttle_assignments" (
    "assignment_id" BIGSERIAL NOT NULL,
    "ticket_id" BIGINT,
    "pickup_request_id" BIGINT,
    "leg" TEXT NOT NULL,
    "driver_id" BIGINT,
    "vehicle_id" BIGINT,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "ticket_printed_at" TIMESTAMPTZ,
    "driver_note" TEXT,
    "office_note" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID NOT NULL,
    CONSTRAINT "shuttle_assignments_pkey" PRIMARY KEY ("assignment_id")
);
CREATE UNIQUE INDEX shuttle_assignments_ticket_leg_uq ON shuttle_assignments (ticket_id, leg) WHERE ticket_id IS NOT NULL;
CREATE UNIQUE INDEX shuttle_assignments_pickup_leg_uq ON shuttle_assignments (pickup_request_id, leg) WHERE pickup_request_id IS NOT NULL;
ALTER TABLE "shuttle_assignments" ADD CONSTRAINT "shuttle_assignments_ticket_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shuttle_assignments" ADD CONSTRAINT "shuttle_assignments_pickup_fkey" FOREIGN KEY ("pickup_request_id") REFERENCES "pickup_requests"("pickup_request_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shuttle_assignments" ADD CONSTRAINT "shuttle_assignments_driver_fkey" FOREIGN KEY ("driver_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "shuttle_assignments" ADD CONSTRAINT "shuttle_assignments_vehicle_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "shuttle_assignments" ADD CONSTRAINT "shuttle_assignments_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE shuttle_assignments ADD CONSTRAINT shuttle_assignments_target_chk CHECK (num_nonnulls(ticket_id, pickup_request_id) = 1);
ALTER TABLE shuttle_assignments ADD CONSTRAINT shuttle_assignments_leg_chk CHECK (leg IN ('pickup', 'dropoff'));
ALTER TABLE shuttle_assignments ADD CONSTRAINT shuttle_assignments_dropoff_chk CHECK (leg = 'pickup' OR pickup_request_id IS NULL);
ALTER TABLE shuttle_assignments ADD CONSTRAINT shuttle_assignments_status_chk CHECK (status IN ('waiting', 'enroute', 'done'));
ALTER TABLE shuttle_assignments ADD CONSTRAINT shuttle_assignments_done_driver_chk CHECK (status <> 'done' OR driver_id IS NOT NULL);
ALTER TABLE shuttle_assignments ADD CONSTRAINT shuttle_assignments_enroute_chk CHECK (status <> 'enroute' OR (leg = 'pickup' AND driver_id IS NOT NULL));

CREATE TABLE "pickup_print_batches" (
    "print_batch_id" BIGSERIAL NOT NULL,
    "print_date" DATE NOT NULL,
    "printed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "label_time" TEXT NOT NULL,
    "station_id" BIGINT,
    "created_by" UUID,
    "dismissed_at" TIMESTAMPTZ,
    "dismissed_by" UUID,
    CONSTRAINT "pickup_print_batches_pkey" PRIMARY KEY ("print_batch_id")
);
ALTER TABLE "pickup_print_batches" ADD CONSTRAINT "pickup_print_batches_station_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pickup_print_batches" ADD CONSTRAINT "pickup_print_batches_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pickup_print_batches" ADD CONSTRAINT "pickup_print_batches_dismissed_by_fkey" FOREIGN KEY ("dismissed_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE pickup_print_batches ADD CONSTRAINT pickup_print_batches_label_chk CHECK (label_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

CREATE TABLE "shuttle_notices" (
    "notice_id" BIGSERIAL NOT NULL,
    "pickup_request_id" BIGINT,
    "ticket_id" BIGINT,
    "leg" TEXT NOT NULL,
    "phone" TEXT,
    "note_snapshot" TEXT NOT NULL,
    "station_id" BIGINT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shuttle_notices_pkey" PRIMARY KEY ("notice_id")
);
ALTER TABLE "shuttle_notices" ADD CONSTRAINT "shuttle_notices_pickup_fkey" FOREIGN KEY ("pickup_request_id") REFERENCES "pickup_requests"("pickup_request_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shuttle_notices" ADD CONSTRAINT "shuttle_notices_ticket_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shuttle_notices" ADD CONSTRAINT "shuttle_notices_station_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "shuttle_notices" ADD CONSTRAINT "shuttle_notices_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE shuttle_notices ADD CONSTRAINT shuttle_notices_target_chk CHECK (num_nonnulls(ticket_id, pickup_request_id) = 1);
ALTER TABLE shuttle_notices ADD CONSTRAINT shuttle_notices_leg_chk CHECK (leg IN ('pickup', 'dropoff'));

CREATE TABLE "shuttle_notice_dismissals" (
    "notice_id" BIGINT NOT NULL,
    "user_id" UUID NOT NULL,
    "dismissed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shuttle_notice_dismissals_pkey" PRIMARY KEY ("notice_id", "user_id")
);
ALTER TABLE "shuttle_notice_dismissals" ADD CONSTRAINT "shuttle_notice_dismissals_notice_fkey" FOREIGN KEY ("notice_id") REFERENCES "shuttle_notices"("notice_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shuttle_notice_dismissals" ADD CONSTRAINT "shuttle_notice_dismissals_user_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "shuttle_driver_vehicles" (
    "driver_id" BIGINT NOT NULL,
    "vehicle_id" BIGINT NOT NULL,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shuttle_driver_vehicles_pkey" PRIMARY KEY ("driver_id")
);
ALTER TABLE "shuttle_driver_vehicles" ADD CONSTRAINT "shuttle_driver_vehicles_driver_fkey" FOREIGN KEY ("driver_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shuttle_driver_vehicles" ADD CONSTRAINT "shuttle_driver_vehicles_vehicle_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shuttle_driver_vehicles" ADD CONSTRAINT "shuttle_driver_vehicles_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
