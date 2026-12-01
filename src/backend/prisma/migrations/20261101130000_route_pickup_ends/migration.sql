-- Trạm đi / đến của tuyến luôn là trạm có thể nhận: bổ sung cho các tuyến cũ còn thiếu (API từ nay tự thêm khi lưu tuyến).
INSERT INTO route_pickup_stations (route_id, station_id)
SELECT route_id, station_id FROM route_from_stations
UNION
SELECT route_id, station_id FROM route_to_stations
ON CONFLICT DO NOTHING;
