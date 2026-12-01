-- Kết ca đếm "vé" theo SỐ GHẾ: vé nhóm 4 ghế = 4 vé (trước đây mỗi dòng vé chỉ tính 1, tiền vẫn đúng).
-- shift_closing_tickets.seat_count = số ghế của vé lúc đếm; dòng cũ mặc định 1 (khớp header cũ đã lưu theo số dòng).
-- Trigger kiểm header: tổng seat_count (không còn count(*)).
ALTER TABLE shift_closing_tickets ADD COLUMN seat_count INTEGER NOT NULL DEFAULT 1 CHECK (seat_count >= 1);

CREATE OR REPLACE FUNCTION shift_closings_sum_trg() RETURNS trigger AS $$
DECLARE st RECORD; pay RECORD; tk RECORD; ex BIGINT; ex_adv BIGINT; ad RECORD;
BEGIN
  IF NEW.is_legacy THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(sold_ticket_count), 0) AS sold, COALESCE(sum(cash_amount), 0) AS cash, COALESCE(sum(transfer_amount), 0) AS transfer INTO st FROM shift_closing_stations WHERE shift_closing_id = NEW.id;
  IF st.cash <> NEW.cash_amount OR st.transfer <> NEW.transfer_amount OR st.sold <> NEW.sold_ticket_count THEN
    RAISE EXCEPTION 'Kết ca: tổng theo trạm phải khớp tiền và số vé bán ở header.' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum(seat_count) FILTER (WHERE kind = 'sold'), 0) AS sold, COALESCE(sum(seat_count) FILTER (WHERE kind = 'booked'), 0) AS booked INTO tk FROM shift_closing_tickets WHERE shift_closing_id = NEW.id;
  IF tk.sold <> NEW.sold_ticket_count OR tk.booked <> NEW.booked_ticket_count THEN
    RAISE EXCEPTION 'Kết ca: số vé bán / đặt phải khớp các dòng vé đã đếm.' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum(CASE WHEN p.method = 'Tiền mặt' THEN CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END END), 0) AS cash,
         COALESCE(sum(CASE WHEN p.method = 'Chuyển khoản' THEN CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END END), 0) AS transfer
    INTO pay FROM shift_closing_payments c JOIN ticket_payments p ON p.id = c.payment_id WHERE c.shift_closing_id = NEW.id;
  IF pay.cash <> NEW.cash_amount OR pay.transfer <> NEW.transfer_amount THEN
    RAISE EXCEPTION 'Kết ca: tiền mặt / chuyển khoản phải khớp các dòng tiền đã đếm.' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum(amount), 0), COALESCE(sum(amount) FILTER (WHERE trip_id IS NOT NULL), 0) INTO ex, ex_adv FROM shift_closing_expenses WHERE shift_closing_id = NEW.id;
  IF ex <> NEW.expense_amount THEN RAISE EXCEPTION 'Kết ca: tổng chi phải khớp các dòng chi.' USING ERRCODE = '23514'; END IF;
  IF ex_adv <> NEW.advance_expense_amount THEN RAISE EXCEPTION 'Kết ca: tiền ứng tính vào chi phải khớp các dòng chi Ứng xe.' USING ERRCODE = '23514'; END IF;
  SELECT COALESCE(sum(amount) FILTER (WHERE kind = 'given'), 0) AS given, COALESCE(sum(amount) FILTER (WHERE kind = 'returned'), 0) AS returned INTO ad FROM shift_closing_advances WHERE shift_closing_id = NEW.id;
  IF ad.given <> NEW.advance_given_amount OR ad.returned <> NEW.advance_returned_amount THEN
    RAISE EXCEPTION 'Kết ca: tiền ứng phải khớp các dòng tiền ứng.' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
