-- Bỏ màn "Ghế xe" (seat_codes): mã ghế + tầng thuộc về từng sơ đồ (layout_seats.floor), mã ghế là chữ tự do trong một sơ đồ.
ALTER TABLE "layout_seats" ADD COLUMN "floor" SMALLINT;
UPDATE "layout_seats" l SET "floor" = c."floor" FROM "seat_codes" c WHERE c."code" = l."seat_code";
ALTER TABLE "layout_seats" ALTER COLUMN "floor" SET NOT NULL;
ALTER TABLE "layout_seats" ADD CONSTRAINT "layout_seats_floor_chk" CHECK ("floor" IN (1, 2));
ALTER TABLE "layout_seats" DROP CONSTRAINT "layout_seats_seat_code_fkey";

-- Ghế tầng 2 chỉ có trong sơ đồ 2 tầng: đọc tầng của chính dòng ghế.
CREATE OR REPLACE FUNCTION layout_seats_floor_check() RETURNS trigger AS $$
BEGIN
  IF NEW.floor = 2 AND NOT (SELECT is_double_deck FROM seat_layouts WHERE id = NEW.layout_id) THEN
    RAISE EXCEPTION 'Ghế tầng 2 chỉ có trong sơ đồ 2 tầng (%).', NEW.seat_code USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TABLE "seat_codes";

-- Bỏ quyền manage_vehicle_seats khỏi loại nhân viên đang có và khỏi danh mục quyền.
DELETE FROM "employee_type_permissions" WHERE "permission_key" = 'manage_vehicle_seats';
DELETE FROM "employee_type_grantable_permissions" WHERE "permission_key" = 'manage_vehicle_seats';
DELETE FROM "permissions" WHERE "key" = 'manage_vehicle_seats';
