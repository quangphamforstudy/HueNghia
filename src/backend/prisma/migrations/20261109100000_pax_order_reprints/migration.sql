-- Sắp tay danh sách hành khách của phơi (pax_order) + lý do in lại vé (ticket_reprints, tối đa 2 lần / vé).
ALTER TABLE "tickets" ADD COLUMN "pax_order" INTEGER;

CREATE TABLE "ticket_reprints" (
    "id" BIGSERIAL NOT NULL,
    "ticket_id" BIGINT NOT NULL,
    "trip_id" BIGINT NOT NULL,
    "seat_codes" TEXT[],
    "reason" TEXT NOT NULL,
    "printed_by" UUID NOT NULL,
    "printed_station_id" BIGINT NOT NULL,
    "printed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_reprints_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ticket_reprints_reason_check" CHECK (length(btrim("reason")) > 0)
);

CREATE INDEX "ticket_reprints_trip_id_idx" ON "ticket_reprints"("trip_id");
CREATE INDEX "ticket_reprints_ticket_id_idx" ON "ticket_reprints"("ticket_id");

ALTER TABLE "ticket_reprints" ADD CONSTRAINT "ticket_reprints_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
