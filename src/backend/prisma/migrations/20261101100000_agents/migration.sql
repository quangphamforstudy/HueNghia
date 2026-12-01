-- ERD_DaiLy (đã chốt 31/10/2026): xoá mềm đại lý, kỳ chốt thống kê, công nợ đại lý (nộp tiền + điều chỉnh).

-- ---------- agents: xoá mềm + dấu vết (A1, A2) ----------
ALTER TABLE "agents" ADD COLUMN "deactivated_at" TIMESTAMPTZ, ADD COLUMN "deactivated_by" UUID, ADD COLUMN "created_by" UUID,
  ADD COLUMN "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(), ADD COLUMN "updated_by" UUID;
ALTER TABLE "agents" ADD CONSTRAINT "agents_deactivated_by_fkey" FOREIGN KEY ("deactivated_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agents" ADD CONSTRAINT "agents_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agents" ADD CONSTRAINT "agents_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE agents ADD CONSTRAINT agents_deactivated_chk CHECK (active OR deactivated_at IS NOT NULL);
-- Tên chỉ phải duy nhất trong các đại lý ĐANG HOẠT ĐỘNG (không phân biệt hoa thường, bỏ khoảng trắng đầu / cuối); tên đại lý đã ngừng dùng lại được.
DROP INDEX "agents_name_key";
CREATE UNIQUE INDEX agents_name_active_uk ON agents (lower(btrim(name::text))) WHERE active;
CREATE INDEX tickets_agent_trip_idx ON tickets (agent_id, trip_id) WHERE agent_id IS NOT NULL;

-- ---------- kỳ chốt ----------
CREATE TABLE "agent_periods" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "date_from" DATE NOT NULL,
    "date_to" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "closed_at" TIMESTAMPTZ,
    "closed_by" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "created_by" UUID NOT NULL,
    CONSTRAINT "agent_periods_pkey" PRIMARY KEY ("id")
);
ALTER TABLE agent_periods ADD CONSTRAINT agent_periods_chk CHECK (date_to >= date_from AND status IN ('open', 'closed') AND (status = 'open' OR (closed_at IS NOT NULL AND closed_by IS NOT NULL)));
-- Hai kỳ ĐÃ CHỐT không được chồng ngày (A6).
ALTER TABLE agent_periods ADD CONSTRAINT agent_periods_no_overlap EXCLUDE USING gist (daterange(date_from, date_to, '[]') WITH &&) WHERE (status = 'closed');
ALTER TABLE "agent_periods" ADD CONSTRAINT "agent_periods_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_periods" ADD CONSTRAINT "agent_periods_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "agent_summaries" (
    "id" BIGSERIAL NOT NULL,
    "period_id" BIGINT NOT NULL,
    "agent_id" BIGINT NOT NULL,
    "agent_name" TEXT NOT NULL,
    "trip_count" INTEGER NOT NULL,
    "seat_count" INTEGER NOT NULL,
    "revenue_amount" INTEGER NOT NULL,
    "commission_amount" INTEGER NOT NULL,
    CONSTRAINT "agent_summaries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "agent_summaries_period_agent_key" ON "agent_summaries"("period_id", "agent_id");
ALTER TABLE "agent_summaries" ADD CONSTRAINT "agent_summaries_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "agent_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_summaries" ADD CONSTRAINT "agent_summaries_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "agent_summary_trips" (
    "id" BIGSERIAL NOT NULL,
    "summary_id" BIGINT NOT NULL,
    "trip_id" BIGINT NOT NULL,
    "seat_count" INTEGER NOT NULL,
    "revenue_amount" INTEGER NOT NULL,
    "commission_amount" INTEGER NOT NULL,
    CONSTRAINT "agent_summary_trips_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "agent_summary_trips_summary_trip_key" ON "agent_summary_trips"("summary_id", "trip_id");
ALTER TABLE "agent_summary_trips" ADD CONSTRAINT "agent_summary_trips_summary_id_fkey" FOREIGN KEY ("summary_id") REFERENCES "agent_summaries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_summary_trips" ADD CONSTRAINT "agent_summary_trips_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- công nợ ----------
CREATE TABLE "agent_debts" (
    "id" BIGSERIAL NOT NULL,
    "agent_id" BIGINT NOT NULL,
    "summary_id" BIGINT,
    "category" TEXT NOT NULL,
    "amount_due" INTEGER NOT NULL,
    "due_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'open',
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "created_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "agent_debts_pkey" PRIMARY KEY ("id")
);
ALTER TABLE agent_debts ADD CONSTRAINT agent_debts_chk CHECK (amount_due > 0 AND status IN ('open', 'settled', 'cancelled'));
-- Mỗi dòng tổng hợp chỉ có MỘT khoản nợ còn hiệu lực (hủy rồi thì tạo lại được).
CREATE UNIQUE INDEX agent_debts_summary_uk ON agent_debts (summary_id) WHERE summary_id IS NOT NULL AND status <> 'cancelled';
CREATE INDEX agent_debts_agent_status_idx ON agent_debts (agent_id, status);
ALTER TABLE "agent_debts" ADD CONSTRAINT "agent_debts_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agent_debts" ADD CONSTRAINT "agent_debts_summary_id_fkey" FOREIGN KEY ("summary_id") REFERENCES "agent_summaries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_debts" ADD CONSTRAINT "agent_debts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "agent_debt_payments" (
    "id" BIGSERIAL NOT NULL,
    "debt_id" BIGINT NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "paid_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "created_by" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ,
    "voided_by" UUID,
    "void_reason" TEXT,
    CONSTRAINT "agent_debt_payments_pkey" PRIMARY KEY ("id")
);
ALTER TABLE agent_debt_payments ADD CONSTRAINT agent_debt_payments_chk CHECK (amount > 0 AND method IN ('Tiền mặt', 'Chuyển khoản')
  AND (voided_at IS NULL OR (voided_by IS NOT NULL AND btrim(coalesce(void_reason, '')) <> '')));
