# Báo cáo audit backend ↔ frontend ↔ ERD — 2026-10-27

> Đối chiếu toàn bộ `src/backend` và `src/frontend` với nhau và với các ERD trong `Plan/`. Chỉ đọc code, không sửa backend.
> Số dòng đúng tại nhánh `Linh`, commit `6f2a87f` cộng các thay đổi chưa commit ngày 27/10 (phạm vi gán trạm/khu vực, `isRootAdmin` xét `role.id = 0`).
> Mỗi phát hiện ghi rõ **[FE]** = frontend, **[BE]** = backend, **[DB]** = migration/schema, **[HT]** = hạ tầng (Docker, Nginx), **[ERD]** = tài liệu.

## 0. Tóm tắt

| Mức | Số phát hiện | Thuộc |
|---|---|---|
| Cao | 4 | BE (3), BE + HT (1) |
| Trung bình | 10 | BE (6), FE (2), DB (1), HT (1) |
| Thấp | 9 | FE (3), BE (3), DB (1), ERD (2) |

Việc nên làm trước: **B1** (HR không lưu được loại nhân viên), **B3** (ai cũng khoá được đăng nhập của người khác), **B2** (một tài khoản một phiên), **F1** (thông báo lỗi bị thay sai).

Phần đã khớp hoàn toàn (không cần làm gì): đường dẫn API (50/50), quyền từng trang ↔ quyền từng API, tên trường dữ liệu gửi và nhận, quy tắc ERD Nhân sự b, c, e, g, l, p, quy tắc trạm của Tuyến, quy tắc xoá/khôi phục của Thiết lập vận tải, cột DB so với ERD (trừ bảng chưa làm).

## 1. Phạm vi và giới hạn

Đã kiểm:
- Mọi route backend (7 module) với mọi lời gọi API của frontend: đường dẫn, phương thức, quyền.
- Tên trường trả về và gửi lên của mọi entity; các body PATCH một phần.
- Thông báo lỗi và mã lỗi hai bên dùng.
- Quy tắc nghiệp vụ trong `ERD_NhanSu_PhanQuyen.mmd` (ai sửa ai, phạm vi, tài khoản, đăng nhập, phiên, mật khẩu, mã nhân viên), `station-erd.mmd`, `route-erd.mmd`, `ERD_ThietLapVanTai_v2.mmd`.
- Bảng và cột trong `schema.prisma` so với ERD (bằng script), các CHECK / trigger / chỉ mục trong migration.
- Cấu hình `docker-compose.yml`, `nginx.conf`, cookie, CORS/CSRF, SQL thô, file `.env`, chỗ chèn HTML.

Chưa kiểm (không có nghĩa là không có lỗi):
- Không chạy backend thật và không chạy test của backend; không thử tấn công thực tế.
- Các module chưa làm (vé, chuyến, phơi xe, giá tuyến, kết ca) — chưa có code để kiểm.
- Năm lỗi F1–F5 của báo cáo `AUDIT_FRONTEND_2026-10-25.md` không kiểm lại ở đây.

Kết quả kiểm tra tự động phía frontend (27/10): `npm run check` pass (typecheck, lint, 152 unit test), Playwright 52/52 pass.

## 2. Kết quả từng phần

### Phần 1 — Đăng nhập và phiên

Đã đúng: guard mặc định từ chối (route không gắn quyền → 403); mật khẩu băm argon2; token phiên chỉ lưu bản băm; cookie `httpOnly`, `SameSite=Lax`; mỗi lần dùng phiên kiểm lại thu hồi, hết hạn, khoá tài khoản, trạng thái nhân viên; đổi mật khẩu thu hồi các phiên khác; `must_change_password` chặn mọi API trừ đổi mật khẩu, frontend chuyển đúng trang; phiên giả của dev chỉ chạy khi `import.meta.env.DEV`.

Phát hiện: **B2, B3, B4, B5, B7, F3** (xem mục 3).

### Phần 2 — Tài khoản

