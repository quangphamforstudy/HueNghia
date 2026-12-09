# Việc frontend còn phải làm (ghi từ phía backend)

Cập nhật 09/12/2026. Đã đối chiếu từng mục với code frontend; mục nào frontend đã làm thì đã xóa. Backend không sửa code frontend.

## 1. Điểm trung chuyển = điểm dừng của trạm đã chọn
`GET /public/trips/:id/shuttle-stations` trả `stop_stations` của đúng trạm đón / trả khách đã chọn; chọn trung chuyển không đổi trạm, không đổi giá. Còn lại:
1. Đổi trường gửi lên `POST /public/bookings` từ `shuttle_pickup_station_id` / `shuttle_dropoff_station_id` sang `shuttle_pickup_stop_id` / `shuttle_dropoff_stop_id` (giá trị vẫn là `option.id`). Tên cũ backend vẫn nhận. Đổi cả `BookingInput` ([ReviewStep.tsx](../frontend/pages/customer-booking/ui/ReviewStep.tsx)), [storefrontApi.ts](../frontend/entities/storefront/api/storefrontApi.ts) và mock [storefrontMock.ts](../frontend/entities/storefront/api/mock/storefrontMock.ts).
2. `address` của điểm dừng có thể rỗng: nếu hiển thị địa chỉ thì rơi về `name`.

## 2. Turnstile (chỉ khi backend cấu hình `TURNSTILE_SECRET_KEY`)
Frontend chưa có widget Turnstile. Gửi `captcha_token` rồi thử lại khi gặp:
- `POST /public/bookings` → 422 `CAPTCHA_REQUIRED` (sai token cũng 422).
- `POST /customer/auth/otp` → **400** `CAPTCHA_REQUIRED` (`requestOtp` đã nhận `captchaToken`).

## 3. Chọn ghế đồng bộ với khách khác (tùy chọn)
Chưa dùng `POST` / `DELETE /public/trips/:id/seat-picks` và SSE `GET /public/trips/:id/events` (sự kiện `change`). Hiện ghế bị khách khác lấy chỉ lộ ra khi đặt (`SEAT_TAKEN`).

## 4. Danh sách Nhân viên / Tài khoản / Trạm: lọc phía backend
Trang Tài khoản và Trạm xe vẫn tải cả danh sách rồi lọc ở trình duyệt. Dùng tham số `GET /admin/employees`: `employee_type_id`, `status_code`, `station_id`, `region_key`, `unassigned=1`, `without_account=1`, `ids=1,2,3`, `limit` (≤ 500), `offset`, `q`; header `X-Total-Count`. `GET /admin/users` có thêm `employee_code`, `employee_full_name`, `employee_type_id`, `employee_status_code`. `GET /admin/stations/staff-counts` → `{ station_id, working_count }`.

## 5. Trang khách
- Đo lại CLS trên bản build (Vite dev đo 0,49; ngưỡng < 0,1).
- [SessionBootstrap.tsx](../frontend/app/providers/SessionBootstrap.tsx) chỉ bỏ qua 401 của `/customer/`; cần bỏ qua cả `/public/` (backend trả 401 `LOGIN_REQUIRED` ở `POST /public/bookings`, `/public/payment-orders*`), nếu không nhân viên đang mở phiên cùng trình duyệt bị đăng xuất.

## 6. Admin: đơn online
Chi tiết đơn `GET /admin/online-orders/:id` trả thêm `customer_id`, `zalo_status` (`none|pending|sent|failed`), `zalo_messages[]`. Thêm nút gửi lại `POST /admin/online-orders/:id/resend-zalo` (204; cần `view_online_orders` + `manage_customer_accounts`; 409 `ORDER_NOT_PAID`; 429 `RATE_LIMITED`). Chưa có trong frontend.