CREATE INDEX agent_debt_payments_idx ON agent_debt_payments (debt_id, paid_at);
ALTER TABLE "agent_debt_payments" ADD CONSTRAINT "agent_debt_payments_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "agent_debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_debt_payments" ADD CONSTRAINT "agent_debt_payments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agent_debt_payments" ADD CONSTRAINT "agent_debt_payments_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "agent_debt_adjustments" (
    "id" BIGSERIAL NOT NULL,
    "debt_id" BIGINT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "created_by" UUID NOT NULL,
    CONSTRAINT "agent_debt_adjustments_pkey" PRIMARY KEY ("id")
);
ALTER TABLE agent_debt_adjustments ADD CONSTRAINT agent_debt_adjustments_chk CHECK (amount <> 0 AND btrim(reason) <> '');
CREATE INDEX agent_debt_adjustments_idx ON agent_debt_adjustments (debt_id);
ALTER TABLE "agent_debt_adjustments" ADD CONSTRAINT "agent_debt_adjustments_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "agent_debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_debt_adjustments" ADD CONSTRAINT "agent_debt_adjustments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Dòng nộp / điều chỉnh chỉ thêm: không sửa, không xóa (hủy nộp nhầm bằng voided_*; điều chỉnh sai thì thêm dòng ngược dấu). Cho phép UPDATE riêng các cột voided_* của dòng nộp.
CREATE FUNCTION agent_debt_append_only_trg() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Dòng % chỉ được thêm, không xóa.', TG_TABLE_NAME; END IF;
  IF TG_TABLE_NAME = 'agent_debt_payments' AND OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL
     AND (OLD.debt_id, OLD.amount, OLD.method, OLD.paid_at, OLD.created_by) IS NOT DISTINCT FROM (NEW.debt_id, NEW.amount, NEW.method, NEW.paid_at, NEW.created_by) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Dòng % chỉ được thêm, không sửa.', TG_TABLE_NAME;
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER agent_debt_payments_append_only BEFORE UPDATE OR DELETE ON agent_debt_payments FOR EACH ROW EXECUTE FUNCTION agent_debt_append_only_trg();
CREATE TRIGGER agent_debt_adjustments_append_only BEFORE UPDATE OR DELETE ON agent_debt_adjustments FOR EACH ROW EXECUTE FUNCTION agent_debt_append_only_trg();

-- ---------- view (A5, A7) ----------
-- Thống kê SỐNG theo (đại lý x phơi): chỉ vé ĐÃ BÁN (C10), loại phơi mẫu / phơi hủy; ngày lọc = ngày thực tế phơi chạy. Hoa hồng làm tròn từng vé (A3).
CREATE VIEW v_agent_trip_stats AS
SELECT t.agent_id, t.trip_id, COALESCE(m.trip_date, tr.trip_date) AS trip_date, tr.departure_time, rt.label AS route_name, v.plate,
       sum(vt.seat_count)::int AS seat_count, sum(vt.total_amount)::int AS revenue_amount,
       sum(round(vt.total_amount * COALESCE(t.agent_commission_rate, 0) / 100))::int AS commission_amount
FROM tickets t
JOIN v_ticket vt ON vt.ticket_id = t.id
JOIN trips tr ON tr.id = t.trip_id AND NOT tr.is_template AND tr.status <> 'cancelled'
LEFT JOIN trip_manifests m ON m.trip_id = tr.id
LEFT JOIN routes rt ON rt.id = tr.route_id
LEFT JOIN vehicles v ON v.id = tr.vehicle_id
WHERE t.agent_id IS NOT NULL AND t.status = 'sold'
GROUP BY t.agent_id, t.trip_id, COALESCE(m.trip_date, tr.trip_date), tr.departure_time, rt.label, v.plate;

CREATE VIEW v_agent_debt AS
SELECT d.id AS debt_id, d.amount_due,
       COALESCE(a.adj, 0)::int AS adjusted_amount, (d.amount_due + COALESCE(a.adj, 0))::int AS due_now,
       COALESCE(p.paid, 0)::int AS paid_amount, (d.amount_due + COALESCE(a.adj, 0) - COALESCE(p.paid, 0))::int AS remaining_amount
FROM agent_debts d
LEFT JOIN LATERAL (SELECT sum(amount) AS adj FROM agent_debt_adjustments WHERE debt_id = d.id) a ON true
LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM agent_debt_payments WHERE debt_id = d.id AND voided_at IS NULL) p ON true;