Đã đúng: tạo tài khoản kiểm nhân viên tồn tại, chưa có tài khoản, không tự tạo cho mình, nhóm được bảo vệ chỉ admin gốc; khoá bắt buộc lý do và thu hồi phiên; đổi tên / đặt lại mật khẩu thu hồi phiên; quy tắc tên đăng nhập `^[a-z0-9._-]{3,32}$` hai bên giống nhau.

Phát hiện: **F2, B8, F5**, và B4 (nút Mở khoá nhập sai).

### Phần 3 — Loại nhân viên (Cấu hình nhân sự)

Đã đúng: tên không trùng (không phân biệt hoa thường); mã sinh từ tên, không đổi; danh sách quyền được phép cấp chỉ có ở loại nhóm HR và không chứa quyền bảo vệ; bỏ cờ bằng lái bị chặn khi còn xe gán tài xế thuộc loại.

Phát hiện: **B1** (nghiêm trọng nhất của báo cáo).

### Phần 4 — Nhân viên

Đã đúng: không tự sửa mình; hồ sơ nhóm HR chỉ admin gốc; trần ủy quyền khi đổi loại; phạm vi trạm/khu vực (backend `assertScope`, frontend đã khoá lựa chọn từ 27/10); lý do bắt buộc giống nhau hai bên; bằng lái bắt buộc theo loại; ngày nghỉ việc; mã `NV00001` từ sequence; lịch sử trạm, khu vực, loại, trạng thái ghi trong một giao dịch; chuyển trạng thái khoá thu hồi phiên.

Phát hiện: **B6, B10, B11**.

### Phần 5 — Trạm xe và Tuyến xe

Đã đúng: mọi trường và quy tắc khớp (trạm đi ≥ 1, đúng 1 trạm đến, trạm nhận thêm nằm trên lộ trình, mã tuyến `^[A-Z0-9-]+$`, xoá bị chặn khi còn dùng và trả lý do, tắt tỉnh bị chặn khi còn trạm bật — frontend hiện đúng câu của backend).

Phát hiện: **B9**.

### Phần 6 — Thiết lập vận tải (Ghế, Sơ đồ, Loại xe, Xe)

Đã đúng: CHECK của ERD có đủ trong migration (số cột 2 hoặc 3, loại xe tuyến chở khách bắt buộc sơ đồ, chở khách hoặc chở hàng); xoá mềm và khôi phục; trùng tên so `lower(name)` đúng như chỉ mục; tài xế/phụ xe mặc định kiểm cả ở API và trigger.

Phát hiện: **F4**, **B12**.

### Phần 7 — Nhật ký thao tác và Thống kê nhân sự

Đã đúng: tham số lọc và phân trang (`from, to, q, category, entity, event_type, limit, offset`) khớp; backend giới hạn tối đa 200 dòng; thống kê trả 501 và frontend hiện "Chức năng chưa sẵn sàng".

Phát hiện: **B13**, và DB2 (chưa có job xoá nhật ký quá 12 tháng).

### Phần 8 — Mã lỗi và thông báo

Đã đúng: mã frontend dùng (`INVALID_CREDENTIALS`, `ACCOUNT_INACTIVE`, `INVALID_CURRENT_PASSWORD`, `WEAK_PASSWORD`, 409 kèm câu của backend) đều có ở backend.

Phát hiện: **F1, F3**.

### Phần 9 — Cơ sở dữ liệu so với ERD; bảo mật hạ tầng

Đã đúng: mọi bảng và cột của ERD đều có trong DB (khác nhau chỉ ở tên khoá chính: ERD `region_id`, DB `id`); SQL thô đều dùng tham số; `.env` không bị commit; không có `dangerouslySetInnerHTML`/`eval` ở frontend.

Phát hiện: **DB1, DB2, H1**, và B3.

## 3. Danh sách phát hiện và cách sửa

### B1 — [Cao][BE] HR không lưu được loại nhân viên thường
- **Hiện trạng:** ERD quy tắc d, n: HR có `manage_hr` thêm, sửa, ngừng dùng loại thường, quyền thêm vào phải trong trần. Frontend làm đúng (`StaffConfigPage.tsx:195-196`, có e2e). Backend `employee-types.ts` gọi `assertRoot` ở `create` và `update` → HR bấm Lưu nhận 403.
- **Sửa (BE):** bỏ `assertRoot`, thay bằng: nếu không phải admin gốc thì (1) loại hiện tại và loại sau khi lưu đều không chứa quyền `protects_holder`; (2) không đổi `grantable_permissions`; (3) `assertCeiling(ctx, minus(keys, wasKeys))` cho quyền thêm vào; bỏ bớt quyền thì tự do. Ngừng dùng / dùng lại loại thường cũng cho HR.
- **FE:** không cần sửa.

