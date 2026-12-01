-- C22: mỗi lần bấm "In lại vé" (một lần gọi API, có thể nhiều vé) dùng chung một batch_id để màn Đặt vé gom đúng một dòng.
-- Dòng in lại cũ không có batch_id (NULL): frontend vẫn gom theo giờ in như trước.
ALTER TABLE ticket_reprints ADD COLUMN batch_id uuid;
CREATE INDEX ticket_reprints_batch_id_idx ON ticket_reprints (batch_id);
