-- Khóa vì lâu không đăng nhập: mốc tính lại khi admin mở khóa.
ALTER TABLE users ADD COLUMN reactivated_at TIMESTAMPTZ;
