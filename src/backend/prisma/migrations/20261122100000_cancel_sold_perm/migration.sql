-- Khóa riêng cho hủy ghế của vé ĐÃ BÁN (trước đây ai có quyền bán cũng hủy được, kể cả khi cờ ticket_permission_enforced tắt).
-- KHÔNG gán cho loại nhân viên nào: mặc định chỉ admin gốc có, HR cấp thêm qua employee_type_permissions.
INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('cancel_sold_ticket', 'ticket_seat', 'Hủy vé đã bán', 'Hủy ghế của vé đã bán (vé đặt chưa bán không cần khóa này); luôn bắt buộc, không phụ thuộc cờ kiểm quyền; admin gốc luôn có', false, 40)
ON CONFLICT (key) DO NOTHING;
