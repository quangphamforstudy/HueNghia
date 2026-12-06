# Việc cần frontend làm (ghi từ phía backend)

Cập nhật 03/12/2026. Toàn bộ nội dung cũ đã được kiểm lại với code frontend và backend hiện tại rồi xóa / viết lại: mục nào frontend đã làm xong thì bỏ, mục nào còn thì giữ kèm hợp đồng API đã test. Backend không sửa code frontend. Cùng dạng với `src/frontend/BACKEND_TODO.md` (mục C28–C33).



---

# A. Việc frontend còn phải làm

## 1. Thanh toán VNPAY cho khách
**Trạng thái: Xong (frontend 2026-12-04, chưa chạy cổng VNPAY thật)** — đặt vé xong tự chuyển sang VNPAY; trang kết quả `/khach/thanh-toan/ket-qua` (nhận `?ma=` hoặc `?code=`, tự hỏi lại trong lúc chờ IPN, hỏi SĐT khi khác phiên); đếm ngược, Thanh toán lại / Hủy đơn ở màn Hoàn tất; ẩn nút khi `online_payment_enabled = false`. Phần mô tả bên dưới giữ để đối chiếu.

Hiện frontend chỉ giữ chỗ và hiện câu "Nhà xe chưa thu tiền trực tuyến…" ([ReviewStep.tsx](src/frontend/pages/customer-booking/ui/ReviewStep.tsx)). Backend đã xong và test (VNPAY v2.1.0, chưa chạy cổng thật):
1. Sau `POST /public/bookings` (trả thêm `order_code`), gọi `POST /public/payment-orders/:code/pay` → `{ checkout_url, ... }`, chuyển khách sang `checkout_url`.
2. Trang kết quả `/khach/thanh-toan/ket-qua?code=...` (backend dùng đúng đường dẫn này làm return URL, ghép từ `PUBLIC_WEB_URL`): gọi `GET /public/payment-orders/:code` (cookie phiên của khách) hoặc tra cứu bằng mã + SĐT; trạng thái `awaiting_payment | paid | expired | cancelled | needs_refund | refunded`. Khi `awaiting_payment` thì hỏi lại vài giây một lần (kết quả chính thức đến từ IPN, không tin tham số trên URL trả về).
3. Nút "Hủy đơn" (tùy chọn): `POST /public/payment-orders/:code/cancel` (409 `ORDER_CLOSED` nếu đơn đã đóng).
4. Đếm ngược theo `hold_until`; hết hạn thì báo "hết hạn giữ chỗ, đặt lại".
5. Đổi câu thông báo ở bước xem lại cho đúng thực tế sau khi có thanh toán. Hạn giữ chỗ: dùng `hold_minutes` của `GET /public/site` (cố định 15) thay cho mọi giá trị cũ.
6. Khi `GET /public/site` có `online_payment_enabled = false` thì ẩn nút thanh toán / báo đang tạm đóng.

## 2. Điểm trung chuyển = ĐIỂM DỪNG của trạm đã chọn (backend đã đổi 04/12/2026)
Trước đây `GET /public/trips/:id/shuttle-stations` trả các trạm giữa lộ trình và vé lấy địa chỉ của trạm. Nay backend trả **điểm dừng** (`stop_stations`, đang hoạt động) của đúng trạm đón / trạm trả khách đã chọn ở bước Lộ trình; chọn trung chuyển không đổi trạm và không đổi giá (`price` = giá chặng đã chọn, nên `shuttleDeltaTotal` luôn = 0). Vé lưu trạm đi / đến đã chọn, kèm `pickup_stop_id` / `dropoff_stop_id` và `pickup_address` / `dropoff_address` = tên điểm dừng. Đã test web thật (vé giữ chỗ đúng, bước xem lại hiện đúng tên điểm dừng).

Frontend đã gửi `pickup_station_id` / `dropoff_station_id` cho `shuttle-stations` (đã kiểm lại 04/12). Còn lại:
1. Đổi tên trường gửi lên `POST /public/bookings` từ `shuttle_pickup_station_id` / `shuttle_dropoff_station_id` thành `shuttle_pickup_stop_id` / `shuttle_dropoff_stop_id` (giá trị vẫn là `option.id`, nay là id điểm dừng). Tên cũ backend vẫn nhận nên chưa gấp. Đổi luôn `shuttlePickupStationId` / `shuttleDropoffStationId` trong `BookingInput` ([ReviewStep.tsx](src/frontend/pages/customer-booking/ui/ReviewStep.tsx) dòng 76-77) và mock [storefrontMock.ts](src/frontend/entities/storefront/api/mock/storefrontMock.ts) cho khớp.
2. Ô `address` của điểm dừng có thể rỗng (điểm dừng chưa nhập địa chỉ): nếu hiển thị địa chỉ thì rơi về `name`.

## 3. Chống lạm dụng: Turnstile (chỉ khi bật)
Backend bắt captcha khi phiên bị nghi ngờ (3 đơn bỏ dở trong 24 giờ hoặc IP gần chạm hạn mức) VÀ đã cấu hình `TURNSTILE_SECRET_KEY`. Khi đó `POST /public/bookings` trả 422 `CAPTCHA_REQUIRED` nếu thiếu `captcha_token`. Frontend cần widget Cloudflare Turnstile (ẩn) và gửi `captcha_token` khi gặp mã này rồi thử lại; sai token → 422. Chưa cấu hình khóa thì backend bỏ qua captcha (chỉ ghi cảnh báo).