### B2 — [Cao][BE] Chưa có "một tài khoản một phiên"
- **Hiện trạng:** ERD: đăng nhập thành công thì thu hồi mọi phiên còn sống (`new_login`), có chỉ mục duy nhất `user_sessions(user_id) WHERE revoked_at IS NULL`. `auth.ts` hàm `login` chỉ tạo phiên mới.
- **Sửa (BE):** trong giao dịch đăng nhập, trước khi tạo phiên: `userSession.updateMany({ where: { user_id, revoked_at: null }, data: { revoked_at: now, revoke_reason: 'new_login' } })`; thêm migration tạo chỉ mục duy nhất trên.
- **FE:** không cần sửa (máy cũ nhận 401 và về trang đăng nhập).

### B3 — [Cao][BE + HT] Sai IP người dùng → ai cũng khoá được đăng nhập của người khác
- **Hiện trạng:** `main.ts` đặt `trust proxy = 'loopback'`, nhưng Docker chạy Nginx ở container riêng (`web`), không phải loopback. Backend bỏ qua `X-Forwarded-For`, nên `req.ip` luôn là IP container Nginx. Hậu quả: (1) nhật ký mọi người cùng một IP; (2) giới hạn đăng nhập tính theo `ip|username` thành chỉ theo `username` → ai gõ sai 5 lần tên của người khác là người đó không đăng nhập được 15 phút.
- **Sửa (BE):** `app.set('trust proxy', 'loopback, uniquelocal')` (tin mạng nội bộ Docker) hoặc khai đúng dải mạng của compose. **(HT)** `nginx.conf` dùng `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` và thêm `X-Real-IP $remote_addr`.

### B4 — [Cao][BE, sau đó FE] Khoá do nhập sai mật khẩu chưa theo ERD
- **Hiện trạng:** ERD: 5 lần sai trong 15 phút → tài khoản bị khoá (áp cả admin gốc), có nút "Mở khoá nhập sai". Backend chỉ đếm trong bộ nhớ (`rate-limit.ts`): mất khi khởi động lại, chạy 2 bản API thì gấp đôi số lần, không gắn với tài khoản, không có API mở khoá.
- **Sửa (BE):** đếm `login_failed` từ `activity_logs` theo `user_id` trong cửa sổ 15 phút, tính từ lần `login_unlock` gần nhất; trả `ACCOUNT_INACTIVE` kèm lý do; thêm `POST /admin/users/:id/unlock-login` (quyền `manage_accounts`, nhóm bảo vệ chỉ admin gốc). Trả thêm cờ `failed_login_locked` trong `GET /admin/users`.
- **FE (sau khi BE có API):** thêm mục "Mở khoá nhập sai" ở menu dòng tài khoản, hiện trạng thái "Khoá do nhập sai".

### B5 — [TB][BE] Chưa có hết phiên khi không hoạt động (60 phút)
- **Hiện trạng:** ERD `idle_timeout_minutes = 60`. Guard chỉ kiểm hạn tuyệt đối 12 giờ.
- **Sửa (BE):** trong `AuthGuard`, nếu `now - last_seen_at > 60 phút` thì thu hồi phiên (`idle_timeout`, `revoked_at = last_seen_at`) và trả 401.

### B6 — [TB][BE + FE] Hai người sửa cùng hồ sơ: người lưu sau ghi đè người trước
- **Hiện trạng:** backend không kiểm phiên bản bản ghi. Form Sửa hồ sơ (`EmployeeModal`) gửi lại toàn bộ trường đọc lúc mở form. Các thao tác nhanh (Đổi trạng thái, Ngừng dùng loại) đã đọc lại bản mới trước khi lưu (e2e `concurrent-edit`), nhưng form Sửa đầy đủ thì chưa.
- **Sửa (BE):** nhận `expected_updated_at` (hoặc header `If-Match`), khác `updated_at` hiện tại thì trả 409 `STALE` "Hồ sơ vừa được người khác sửa, tải lại rồi sửa tiếp". Áp cho nhân viên, loại nhân viên, tài khoản, xe, tuyến.
- **Sửa (FE):** gửi kèm `updated_at` đọc được; trong lúc chờ BE thì chỉ gửi các trường đã đổi.

