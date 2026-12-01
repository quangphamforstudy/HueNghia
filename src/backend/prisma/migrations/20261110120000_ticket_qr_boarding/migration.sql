-- QR tờ vé + quét xác nhận khách lên xe (ERD_DatVe B31, B36, C13 mục 5). Theo GHẾ (dòng trip_seats, kể cả dòng phụ nối tuyến), như qr_text.
ALTER TABLE trip_seats ADD COLUMN boarded_at timestamptz, ADD COLUMN boarded_by uuid REFERENCES users(user_id);
ALTER TABLE trip_seats ADD CONSTRAINT trip_seats_boarded_chk CHECK ((boarded_at IS NULL) = (boarded_by IS NULL) AND (boarded_at IS NULL OR ticket_id IS NOT NULL));

-- Ghế đổi chủ / trống (hủy, chuyển, tách vé, gán lại) thì bỏ dấu "đã lên xe": boarded_* thuộc về vé đang ngồi.
CREATE OR REPLACE FUNCTION trip_seats_clear_boarded() RETURNS trigger AS $$
BEGIN
  IF NEW.ticket_id IS DISTINCT FROM OLD.ticket_id THEN NEW.boarded_at := NULL; NEW.boarded_by := NULL; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trip_seats_clear_boarded BEFORE UPDATE OF ticket_id ON trip_seats FOR EACH ROW EXECUTE FUNCTION trip_seats_clear_boarded();

-- Khóa quyền mới: KHÔNG gán mặc định cho loại nhân viên nào (HR cấp); admin gốc luôn có.
INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('scan_boarding', 'ticket_seat', 'Quét QR xác nhận khách lên xe', 'Chỉ tài xế / phụ xe của phơi (hoặc admin gốc) quét được', false, 30),
  ('undo_boarding', 'ticket_seat', 'Hoàn tác khách đã lên xe', NULL, false, 31)
ON CONFLICT (key) DO NOTHING;
