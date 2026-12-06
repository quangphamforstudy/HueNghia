-- Đơn thanh toán online lưu điểm đón / trả CHÍNH của khách và điểm trung chuyển (nếu chọn).
-- Vé của đơn đi theo chặng thật (trạm trung chuyển thay trạm chính khi có); hai cặp cột này giữ lại điều khách đã chọn để hiển thị lại.
-- Đơn cũ không có thông tin này: các cột để NULL, trang đọc đơn rơi về tên trạm trên vé.
ALTER TABLE payment_orders
  ADD COLUMN pickup_station_id          BIGINT REFERENCES stations(id) ON DELETE RESTRICT,
  ADD COLUMN dropoff_station_id         BIGINT REFERENCES stations(id) ON DELETE RESTRICT,
  ADD COLUMN shuttle_pickup_station_id  BIGINT REFERENCES stations(id) ON DELETE RESTRICT,
  ADD COLUMN shuttle_dropoff_station_id BIGINT REFERENCES stations(id) ON DELETE RESTRICT;
