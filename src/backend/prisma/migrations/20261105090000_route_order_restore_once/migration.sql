-- Thứ tự đi của trạm nhận thêm (Lộ trình A -> B -> C): cột seq, giá trị cũ = theo mã trạm tăng dần.
ALTER TABLE route_pickup_stations ADD COLUMN seq integer NOT NULL DEFAULT 0;
ALTER TABLE trip_pickup_stations ADD COLUMN seq integer NOT NULL DEFAULT 0;
UPDATE route_pickup_stations r SET seq = x.n FROM (SELECT route_id, station_id, row_number() OVER (PARTITION BY route_id ORDER BY station_id) AS n FROM route_pickup_stations) x WHERE r.route_id = x.route_id AND r.station_id = x.station_id;
UPDATE trip_pickup_stations r SET seq = x.n FROM (SELECT trip_id, station_id, row_number() OVER (PARTITION BY trip_id ORDER BY station_id) AS n FROM trip_pickup_stations) x WHERE r.trip_id = x.trip_id AND r.station_id = x.station_id;

-- Mỗi dòng hủy chỉ đặt lại MỘT lần: chốt ở app (booking.restore khóa dòng seat_cancellations + 409 ALREADY_RESTORED).
-- KHÔNG tạo UNIQUE INDEX: dữ liệu cũ đã có dòng hủy được đặt lại nhiều lần (luật cũ, quyết định 27) nên index sẽ không tạo được.

-- Trung chuyển: điểm dừng khớp ô đón / trả (C29).
ALTER TABLE pickup_requests ADD COLUMN pickup_stop_id bigint REFERENCES stop_stations(id), ADD COLUMN dropoff_stop_id bigint REFERENCES stop_stations(id);