## 7. Đặt vé / in vé / trung chuyển
1. Bộ lọc nâng cao Đặt vé giới hạn trạm theo phạm vi nhân viên ([AdvFilterModal.tsx](../frontend/pages/booking/ui/AdvFilterModal.tsx) `optionsOf`: `scope.kind !== 'limited' || scope.ids.has(x.id)`). Yêu cầu: Trạm đi hiện toàn bộ trạm → bỏ điều kiện `scope`. Backend đã cho nhân viên đọc `GET /stations` và `GET /admin/stations`.
2. Nhánh in lại vé ở [BookingPage.tsx](../frontend/pages/booking/ui/BookingPage.tsx) gọi `printTickets` mà không `await warmStationHotlines()` như nhánh bán vé → lần in đầu thiếu dòng Tổng đài.
3. Trang Trung chuyển: tài khoản đủ quyền nhưng chưa gán trạm / khu vực nhận 403 "Tài khoản chưa được gán trạm…" — hiển thị nguyên câu này thay vì để trống.
Chi tiết việc frontend cho VNPAY-QR:
1. Màn thanh toán: đọc `provider` từ phản hồi `/pay`. `vnpay` → chuyển trang tới `checkout_url` như cũ; `vnpay_qr` → mở màn QR (không chuyển trang).
2. Màn QR: vẽ `qr_data` thành QR (thư viện `qrcode-generator` đã có sẵn ở frontend), hiện số tiền (`total_amount_vnd`), mã đơn, đếm ngược theo `expires_at`, hướng dẫn "Mở app ngân hàng → QR Pay → quét mã". Khung logo VNPAY-QR + 3 góc định vị đổi màu là khuyến nghị của VNPAY (đặc tả 4.1c), không bắt buộc để quét được.
3. Hỏi lại `GET /public/payment-orders/:code` mỗi 3–5 giây trong lúc hiện QR; `status = paid` → sang màn Hoàn tất; `expired` / `cancelled` → báo hết hạn, cho đặt lại. Không dùng `?code=` trên URL để kết luận đã trả (không có return URL ở luồng QR).
4. Nút "Hủy đơn" dùng `POST /public/payment-orders/:code/cancel` như cũ; nút "Tạo lại QR" gọi lại `/pay` (trong hạn trả đúng QR cũ, quá 30 giây trước hạn thì tạo QR mới).
5. Lỗi của `/pay` cần có câu thông báo: 503 `UNAVAILABLE` (cổng bận / chưa cấu hình), 502 `PROVIDER_ERROR` (VNPAY từ chối tạo QR), 409 `ORDER_CLOSED` / `ORDER_EXPIRED`.
6. Trên điện thoại khách không quét được QR của chính màn hình mình: cho nút "Lưu ảnh QR" / hướng dẫn chụp màn hình rồi chọn ảnh trong app ngân hàng (VNPAY hỗ trợ chọn ảnh QR từ thư viện).
7. Câu thông báo ở bước xem lại ([ReviewStep.tsx](../frontend/pages/customer-booking/ui/ReviewStep.tsx)) và nhãn kênh thanh toán trong admin đơn online: đổi "VNPAY" thành "VNPAY QR" khi `provider = vnpay_qr` (`pay_channel` của giao dịch là mã ngân hàng / ví khách dùng, ví dụ `VIETCOMBANK`, `VNPAYEWALLET`).
8. Bật cổng QR ở backend (`ONLINE_PAYMENT_PROVIDER=VNPAY_QR`) CHỈ sau khi các mục 1–3 xong, nếu không trang khách nhận `checkout_url: null` và không thanh toán được.

## 9. VNPAY-QR: cảnh báo, giám sát và câu hỏi cho VNPAY
**Ghi chú: các mục này chờ trả lời từ VNPAY / quyết định của chủ, chưa làm.**

1. **Cảnh báo và giám sát (chưa làm).** Backend mới chỉ ghi nhật ký vào DB (`payment_webhook_events`, `payment_api_logs`). Chưa có gì tự báo khi: tỉ lệ thông báo sai checksum tăng, VNPAY không gọi về được, đơn kẹt "chờ thanh toán" quá lâu, hoàn tiền `failed` / `needs_reconciliation`. Cần chủ chọn kênh nhận cảnh báo (email / Zalo / Telegram / chỉ màn hình admin). Nếu chọn màn hình admin thì frontend cần một trang trong khu Đơn online: danh sách sự kiện thông báo bị từ chối (`result = rejected / error`), hoàn tiền lỗi, đơn chờ quá lâu (backend sẽ thêm API tương ứng khi chốt).

2. **Câu hỏi gửi VNPAY (trả lời xong mới chốt code):**
   - Trang web đặt vé nên dùng `payType = 03` hay `01`? Nếu `01` thì `txnId` (tối đa 15 ký tự) khác `billNumber` thế nào, và QR của `01` có hết hạn / thanh toán một lần không?
   - Công thức checksum MerchantRefund: nối liền, `secretKey` ở đầu, `amount` và `typeRefund` đúng như tài liệu? Phản hồi hoàn tiền dùng `resCode/resDesc` hay `code/message`?
   - Thông báo thanh toán: có gửi các trường `terminalId`, `masterMerCode`, `ccy`, `secretKey` ngoài bảng tham số không? Có gọi lại khi mình trả mã lỗi hoặc khi hết thời gian chờ không, và gọi lại bao lâu một lần, tối đa mấy lần?
   - Thời gian chờ tối đa VNPAY đợi phản hồi thông báo (để mình giữ xử lý dưới ngưỡng đó).
   - IP máy chủ VNPAY gọi vào (sandbox và production) để mình whitelist; IP máy chủ của mình cần gửi cho họ.
   - `merchantType` (4789) và `masterMerCode` (A000000775) dùng cho production có đổi không; thông tin production (URL, khóa, mã merchant, terminal) bao giờ cấp.
