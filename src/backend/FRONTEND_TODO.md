# Việc cần frontend làm (ghi từ phía backend)

Chỉ giữ những việc **frontend còn phải làm**. Việc đã xong ở cả hai phía đã được xóa khỏi file này (2026-12-01). Backend không sửa code frontend. Cùng dạng với `src/frontend/BACKEND_TODO.md`.

**Ghi chú khi chạy e2e giao diện thật:** quy tắc "một tài khoản một thiết bị" làm mỗi context trình duyệt đăng nhập lần hai bị 409, nên chạy backend e2e với biến môi trường `SINGLE_DEVICE_LOGIN=off` (chỉ để test, mặc định bật).

**Ghi chú khi thêm gọi API nền (polling):** backend KHÔNG tính các request nền sau là "người dùng thao tác" khi xét hết phiên không thao tác: `GET /booking/trips`, `GET /booking/trips/:id/seat-map`, `GET /events`, `GET /trips/:id/events`, `GET /transship/notices`, `POST /booking/trips/:id/holds`. Frontend thêm vòng tải lại ngầm nào mới thì báo backend thêm vào danh sách `isBackgroundPoll` ([common/auth.ts](src/backend/src/common/auth.ts)), nếu không tab bỏ quên sẽ tự gia hạn phiên mãi.

---

# A. Việc FE còn làm, backend đã xong (đã test API 01/12/2026)

## 1. Trang khách `/khach`: tắt dữ liệu giả, nối API thật (backend C29)
- **Đã test chạy thật** qua `/api/public/*`: tìm chuyến, chọn ghế, đặt vé (2 ghế = 2 vé cùng nhóm), tra cứu vé, trang chủ, tuyển dụng.
- **FE cần:**
  1. **Số ghế tối đa:** `GET /public/site` giờ trả thêm `max_seats` (mặc định 10, admin chỉnh được) và `hold_hours` (mặc định 24). Thay hằng `MAX_SEATS_PER_BOOKING = 6` ([entities/storefront/model/lib.ts](src/frontend/entities/storefront/model/lib.ts)) bằng `max_seats`; câu "giữ chỗ đến …" đã lấy từ `hold_until` của vé, giữ nguyên.
  2. **Mã lỗi cần xử lý:** 409 `SEAT_TAKEN` (đưa khách về chọn lại ghế), 409 `TRIP_CLOSED` (chuyến đã chạy / hủy), 422 (message tiếng Việt, hiện nguyên văn), 429 `TOO_MANY_ATTEMPTS` (đặt quá 5 lần / 15 phút theo IP hoặc SĐT; tra cứu sai quá 5 lần theo IP), 503 `UNAVAILABLE`.
  3. **`amenities`:** backend trả `[]` cho đến khi có người nhập (cột `vehicle_types.amenities`); FE ẩn dòng tiện nghi khi mảng rỗng. `duration_min` có thể `null` → ẩn giờ đến.
  4. **Hướng dài:** tìm Cần Thơ → An Giang đã ra tuyến của hướng Sài Gòn–Cần Thơ–An Giang; điểm trả chỉ là trạm đến cuối của tuyến, nên Sài Gòn → Cần Thơ ra danh sách điểm trả rỗng — FE báo "chưa có điểm trả cho tuyến này" thay vì để trống.
  5. **Tra cứu vé:** vé nhiều ghế trả `ticket_no` của vé đầu nhóm + toàn bộ `seat_codes` + tổng tiền của nhóm; vé đã hủy trả `seat_codes` từ lịch sử.
- **Hiệu năng / chất lượng (đo bằng Lighthouse + trace, chạy Vite dev):** CLS **0,49** (ngưỡng tốt < 0,1) do footer / header nhảy khi trang tải xong (đặt chiều cao tối thiểu cho vùng nội dung lúc "Đang tải trang…") và do phông Be Vietnam Pro tải muộn (preload hoặc `font-display`); LCP 1,7 giây toàn là chờ render; thiếu meta description (SEO 82); có một request 404 trong console; nhãn logo `aria-label` không khớp chữ hiển thị. Nên đo lại trên bản build production.

## 2. Admin: các màn còn thiếu cho trang khách
- **Cài đặt trang khách:** `GET` / `PUT /admin/site-settings` (quyền `manage_hr`) nhận `{ hotline, email, company_name, slogan, max_seats, hold_hours }` (mọi trường tùy chọn, `max_seats` 1–60, `hold_hours` 1–720; sai → 422). Chưa có màn nào gọi; hiện hotline / email / slogan trang khách đang trống.
- **Tiện nghi loại xe:** cột `vehicle_types.amenities` (mảng chữ) đã có ở DB nhưng API Loại xe chưa nhận / trả; cần màn nhập khi FE muốn hiện tiện nghi cho khách (báo backend mở trường này ở `POST` / `PUT /admin/vehicle-types`).
- **Thời lượng chuyến:** cột `trips.duration_min` đã có ở DB, API phơi chưa nhận / trả; cần ô "Thời lượng (phút)" ở form phơi + backend mở trường (báo lại khi làm).
- **Tuyển dụng (C30):** backend xong, quyền dùng `manage_hr` (ai có quyền nhân sự là đăng được, chủ đã chốt) nên FE giữ nguyên. Tắt dữ liệu giả, nối API thật; `content` backend lọc HTML lại khi lưu (thẻ cho phép: p, h2–h4, ul, ol, li, strong, b, em, i, u, a, br, blockquote, bảng cơ bản) nên hiển thị có thể khác đôi chút so với trình soạn thảo; ảnh chỉ nhận data URL png / jpeg / gif / webp ≤ 3 triệu ký tự; trùng mã bài → 409 `DUPLICATE_ID`.

