# Huệ Nghĩa — Backend (NestJS + Prisma + PostgreSQL)

API Nhân sự & phân quyền (loại nhân viên, nhân viên, tài khoản — ERD v3.1 `Plan/ERD_NhanSu_PhanQuyen.mmd`), Mạng lưới tuyến (tỉnh, trạm, điểm dừng, hướng, tuyến) và Thiết lập vận tải. Tiền tố `/api`.

## Chạy nhanh bằng Docker (khuyên dùng)

Từ thư mục gốc repo (không cần tạo `.env` cho backend):

```
docker compose up -d --build
docker compose exec -e SEED_ADMIN_PASSWORD=ChangeMe123 api npx tsx prisma/seed.ts   # chỉ lần đầu
```

API chạy ở http://localhost:8080/api, Postgres ở cổng 5433. Đăng nhập `admin` / mật khẩu đặt ở trên; lần đầu bị bắt đổi mật khẩu.

## Chạy backend trực tiếp (để sửa code)

```
docker compose up -d db       # chỉ Postgres (chạy ở thư mục gốc repo)
cd src/backend
cp .env.example .env          # file .env bị gitignore, mỗi máy tự tạo
npm install
npx prisma migrate deploy     # tạo bảng + CHECK / trigger (nằm trong các file migration)
npm run db:seed               # quyền, vai trò, 8 dãy mã, tài khoản admin (SEED_ADMIN_*)
npm run dev                   # http://localhost:8080/api
```

### Seed tối thiểu cho môi trường mới

Để chỉ khởi tạo danh mục quyền/trạng thái và admin gốc, không tạo loại nhân viên hoặc dữ liệu nghiệp vụ mẫu, đặt `SEED_MINIMAL=1` khi chạy seed. Ví dụ trong PowerShell:

```
$env:SEED_MINIMAL = "1"
npm run db:seed
Remove-Item Env:SEED_MINIMAL
```

`SEED_ADMIN_PASSWORD` vẫn bắt buộc nếu chưa có admin gốc; tài khoản mới sẽ bị buộc đổi mật khẩu ở lần đăng nhập đầu tiên. Chế độ này không ghi đè mật khẩu admin đã tồn tại. Không dùng mật khẩu mặc định mẫu trong môi trường công khai.

## Nối với frontend

File `src/frontend/.env` cũng bị gitignore nên **mỗi máy phải tự tạo**, nếu không frontend gọi `/api` sẽ nhận 404 và không đăng nhập được:

```
cd src/frontend
cp .env.example .env
# mở .env, bỏ dấu # ở dòng:  VITE_API_PROXY_TARGET=http://localhost:8080
npm install
npm run dev                   # http://localhost:5173
```

Không cần sửa code frontend. Khi triển khai thật, web và `/api` cùng một domain (qua Nginx) nên không dùng proxy này.

## Kiểm thử

- `npm test` — kiểm tra nhanh các quy tắc nghiệp vụ.
- `npm run test:transport` — quét API Thiết lập vận tải (162 kiểm tra, chạy lại được trên DB đã có dữ liệu). Cần backend đang chạy bằng `npm run build && node dist/main.js` (không chạy `tsx src/main.ts` vì thiếu metadata decorator cho DI); đặt `API=http://localhost:<cổng>/api` nếu không dùng 8080.
- `npm run test:hr` — quét API Nhân sự (loại nhân viên, nhân viên, tài khoản, phân quyền, ai-sửa-ai, đồng thời; 224 kiểm tra). Test tạo nhân viên / tài khoản / loại mà API không xoá được, nên chạy trên **DB test** nhân bản từ DB dev: `docker compose exec db psql -U huenghia -d postgres -c "CREATE DATABASE huenghia_test TEMPLATE huenghia"`, chạy API với `DATABASE_URL` trỏ vào đó, đặt `API=http://localhost:<cổng>/api`.
- `npm run test:network` — quét API Mạng lưới tuyến (193 kiểm tra, tự dọn dữ liệu tạo ra).
- `npm run test:ticket-admin` — quét cài đặt đặt vé + Admin > Danh sách vé / Khách hàng / dòng thời gian vé (62 kiểm tra; cùng cách chạy với `test:booking`, tự trả cài đặt và mật khẩu demo về như ban đầu).
- `npm run test:booking` — quét API Đặt vé (`/api/booking/*`, 120 kiểm tra: đặt / sửa / bán / tách vé / nhóm / hủy / chuyển / đặt lại / ghế phụ / lịch sử / khóa sau khởi hành / giới hạn trạm). Chạy trên **DB test** nhân bản (tạo 2 phơi test rồi hủy hết vé + hủy phơi; đổi mật khẩu tài khoản demo `an.tongdai` rồi trả lại như seed). Nhân bản DB khi API đang chạy: sau `CREATE DATABASE huenghia_test`, chạy `docker compose exec db pg_dump -U huenghia huenghia | docker compose exec -T db psql -U huenghia -d huenghia_test`, rồi `DATABASE_URL=.../huenghia_test npx prisma migrate deploy`.