### B7 — [TB][BE] Chính sách mật khẩu hai nơi khác nhau
- **Hiện trạng:** tự đổi mật khẩu (`rules.ts passwordError`): 8–128 ký tự, phải có chữ và số, không kiểm trùng tên đăng nhập. Người khác đặt (`hr-rules.ts accountPasswordError`): ≥ 8, không trùng tên, không cần chữ và số. ERD: ≥ 8, không trùng tên.
- **Sửa (BE):** dùng một hàm cho cả hai, theo ERD (nếu muốn bắt có chữ và số thì ghi vào ERD và áp cả hai). **FE:** cập nhật `entities/account/model/validation.ts` theo cùng quy tắc và ghi quy tắc ngay dưới ô mật khẩu ở trang Đổi mật khẩu.

### B8 — [TB][BE] Đổi tên đăng nhập dùng lại được tên cũ của người khác
- **Hiện trạng:** ERD: không cho tên từng thuộc tài khoản khác. `users.ts` chỉ so với tên đang dùng.
- **Sửa (BE):** trước khi đổi, tra `activity_logs` (`event_type = 'username_change'`, `detail.old = tên mới`, `entity_id ≠ tài khoản này`); có thì 409 `USERNAME_EXISTS`.

### B9 — [TB][BE + ERD] Tuyến lưu loại xe bằng tên chữ
- **Hiện trạng:** `routes.vehicle_type` là chuỗi tên (ERD cũng ghi varchar). Đổi tên hoặc xoá loại xe thì tuyến vẫn giữ tên cũ; xoá loại xe chỉ kiểm xe đang dùng, không kiểm tuyến.
- **Sửa:** đổi ERD và DB sang `vehicle_type_id` (khoá ngoại tới `vehicle_types`). Nếu chưa đổi được: chặn đổi tên / xoá loại xe đang được tuyến dùng (409 `IN_USE`).

### B10 — [TB][BE] Người chỉ có quyền Trạm xe xem được toàn bộ thông tin cá nhân nhân viên
- **Hiện trạng:** `GET /admin/employees` cho cả `manage_stations` (màn Trạm cần biết trạm nào có nhân viên), trả đủ SĐT, email, địa chỉ, bằng lái.
- **Sửa (BE):** thêm API rút gọn cho màn Trạm (chỉ `station_ids`, `region_keys`, số lượng), bỏ `manage_stations` khỏi `EMPLOYEE_READ`. **FE:** `StationsPage` đổi sang API mới.

### B11 — [Thấp][BE] Gán được khu vực chưa có trạm nào đang bật
- **Hiện trạng:** `assertScope` không có trạm để kiểm nên cho qua; khi khu vực có trạm mới, người được gán tự thấy trạm đó dù HR chưa từng có quyền với nó. Frontend không hiện khu vực rỗng nên chỉ xảy ra khi gọi thẳng API.
- **Sửa (BE):** người thao tác không phải admin gốc thì từ chối gán khu vực mới không có trạm bật.

### B12 — [Thấp][BE] Phụ xe nhận theo mã loại `helper` (tạm)
- **Hiện trạng:** tài xế = loại có bằng lái; phụ xe = loại có mã `helper` (chỉ loại "Phụ xe" của dữ liệu khởi tạo). Loại phụ xe tạo mới sẽ có mã khác (vd `phu_xe_2`) và không chọn được. Đã ghi chú "ponytail" trong code.
- **Sửa:** chốt tiêu chí khi làm module xếp xe (M06), ví dụ thêm cờ trên loại nhân viên.

