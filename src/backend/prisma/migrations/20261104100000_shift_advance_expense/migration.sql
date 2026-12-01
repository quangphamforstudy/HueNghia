-- Tiền ứng đã đưa tự thành dòng chi "Ứng xe" khi kết ca (mỗi phơi một dòng, shift_closing_expenses.trip_id có giá trị).
-- expense_amount = chi tay + chi Ứng xe (vẫn khớp tổng các dòng chi). advance_given_amount vẫn = tổng dòng tiền ứng (trigger cũ).
-- Phần Ứng xe nằm trong expense_amount nên payable cộng lại advance_expense_amount để không trừ hai lần; bản cũ có advance_expense_amount = 0 nên số cũ không đổi.
ALTER TABLE shift_closing_expenses ADD COLUMN trip_id BIGINT REFERENCES trip_manifests (trip_id);
ALTER TABLE shift_closings ADD COLUMN advance_expense_amount BIGINT NOT NULL DEFAULT 0 CHECK (advance_expense_amount >= 0);
ALTER TABLE shift_closings DROP CONSTRAINT shift_closings_payable_chk;
ALTER TABLE shift_closings ADD CONSTRAINT shift_closings_payable_chk CHECK (is_legacy OR payable_amount = cash_amount + transfer_amount - expense_amount - advance_given_amount + advance_returned_amount + advance_expense_amount);

CREATE OR REPLACE FUNCTION shift_closings_sum_trg() RETURNS trigger AS $$
DECLARE st RECORD; pay RECORD; tk RECORD; ex BIGINT; ex_adv BIGINT; ad RECORD;
BEGIN
  IF NEW.is_legacy THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(sold_ticket_count), 0) AS sold, COALESCE(sum(cash_amount), 0) AS cash, COALESCE(sum(transfer_amount), 0) AS transfer INTO st FROM shift_closing_stations WHERE shift_closing_id = NEW.id;
  IF st.cash <> NEW.cash_amount OR st.transfer <> NEW.transfer_amount OR st.sold <> NEW.sold_ticket_count THEN
    RAISE EXCEPTION 'Kết ca: tổng theo trạm phải khớp tiền và số vé bán ở header.' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) FILTER (WHERE kind = 'sold') AS sold, count(*) FILTER (WHERE kind = 'booked') AS booked INTO tk FROM shift_closing_tickets WHERE shift_closing_id = NEW.id;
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