## Ghi chú

- Quyền: mọi route mặc định bị chặn, phải gắn `@RequirePermission` / `@Authenticated` / `@Public` (`src/common/auth.ts`).
- Đang `must_change_password` thì mọi API ngoài `/auth/*` trả 403 `PASSWORD_CHANGE_REQUIRED`.
- `/admin/hr-stats/trips` trả 501 cho đến khi có module Phơi xe / Trung chuyển (v3.0 bỏ các tab kết ca).
- Quyền của người dùng CHỈ đến từ LOẠI nhân viên (`employee_type_permissions`), tính lúc dùng; admin gốc (`users.is_root`, không có hồ sơ nhân viên) có mọi quyền. Phiên trả `user.role` = loại nhân viên (admin gốc: `code = admin`).
- Ai sửa ai (ERD a–g, `common/hr-access.ts`): không ai tự sửa / khóa chính mình; nhóm được bảo vệ (loại có quyền `protects_holder`: manage_hr, manage_accounts) chỉ admin gốc sửa; HR gán / đổi loại phải nằm trong trần `employee_type_grantable_permissions` của loại mình; trạm / khu vực gán phải nằm trong phạm vi xem của người thao tác. Hiện chỉ admin gốc thêm / sửa loại nhân viên (HR sửa loại thường trong trần: chưa làm, như frontend).
- Một lần lưu hồ sơ nhân viên = một giao dịch: hồ sơ + trạm + khu vực + lịch sử loại / trạng thái (đóng dòng cũ, mở dòng mới) + nhật ký; lý do bắt buộc khi đổi loại, trạm, khu vực hoặc sang trạng thái khác working. Nhân viên sang trạng thái khóa (tạm ngưng, nghỉ việc) thì mọi phiên của tài khoản bị thu hồi và không đăng nhập được.
- Mã nhân viên `NV00001...` lấy từ `employee_code_seq`; mã loại nhân viên sinh từ tên (`tai_xe_tuyen`). Tài xế / phụ xe mặc định của xe: tài xế = loại có `requires_license`, phụ xe = loại mã `helper` (M06 chưa chốt tiêu chí — đổi ở `VehiclesService.staff` và trigger `vehicles_staff_check`).
- Dữ liệu mẫu `npm run db:seed` (lấy từ dữ liệu giả của frontend): 27 quyền, 11 loại nhân viên, 7 nhân viên, 4 tài khoản mẫu (`ha.hr`, `an.tongdai`, `bich.phongve` đang khóa, `em.phuxe` tạm ngưng; mật khẩu `SEED_DEMO_PASSWORD`, mặc định `Demo12345`), mạng lưới tuyến, thiết lập vận tải. `SEED_DEMO=0` chỉ bỏ dữ liệu mẫu nhân sự; `SEED_MINIMAL=1` chỉ tạo danh mục quyền/trạng thái và admin gốc.
- Chưa làm theo ERD (frontend chưa có giao diện): tham số `app_settings`, một tài khoản một phiên (đăng nhập mới đá phiên cũ), khóa nhập sai theo `auth_events` (đang dùng giới hạn trong bộ nhớ), mở khóa nhập sai, API lịch sử loại / trạng thái / trạm.
- Mạng lưới tuyến (`src/modules/network.ts`, `/api/admin/{regions,stations,stop-stations,directions,routes}`): quyền `manage_stations` (tỉnh, trạm, điểm dừng) và `manage_routes` (hướng, tuyến); GET nhận một trong hai. Xoá bị chặn bằng 409 `IN_USE` (kể cả khi còn nhân viên làm việc / phạm vi xem). `GET /stations` (trạm đang bật + tỉnh) dùng cho form nhân viên.
- Đặt vé (`src/modules/booking.ts`, `/api/booking/*`, Plan/ERD_DatVe giai đoạn 1): mọi ghi là MỘT giao dịch gồm vé + ghế (`trip_seats.ticket_id`) + sổ tiền `ticket_payments` (chỉ thêm) + nhật ký + bản chụp `ticket_history` (chỉ thêm). Quy tắc thuần ở `common/booking-rules.ts`; CHECK / trigger (khóa sau khởi hành B12, đường chuyển trạng thái B2, nhóm B27, sổ tiền B23, lịch sử chỉ thêm B33) / view (`v_ticket`, `v_customer_history`, `v_ticket_timeline`, `v_agent_commission`) / `fn_purge_ticket_history()` nằm trong migration `*_booking`. Khóa quyền chỉ bắt buộc khi cài đặt `app_settings.ticket_permission_enforced = 'true'` (mặc định tắt, HR cấp quyền xong mới bật, B16); `edit_after_departure` (và admin gốc) được miễn khóa sau khởi hành bất kể cờ. Admin gốc ghi dưới trạm hệ thống `Admin` (`stations.is_system`, ẩn khỏi Mạng lưới). 4 quyền mới (`view_tickets`, `view_customers`, `view_ticket_history`, `edit_after_departure`) do `db:seed` thêm vào danh mục, KHÔNG gán cho loại nhân viên nào. `db:seed` cũng seed 2 đại lý và 9 vé mẫu (lấy từ dữ liệu giả của frontend, mỗi vé có 1 dòng lịch sử `migrated`). API phía Admin (CHƯA có giao diện frontend; JSON snake_case): `GET|PATCH /api/admin/ticket-settings` (chỉ admin gốc; `{ require_phone, require_name, permission_enforced, history_retention_years }`, PATCH một phần, giữ lịch sử ≥ 3 năm, bật `permission_enforced` bị 409 `NO_TICKET_PERMISSION` khi chưa loại nhân viên nào có book/sell_ticket); `GET /api/admin/tickets?q&status(active|all|hold|sold|cancelled|transferred)&trip_id&date_from&date_to&guest_type&agent_id&station_id&staff_id&customer_id&page&page_size` → `{ items, total }` (khóa `view_tickets`; mỗi vé kèm số tiền `v_ticket`, phơi, người đặt / bán, trạm, hoa hồng đại lý); `GET /api/admin/tickets/:id/timeline` (khóa `view_ticket_history`; mọi phiên bản theo `version_no`, kèm `changed_fields`, người / trạm thao tác, khoản tiền hoặc ghế hủy gây ra); `GET /api/admin/customers?q&page&page_size` và `GET /api/admin/customers/:id` (khóa `view_customers`; số vé / chuyến / ghế, lần đầu / cuối, tuyến hay đi dựng từ vé còn hiệu lực). Phạm vi: người không phải admin gốc chỉ thấy vé có `selling_station_id` thuộc trạm xem được (`is_self` / `view_all_stations` chưa mô hình hoá). Bộ hẹn giờ trong API (`ticket-settings.ts`) gọi `fn_purge_ticket_history()` mỗi ngày 03:00 giờ VN (tắt bằng `TICKET_PURGE_DISABLED=1`). Chưa làm: giao diện cho các API trên; giai đoạn 2 Trung chuyển (chờ ERD).
- Thiết lập vận tải (`src/modules/transport.ts`, 16 API dưới `/api/admin/{seat-codes,seat-layouts,vehicle-types,vehicles}`): quyền `manage_vehicle_seats|seat_layouts|vehicle_types|vehicles` (GET nhận một trong bốn). Xoá bị chặn bằng 409 `IN_USE`; CHECK/trigger/view `v_vehicle_seats` nằm trong migration `*_transport`. Chạy `npm run db:seed` để thêm 4 quyền mới.