### B13 — [Thấp][BE] Tìm kiếm nhật ký coi `_` và `%` là ký tự đại diện
- **Hiện trạng:** `contains + mode: 'insensitive'` sinh `ILIKE`. Gõ `nv_01` khớp cả `nv001`.
- **Sửa (BE):** escape `_`, `%`, `\` trước khi tìm.

### F1 — [TB][FE] Thông báo lỗi 403 / 404 của backend bị thay bằng câu chung
- **Hiện trạng:** `shared/api/apiError.ts:59-60`: mọi 403 thành "Bạn không có quyền thực hiện thao tác này.", mọi 404 thành "Chức năng chưa sẵn sàng: máy chủ chưa cung cấp API này.". Người dùng không thấy lý do cụ thể backend gửi (vd "Bạn chỉ được gán trạm nằm trong phạm vi xem của chính mình.", "Bạn không được phép cấp quyền: …"); bản ghi vừa bị người khác xoá cũng hiện là "chưa sẵn sàng".
- **Sửa (FE):** 403 và 404 có `serverMessage` thì hiện `serverMessage`; chỉ 404 không có câu của backend mới coi là "chưa sẵn sàng". **BE (tuỳ chọn):** route không tồn tại trả mã riêng `ROUTE_NOT_FOUND` để frontend phân biệt chắc chắn.

### F2 — [TB][FE] Trang Tài khoản: admin gốc thấy nút Sửa ở dòng admin gốc và ở tài khoản của chính mình
- **Hiện trạng:** `AccountsPage.tsx:151-152` `lockedReason` trả `null` ngay khi người xem là admin gốc, nên dòng admin gốc (kể cả của mình) có nút Sửa. ERD: dòng admin gốc chỉ đọc; backend `assertManageable` từ chối tài khoản gốc và chính mình → bấm Lưu nhận 403.
- **Sửa (FE):** trong `lockedReason`, kiểm `a.id === meId` → "Tài khoản của bạn" và `isRoot(a)` → "Quản trị gốc" **trước** dòng `if (root) return null`.

### F3 — [Thấp][FE] Thông báo đăng nhập mất chi tiết
- **Hiện trạng:** `ACCOUNT_INACTIVE` gồm 2 nguyên nhân (khoá thủ công / trạng thái nhân viên), frontend luôn nói "Tài khoản này đang bị khóa. Liên hệ quản trị viên". (Đổi mật khẩu `WEAK_PASSWORD` đã dùng câu của backend từ trước — không phải lỗi.)
- **Sửa (FE):** với `ACCOUNT_INACTIVE` hiện `serverMessage` của backend.

### F4 — [Thấp][FE] Ghế xe bắt buộc mô tả, ERD cho để trống
- **Hiện trạng:** `entities/transport/model/validation.ts:14` bắt nhập mô tả; ERD ThietLapVanTai v2 ghi `description` của `seat_codes` cho NULL.
- **Sửa (FE):** bỏ bắt buộc (hoặc sửa ERD nếu chủ muốn bắt buộc).

### F5 — [Thấp][FE] Điều kiện tạo tài khoản hai bên khác nhau một chút
- **Hiện trạng:** frontend chỉ liệt kê nhân viên trạng thái `working`; backend cho mọi trạng thái không khoá đăng nhập (vd trạng thái "Tạm ngưng" nếu sau này đổi thành không khoá).
- **Sửa (FE):** lọc theo `!locksAccount` của trạng thái cho khớp backend.

### DB1 — [TB][DB] Thiếu các ràng buộc ở tầng DB mà ERD yêu cầu
Hiện chỉ API kiểm, sửa thẳng DB (script, công cụ quản trị) sẽ lọt:
- T3: chặn đổi `users.is_root`, `users.employee_id`.
- T4: chặn xoá `users` (hiện `user_sessions` còn `ON DELETE CASCADE`).
- T5: luôn còn ít nhất một admin gốc đang hoạt động.
- Cấm sửa `employee_code`; gán mã bằng trigger `BEFORE INSERT` thay vì ở API.
- Có trạm gán lẻ thì đúng một trạm chính (hiện chỉ bảo đảm tối đa một).
- T1: loại có `requires_license` thì nhân viên phải có hạng và hạn bằng lái.
- Bảng lịch sử chỉ được thêm, không sửa/xoá.

**Sửa:** một migration thêm các trigger trên. Mức ưu tiên thấp hơn các mục Cao vì API đã kiểm.

### DB2 — [Thấp][DB] Bảng / tác vụ chưa có
- `app_settings` (tham số đăng nhập, nhật ký) chưa có: các số đang cố định trong code / biến môi trường.
- Chưa có job xoá nhật ký quá `log_retention_months` (12 tháng).
- `route_price` chưa có (module giá chưa làm — bình thường).

### H1 — [TB][HT] Cấu hình chạy chỉ hợp cho máy dev
- `nginx.conf` chưa có header bảo mật: `X-Frame-Options: DENY` (hoặc CSP `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`.
- `docker-compose.yml`: `COOKIE_SECURE=false`; cổng API `8080` và DB `5433` (mật khẩu `huenghia`) mở ra ngoài máy.
- **Sửa (HT):** thêm header; khi lên production dùng HTTPS, `COOKIE_SECURE=true`, không mở cổng 8080 và 5433, đổi mật khẩu DB qua biến môi trường.

### D1 — [Thấp][ERD] Tài liệu đã cũ hoặc mâu thuẫn
- `ERD_NhanSu_PhanQuyen.mmd:41-42` ghi frontend chưa làm phần HR sửa loại thường trong trần — frontend đã làm.
- `ERD_ThietLapVanTai_v2.mmd` còn bảng `employees` có `kind`, `is_active` (đã bỏ ở ERD Nhân sự v3.1).
- ERD Nhân sự tự mâu thuẫn: mục ĐỔI USERNAME nói tài khoản admin gốc "chỉ admin gốc đổi", mục ADMIN GỐC nói dòng admin gốc chỉ đọc. Backend đang làm theo "chỉ đọc". Cần chủ chốt một cách.

### D2 — [Thấp][ERD] Điểm chờ chủ quyết định
- HR có nên chỉ xem nhân viên trong phạm vi trạm của mình không? ERD quy tắc g chỉ nói về việc **gán**; hiện HR xem được mọi nhân viên.

## 4. Tiến độ (cập nhật 2026-10-27, chưa commit)

Đã sửa phía frontend — `npm run check` pass (154 unit test), Playwright 52/52 pass:
- **F1** `shared/api/apiError.ts`: 403 / 404 có câu của backend thì hiện nguyên câu; 404 không có câu hoặc mã `ROUTE_NOT_FOUND` mới là "chưa sẵn sàng". Test mới `shared/api/apiError.test.ts`.
- **F2** `pages/admin-accounts/ui/AccountsPage.tsx` (`lockedReason`): dòng của chính mình và dòng admin gốc chỉ đọc, kể cả khi người xem là admin gốc.
- **F3** `features/auth-by-username/model/useLoginByUsername.ts`: `ACCOUNT_INACTIVE` hiện câu backend.
- **F4** `entities/transport/model/validation.ts`, `pages/admin-vehicle-seats/ui/VehicleSeatsPage.tsx`: mô tả ghế không bắt buộc.
- **F5** `AccountsPage.tsx` (`canOpenAccount`) + `features/edit-account/ui/AccountModal.tsx`: nhân viên tạo được tài khoản = trạng thái không khoá đăng nhập (chưa tải được danh mục trạng thái thì chỉ `working`).

Còn lại: mọi mục BE, DB, HT, ERD; phần FE của B4 (nút Mở khoá nhập sai), B6 (gửi `updated_at`), B7, B10 chờ backend.

## 5. Lộ trình đề xuất

1. **BE:** B1, B3, B2 — sửa nhỏ, ảnh hưởng lớn.
2. **FE:** F1, F2, F3 — chỉ sửa frontend, có thể làm ngay.
3. **BE:** B4, B5, B7, B8 — hoàn thiện đăng nhập / tài khoản theo ERD; sau đó **FE** thêm nút Mở khoá nhập sai.
4. **BE + FE:** B6 (chống ghi đè), B10 (thu hẹp dữ liệu nhân viên cho màn Trạm).
5. **DB / HT / ERD:** DB1, H1 trước khi lên production; B9, D1, D2 khi chủ chốt.
