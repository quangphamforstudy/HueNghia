-- Tạo phơi hàng loạt: phơi đã HỦY không còn chiếm chỗ (phơi mẫu, ngày). Trước đây chỉ mục duy nhất tính cả phơi hủy nên hủy phơi rồi tạo lại cùng ngày bị bỏ qua.
DROP INDEX IF EXISTS trips_template_day_uidx;
CREATE UNIQUE INDEX trips_template_day_uidx ON trips (template_id, trip_date) WHERE template_id IS NOT NULL AND status <> 'cancelled';
