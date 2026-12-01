-- hr_v31 xóa transship_assign khỏi danh mục quyền và migration trung chuyển không thêm lại → DB dựng bằng migrate (không seed)
-- không có khóa "Chỉ định xe rước" để tick nên không gán được tài xế. Thêm lại đúng khóa này; seed.ts đã có sẵn.
INSERT INTO permissions (key, group_key, label, description, protects_holder, sort_order) VALUES
  ('transship_assign', 'ticket_seat', 'Chỉ định xe rước', NULL, false, 7)
ON CONFLICT (key) DO NOTHING;
