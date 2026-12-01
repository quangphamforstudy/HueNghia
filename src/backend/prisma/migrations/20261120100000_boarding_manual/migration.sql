-- C18: nhân viên bán vé xác nhận "đã lên xe" thủ công (khách không quét được QR). boarded_manual = true: xác nhận tay; false: quét QR.
ALTER TABLE trip_seats ADD COLUMN boarded_manual boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION trip_seats_clear_boarded() RETURNS trigger AS $$
BEGIN
  IF NEW.ticket_id IS DISTINCT FROM OLD.ticket_id THEN NEW.boarded_at := NULL; NEW.boarded_by := NULL; NEW.boarded_manual := false; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
