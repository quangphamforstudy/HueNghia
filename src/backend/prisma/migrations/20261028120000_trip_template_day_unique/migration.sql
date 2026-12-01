-- Một phơi mẫu chỉ sinh MỘT phơi mỗi ngày. Trước đây chỉ app kiểm (TripsService.generate), nên hai lần bấm "Tạo phơi hàng loạt" cùng lúc tạo phơi trùng.
CREATE UNIQUE INDEX trips_template_day_uidx ON trips (template_id, trip_date) WHERE template_id IS NOT NULL;
