-- C24: cho đặt lại cả ghế hủy của vé ĐÃ BÁN (prev_status = 'sold'); quyền cancel_sold_ticket kiểm ở tầng API (booking.restore).
-- Vé tạo ra vẫn là vé hold MỚI, không mang tiền.
CREATE OR REPLACE FUNCTION tickets_refs_trg() RETURNS trigger AS $$
BEGIN
  IF NEW.group_ticket_id IS NOT NULL AND NEW.group_ticket_id <> NEW.id
     AND NOT EXISTS (SELECT 1 FROM tickets g WHERE g.id = NEW.group_ticket_id AND g.group_ticket_id = g.id) THEN
    RAISE EXCEPTION 'Nhóm vé phải trỏ vào vé đầu nhóm.' USING ERRCODE = '23514';
  END IF;
  IF NEW.restored_from_cancellation_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM seat_cancellations c WHERE c.id = NEW.restored_from_cancellation_id AND c.prev_status IN ('hold', 'sold')) THEN
    RAISE EXCEPTION 'Chỉ đặt lại được ghế hủy từ vé đã đặt hoặc đã bán.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
