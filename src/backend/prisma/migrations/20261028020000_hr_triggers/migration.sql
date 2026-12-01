-- Trigger của Plan/ERD_NhanSu_PhanQuyen.mmd còn thiếu ở DB (trước đây chỉ có ở tầng API). Là lớp phòng thủ thứ hai: API vẫn kiểm trước và báo lỗi tiếng Việt.
-- Mã lỗi 23514 (check_violation). Không đổi dữ liệu đang có: trigger chỉ chạy ở lần ghi kế tiếp.

-- T1 (employees): loại nhân viên có requires_license thì bắt buộc hạng + hạn bằng lái. Chạy khi thêm, hoặc khi sửa loại / bằng / hạn bằng.
CREATE FUNCTION employees_license_check() RETURNS trigger AS $$
BEGIN
  IF (SELECT requires_license FROM employee_types WHERE id = NEW.employee_type_id)
     AND (NEW.license IS NULL OR btrim(NEW.license) = '' OR NEW.license_expiry IS NULL) THEN
    RAISE EXCEPTION 'Loại nhân viên này bắt buộc hạng và hạn bằng lái.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER employees_license_trg BEFORE INSERT OR UPDATE OF employee_type_id, license, license_expiry ON employees
  FOR EACH ROW EXECUTE FUNCTION employees_license_check();

-- T3 (users): is_root và employee_id không bao giờ đổi sau khi tạo.
-- ponytail: phần "username chỉ đổi khi app.acting_user có quyền" chưa làm ở DB (API users.ts đã kiểm quyền); thêm khi API chuyển sang SET LOCAL app.acting_user.
CREATE FUNCTION users_immutable_check() RETURNS trigger AS $$
BEGIN
  IF NEW.is_root IS DISTINCT FROM OLD.is_root OR NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN
    RAISE EXCEPTION 'Không được đổi is_root / employee_id của tài khoản.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER users_immutable_trg BEFORE UPDATE OF is_root, employee_id ON users
  FOR EACH ROW EXECUTE FUNCTION users_immutable_check();

-- T4 (users): không xoá tài khoản, chỉ khoá.
CREATE FUNCTION users_no_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Không được xóa tài khoản, hãy khóa tài khoản.' USING ERRCODE = '23514';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER users_no_delete_trg BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION users_no_delete();

-- T5 (users): luôn còn ít nhất một admin gốc đang hoạt động (chặn khoá / xoá admin gốc cuối cùng).
CREATE FUNCTION users_last_root_check() RETURNS trigger AS $$
BEGIN
  IF OLD.is_root AND (TG_OP = 'DELETE' OR NOT NEW.is_active)
     AND NOT EXISTS (SELECT 1 FROM users WHERE is_root AND is_active AND user_id <> OLD.user_id) THEN
    RAISE EXCEPTION 'Phải còn ít nhất một admin gốc đang hoạt động.' USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER users_last_root_trg BEFORE UPDATE OF is_active OR DELETE ON users FOR EACH ROW EXECUTE FUNCTION users_last_root_check();

-- T6: mã loại nhân viên / mã trạng thái làm việc không đổi sau khi tạo.
CREATE FUNCTION code_immutable_check() RETURNS trigger AS $$
BEGIN
  IF NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'Không được đổi mã (code) sau khi tạo.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER employee_types_code_trg BEFORE UPDATE OF code ON employee_types FOR EACH ROW EXECUTE FUNCTION code_immutable_check();
CREATE TRIGGER employment_statuses_code_trg BEFORE UPDATE OF code ON employment_statuses FOR EACH ROW EXECUTE FUNCTION code_immutable_check();