## Thanh toán online (C32)

Biến môi trường:

- `VNPAY_SANDBOX_TMN_CODE`, `VNPAY_SANDBOX_HASH_SECRET`, `VNPAY_PRODUCTION_*`: khóa cổng, đọc theo `secret_ref` của `payment_providers`.
- `ONLINE_PAYMENT_ENV`: `sandbox` hoặc `production`.
- `PUBLIC_API_URL`, `PUBLIC_WEB_URL`: địa chỉ cho IPN / return URL và trang kết quả của khách.
- `TURNSTILE_SECRET_KEY`: bỏ trống thì không kiểm captcha (áp cho đặt vé và xin OTP).
- Tài khoản khách / Zalo ZNS: `ZALO_ZNS_ACCESS_TOKEN`, `ZALO_ZNS_TEMPLATE_OTP` (khóa `otp`), `ZALO_ZNS_TEMPLATE_TICKET` (khóa `order_code, ticket_nos, route, depart_time, seats, pickup, link`), `ZALO_ZNS_URL` (tùy chọn). `OTP_PEPPER`: muối băm OTP. `CUSTOMER_SESSION_DAYS`: hạn phiên khách (mặc định 30). `ZALO_JOB_MS`: chu kỳ gửi tin (mặc định 15000).
- Chỉ để test (bị bỏ qua khi `NODE_ENV=production`): `ZALO_ZNS_MODE=mock`, `ZALO_MOCK_OTP`, `ZALO_MOCK_FAIL_PHONES`, `CUSTOMER_OTP_RESEND_SEC`. Chạy `npm run test:customer`.
- `ONLINE_JOBS_DISABLED`, `ONLINE_JOB_MS`: tắt / đổi chu kỳ job hết hạn và đối soát (mặc định 60000 ms, tối thiểu 1000).

Kiểm thử: `API=http://localhost:8092/api TEST_DB=huenghia_c32 npm run test:online` (chỉ chạy trên DB có tên chứa test / clean / c32).
