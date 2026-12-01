-- Đặt vé online: email khách (customers.email), tiện nghi loại xe (vehicle_types.amenities).
ALTER TABLE customers ADD COLUMN email TEXT;
ALTER TABLE vehicle_types ADD COLUMN amenities TEXT[] NOT NULL DEFAULT '{}';
