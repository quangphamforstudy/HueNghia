-- ERD_KetCa O3(b): vé đại lý do đại lý tự thu nên không có dòng thu và KHÔNG còn nợ trong hệ thống: remaining_amount = 0.
CREATE OR REPLACE VIEW v_ticket AS
SELECT t.id AS ticket_id, t.trip_id, t.status,
       COALESCE(s.seat_count, 0) AS seat_count,
       COALESCE(s.sub_seat_count, 0) AS sub_seat_count,
       COALESCE(s.sub_seat_count, 0) > 0 AS has_sub_seat,
       t.unit_price * COALESCE(s.seat_count, 0) AS total_amount,
       COALESCE(p.deposit, 0) AS deposit_amount,
       COALESCE(p.paid, 0) AS paid_amount,
       CASE WHEN t.agent_id IS NOT NULL THEN 0 ELSE GREATEST(0, t.unit_price * COALESCE(s.seat_count, 0) - COALESCE(p.paid, 0)) END AS remaining_amount,
       GREATEST(0, COALESCE(p.paid, 0) - t.unit_price * COALESCE(s.seat_count, 0)) AS retained_amount
FROM tickets t
LEFT JOIN LATERAL (SELECT count(*)::int AS seat_count, (count(*) FILTER (WHERE floor_type = 'sub'))::int AS sub_seat_count FROM trip_seats WHERE ticket_id = t.id) s ON true
LEFT JOIN LATERAL (SELECT sum(amount) FILTER (WHERE kind = 'deposit')::int AS deposit,
                          sum(CASE WHEN kind IN ('deposit', 'payment', 'transfer_in') THEN amount ELSE -amount END)::int AS paid
                   FROM ticket_payments WHERE ticket_id = t.id) p ON true;
