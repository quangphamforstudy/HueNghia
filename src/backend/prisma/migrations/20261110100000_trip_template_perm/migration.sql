-- C4: khóa riêng cho quản lý phơi mẫu (trước đây dùng chung create_trip). Cấp lại cho MỌI loại nhân viên đang có create_trip để không ai mất quyền.
INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('manage_trip_templates', 'trip_management', 'Quản lý phơi mẫu', 'Tạo / sửa / xóa phơi mẫu và sinh phơi từ phơi mẫu; admin gốc luôn có', false, 7)
ON CONFLICT (key) DO NOTHING;
INSERT INTO employee_type_permissions (employee_type_id, permission_key)
  SELECT employee_type_id, 'manage_trip_templates' FROM employee_type_permissions WHERE permission_key = 'create_trip'
ON CONFLICT DO NOTHING;
INSERT INTO employee_type_grantable_permissions (employee_type_id, permission_key)
  SELECT employee_type_id, 'manage_trip_templates' FROM employee_type_grantable_permissions WHERE permission_key = 'create_trip'
ON CONFLICT DO NOTHING;
