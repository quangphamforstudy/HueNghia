-- C7: thứ tự trạm nhận khách của phơi / phơi mẫu: seq 1, 2, 3… duy nhất trong một phơi.
-- Dữ liệu cũ: xếp lại theo seq hiện có, hòa thì theo stations.sort_order rồi station_id.
UPDATE trip_pickup_stations p SET seq = x.n
FROM (
  SELECT tp.trip_id, tp.station_id, row_number() OVER (PARTITION BY tp.trip_id ORDER BY tp.seq, s.sort_order, tp.station_id) AS n
  FROM trip_pickup_stations tp JOIN stations s ON s.id = tp.station_id
) x
WHERE p.trip_id = x.trip_id AND p.station_id = x.station_id;
ALTER TABLE trip_pickup_stations ADD CONSTRAINT trip_pickup_stations_trip_seq_key UNIQUE (trip_id, seq);