## 3. Phiên đăng nhập: hiện thông báo đúng khi bị đăng xuất / bị khóa
- **Backend vừa sửa:** (a) không thao tác **30 phút** thì phiên hết; request nền ở đầu file không còn gia hạn phiên; (b) **quá 30 ngày không đăng nhập** thì tài khoản bị khóa (đổi bằng biến `DORMANT_LOCK_DAYS`, 0 = tắt; admin gốc miễn; admin mở khóa thì tính lại từ lúc mở); (c) một tài khoản một phiên vẫn như cũ (thiết bị khác 409 `SESSION_ACTIVE_OTHER_DEVICE`).
- **FE cần:** (1) trang Đăng nhập hiện đúng message của 403 `ACCOUNT_INACTIVE`: [errors.ts:19](src/frontend/features/auth-by-username/model/errors.ts#L19) đang dùng câu chung "Tài khoản này đang bị khóa…", cần hiện message backend ("Không đăng nhập quá 30 ngày, tài khoản tự động bị khóa.") để người dùng biết lý do; 409 `SESSION_ACTIVE_OTHER_DEVICE` đã xử lý; (2) khi API trả 401 giữa chừng (hết phiên do không thao tác) thì chuyển về Đăng nhập kèm câu "Phiên đã hết do không thao tác" thay vì để lỗi trống; (3) nếu muốn cảnh báo trước khi hết phiên, tự tính theo lần thao tác cuối (30 phút) — backend không có API đếm ngược.

## 4. Kiểm tay còn lại trên backend thật (FE đã làm, chưa kiểm hoặc chưa chạy e2e)
- **C20 Rước liền / C21 Lịch sử gộp theo nhóm:** `assignPickup` đọc `tickets[]` và in mọi vé, `mergeKey` gộp vé Rước liền, bỏ `mergeHistoryRows`; chạy e2e (chưa chạy lại). *(C22 `batch_id` đã kiểm thật 01/12: backend trả số, FE đọc đúng.)*
- **C24 Đặt lại ghế hủy của vé ĐÃ BÁN:** `POST /booking/cancellations/:id/restore` cần `cancel_sold_ticket`, thiếu → 403 "Bạn không có quyền đặt lại vé đã bán (cần cancel_sold_ticket).", thành công 201, vé mới là vé hold không mang tiền. Kiểm `startRestore` ở [BookingPage.tsx](src/frontend/pages/booking/ui/BookingPage.tsx) và toast 403.
- **Giữ xe (C25):** kiểm tay các mã 409 / 422 còn lại (`RATES_NOT_SET`, `PLATE_PARKED`, `DAYS_CHANGED`, `ALREADY_RETURNED`, 422 `NO_BAND_COVERS`); người chỉ có `manage_parking_rates` không vào được Sổ giữ xe (403).
- **Đồng bộ vé giữa thiết bị:** kiểm trên máy thật qua tên miền / tunnel của chủ xem `/api/events` có bị đệm không (DevTools → Network → events phải thấy `ping` ngay lúc nối).

## 5. Trạm đi trùng trạm đến: form Rước liền
- **Backend:** 422 "Trạm đến phải khác trạm đi." ở mọi chỗ nhập.
- **FE cần:** [pages/admin-transship/ui/Modals.tsx](src/frontend/pages/admin-transship/ui/Modals.tsx) và form nhập khách Rước liền ở màn Đặt vé: ẩn trạm đối diện khỏi ô chọn / báo ngay dưới ô Trạm đến như `BookingPanel`, thay vì đợi backend trả 422.

## 6. Danh sách nhân viên: dùng phân trang thay vì tải cả 985 dòng (backend xong 01/12)
- **Backend:** `GET /admin/employees` không đổi nếu không gửi tham số (vẫn trả hết, gần 460 KB, ~100 ms). Thêm tùy chọn: `limit` (1–500), `offset` (từ 0), `q` (lọc theo mã / tên / SĐT / tài khoản, không phân biệt hoa thường). Có `limit` hoặc `q` thì header `X-Total-Count` cho tổng số dòng khớp. Gửi `limit` ngoài 1–500 hoặc `offset` âm → 422. Với `limit=20`: 9,5 KB, ~25 ms. Hình dạng mỗi dòng giữ nguyên.
- **FE cần:** [staffApi.ts:71](src/frontend/entities/staff/api/staffApi.ts#L71) đang tải hết mỗi lần vào Nhân viên / Trạm xe. Đổi màn Nhân viên sang gọi theo trang (`limit`, `offset`, `q`) và đọc `X-Total-Count`. Màn Trạm xe chỉ cần biết trạm / tỉnh nào có nhân viên đang làm: nếu vẫn cần cả danh sách thì báo backend thêm API tổng hợp theo trạm.