**Thêm 04/12 (OTP):** `POST /customer/auth/otp` trả **400** `CAPTCHA_REQUIRED` (không phải 422) khi một SĐT đã xin từ 3 mã hoặc một IP từ 10 mã trong 24 giờ và đã cấu hình khóa. `requestOtp` ([customerAccountApi.ts](src/frontend/entities/customer-account/api/customerAccountApi.ts)) đã nhận `captchaToken`, nhưng frontend chưa có widget Turnstile nào (đã grep) nên cần thêm widget và gửi lại sau khi gặp mã này.

## 4. Chọn ghế đồng bộ với khách khác (tùy chọn)
Backend có `POST` / `DELETE /public/trips/:id/seat-picks` (giữ ghế tạm trong lúc khách đang chọn, theo chặng) và luồng SSE công khai `GET /public/trips/:id/events` (sự kiện `change` khi sơ đồ ghế đổi). Frontend chưa dùng: hiện chỉ tải ghế một lần nên ghế vừa bị khách khác lấy chỉ lộ ra khi đặt (`SEAT_TAKEN`).

## 5. Admin: màn Đơn thanh toán online
**Trạng thái: Xong (frontend 2026-12-04)** — màn `/admin/quan-ly-van-tai/don-online` (khóa `view_online_orders`), danh sách lọc + phân trang server, chi tiết đơn / giao dịch / hoàn tiền / IPN / nhật ký gọi cổng; thẻ ghế phòng vé gắn nhãn "Chờ TT online" và khóa sửa / hủy / chuyển (`online_pending`).
- `GET /admin/online-orders` (lọc + header `X-Total-Count`) và `GET /admin/online-orders/:id` (đơn, giao dịch, hoàn tiền, nhật ký IPN). Cần quyền mới `view_online_orders` (đã có trong seed; gán cho loại nhân viên cần xem).
- Chi tiết đơn trả thêm `pickup_name`, `shuttle_pickup_name`, `shuttle_dropoff_name`, `dropoff_name` để hiển thị.

## 6. Admin: ô nhập còn thiếu cho trang khách
**Trạng thái: Xong (frontend 2026-12-04)** — ô Tiện nghi ở màn Loại xe (`amenities`), ô Thời lượng chạy (`duration_min`) ở form phơi và phơi mẫu.
- **Tiện nghi loại xe:** `/admin/vehicle-types` đã nhận và trả `amenities` (mảng chữ, tối đa 20 mục × 50 ký tự); chưa có ô nhập ở màn Loại xe. Trang khách ẩn dòng tiện nghi khi mảng rỗng.
- **Thời lượng chuyến:** API phơi đã nhận / trả `duration_min` (1–7200 phút, hoặc `null`); chưa có ô "Thời lượng (phút)" ở form phơi. Trang khách ẩn giờ đến khi `null`.


## 8. Danh sách nhân viên / tài khoản / trạm: dùng bộ lọc phía backend (backend xong 01/12, đã test)
Màn Nhân viên đã phân trang; còn **tải cả danh sách rồi lọc ở trình duyệt** khi bật Loại / Trạng thái / Trạm / Khu vực, ở trang Tài khoản và trang Trạm xe. Backend đã có (tham số cho `GET /admin/employees`): `employee_type_id`, `status_code`, `station_id`, `region_key`, `unassigned=1`, `without_account=1`, `ids=1,2,3`, kèm `limit` (tối đa 500), `offset`, `q`, header `X-Total-Count`. `GET /admin/users` kèm `employee_code`, `employee_full_name`, `employee_type_id`, `employee_status_code`. `GET /admin/stations/staff-counts` trả `{ station_id, working_count }`. Dùng chúng thay cho tải toàn bộ.


## 10. Chất lượng trang khách (đo trên Vite dev, nên đo lại bản build)
Meta description, preload phông và `aria-label` logo đã sửa ở frontend. Còn lại:
- Đo lại CLS trên bản build (lần đo trên Vite dev là 0,49; ngưỡng tốt < 0,1) xem preload phông + chỗ trống footer / header đã đủ chưa.
- Console vẫn có một request 401 từ `/auth/session` trên trang công khai: `SessionBootstrap` luôn gọi `restoreSession` kể cả ở `/khach`. Vô hại nhưng gây nhiễu; có thể bỏ gọi ở khu khách, gọi khi vào Admin.

## 11. Tài khoản khách và Zalo (backend xong 04/12/2026, đã test)
Đã kiểm code frontend: phần `/customer/*` và `zalo_status` phía khách đã có. Còn thiếu (danh sách khách, khóa/mở/đặt lại, đổi SĐT đã có):
1. [SessionBootstrap.tsx](src/frontend/app/providers/SessionBootstrap.tsx) dòng 23 chỉ bỏ qua 401 của đường dẫn `/customer/`. Backend nay trả 401 `LOGIN_REQUIRED` ở `POST /public/bookings`, `POST /public/payment-orders`, `POST /public/payment-orders/:code/pay|cancel` khi khách chưa đăng nhập, nên nhân viên đang mở phiên ở cùng trình duyệt sẽ bị đăng xuất. Cần bỏ qua cả `/public/`.
2. Admin, chi tiết đơn online (`GET /admin/online-orders/:id`): trả thêm `customer_id`, `zalo_status` (`none|pending|sent|failed`) và `zalo_messages[]` (chỉ tin vé, không có OTP; mỗi phần tử `id`, `status`, `resend`, `attempts`, `error_code`, `error_text`, `sent_at`, `created_at`). Thêm nút gửi lại: `POST /admin/online-orders/:id/resend-zalo` (204; cần cả `view_online_orders` và `manage_customer_accounts`; 409 `ORDER_NOT_PAID`; 429 `RATE_LIMITED`). Chưa có trong frontend (đã grep `zalo` ở entity admin).
