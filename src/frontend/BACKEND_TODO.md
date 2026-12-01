# Việc cần backend làm (ghi từ phía frontend)

Danh sách những chỗ frontend cần backend thêm hoặc sửa API, kèm lý do và việc frontend sẽ làm khi backend xong.
Frontend ghi vào đây mỗi khi gặp việc cần backend. Backend làm xong thì đổi trạng thái và ghi ngày, frontend sẽ làm phần còn lại.

**Trạng thái:** `Chưa làm` · `Đang làm` · `Xong (chờ frontend)` · `Xong` · `Không làm` (ghi lý do)

**Thứ tự:** mục 1 là ưu tiên cao nhất. Mục "Cần xác nhận" là những điều frontend đang giả định, chỉ cần trả lời đúng hay sai.

---

## A. Hiệu năng (làm web chậm)

### A1. `GET /admin/trips`: lọc và phân trang phía server
- **Trạng thái:** Xong (backend 2026-11-10) · frontend CHƯA chuyển (A6 thứ tự sắp đã xong nên làm được) · **Ghi ngày:** 2026-11-05
- **Vấn đề:** endpoint trả về toàn bộ phơi từ trước đến nay. Số phơi tăng mỗi ngày nên trang Phơi xe (Admin và tab Phơi xe trong khu Đặt vé) mở ngày càng chậm. Frontend đã làm nhẹ phần lọc phía trình duyệt nhưng không giảm được lượng dữ liệu tải về.
- **Đề nghị:** thêm tham số query (tất cả không bắt buộc):

  | Tham số | Ý nghĩa |
  |---|---|
  | `date` | Ngày chạy `YYYY-MM-DD` |
  | `direction_id`, `route_id` | Lọc theo hướng, tuyến |
  | `status` | Trạng thái hiển thị (các khoá của `TRIP_DISPLAY_KEYS` bên frontend) |
  | `q` | Tìm theo tên phơi, mã phơi, giờ chạy, biển số, loại xe |
  | `limit`, `offset` | Phân trang |

  Sắp xếp: `created_at` giảm dần, rồi `id` giảm dần. Trả về `{ items: Trip[], total: number }`, cùng dạng với `/admin/customers`.
  Không có `limit` thì giữ nguyên cách trả về cả mảng như hiện nay, để màn cũ không hỏng trong lúc chuyển.
- **Frontend liên quan:** [entities/trip/api/tripApi.ts](entities/trip/api/tripApi.ts) (`listTrips`), [pages/admin-trips/ui/TripsPage.tsx](pages/admin-trips/ui/TripsPage.tsx)
- **Khi backend xong, frontend sẽ:** thêm `tripQueries.trips(filters, page)` và chuyển trang sang `useServerPaged` (như trang Khách hàng).

### A6. `GET /admin/trips` có `limit`: sắp theo ngày chạy + giờ chạy
- **Trạng thái:** Xong (backend, `sortTripKeys`: ngày chạy giảm dần → phơi chìm xuống cuối → giờ chạy → id; kiểm lại 2026-11-20) · **Ghi ngày:** 2026-11-10
- **Vấn đề:** A1 đã có lọc + phân trang, nhưng có `limit` thì sắp theo `created_at` giảm dần (đúng như đề nghị cũ của A1 — đề nghị đó sai). Trang Phơi xe lại sắp theo **ngày chạy**: ngày mới nhất trước; trong ngày, phơi còn bán theo giờ chạy tăng dần, rồi mới tới phơi đã khởi hành / đã hủy / quá giờ chạy 2 tiếng (`sortTripsByDay` trong [entities/trip/model/lib.ts](entities/trip/model/lib.ts)). Chuyển sang phân trang server với thứ tự `created_at` thì phơi trong một trang không còn theo ngày chạy, người dùng khó tìm phơi hôm nay.
- **Đề nghị:** khi có `limit`, sắp: `trip_date` giảm dần → "chìm" (đã khởi hành / đã hủy / quá `departure_time` 2 tiếng so với giờ hiện tại) xếp sau → `departure_time` tăng dần → `id` tăng dần. Có thể thêm tham số `sort=depart` (mặc định giữ `created_at` nếu nơi khác đang dùng).
- **Frontend liên quan:** [pages/admin-trips/ui/TripsPage.tsx](pages/admin-trips/ui/TripsPage.tsx), [entities/trip/api/tripQueries.ts](entities/trip/api/tripQueries.ts).
- **Khi backend xong, frontend sẽ:** làm FRONTEND_TODO mục 4 — thêm `tripQueries.trips(filters, page)` và chuyển trang sang `useServerPaged`.

---

## B. Cần xác nhận (frontend đang giả định)

### B3. Xoá song song có an toàn không
- **Trạng thái:** Xong (backend 2026-11-23). (1) Xóa tuyến / trạm / điểm dừng KHÔNG đánh lại `sort_order` (chỉ đổi thứ tự mới hoán đổi) ⇒ frontend được xóa song song cả 3 loại. (2) Đã quét `scripts/parallel-sweep.mjs` (12 request cùng lúc): xe, loại xe, sơ đồ ghế, trạm, điểm dừng, tuyến, khung giá, khóa / mở khóa tài khoản (kể cả cùng một tài khoản 4 lần) đều không 409 giả / 5xx, thứ tự các mục còn lại không đổi. Xóa "ghế xe" đi cùng sơ đồ ghế / loại xe (không có endpoint riêng). Không chỗ nào phụ thuộc thứ tự gọi · **Ghi ngày:** 2026-11-05
- **Bối cảnh:** frontend vừa cho một số thao tác "chọn nhiều" gửi tối đa 4 request cùng lúc (backend đã có endpoint hàng loạt, frontend đã dùng).
- **Cần backend trả lời:**
  1. Xoá **tuyến**, **trạm**, **điểm dừng** có đánh lại thứ tự (`sort_order`) của các mục còn lại không? Nếu **không**, frontend sẽ cho xoá song song cả 3 loại này (hiện đang giữ lần lượt để phòng trùng thứ tự).
  2. Xoá song song nhiều **xe**, **loại xe**, **sơ đồ ghế**, **ghế xe**, **khung giá**, và khoá / mở khoá song song nhiều **tài khoản**, có chỗ nào ở backend bị tranh chấp khoá dữ liệu hoặc phụ thuộc thứ tự không? Nếu có, frontend sẽ chuyển về lần lượt.
- **Frontend liên quan:** `concurrency: BULK_CONCURRENCY` ở [PricingPage.tsx](pages/admin-pricing/ui/PricingPage.tsx), [VehiclesPage.tsx](pages/admin-vehicles/ui/VehiclesPage.tsx), [VehicleTypesPage.tsx](pages/admin-vehicle-types/ui/VehicleTypesPage.tsx), [SeatLayoutsPage.tsx](pages/admin-seat-layouts/ui/SeatLayoutsPage.tsx), [VehicleSeatsPage.tsx](pages/admin-vehicle-seats/ui/VehicleSeatsPage.tsx), [LockModal.tsx](features/lock-account/ui/LockModal.tsx). Đổi về lần lượt chỉ cần bỏ dòng đó.

---

## C. Đề xuất cải tiến (không gấp)

### C1. Chống ghi đè khi hai người sửa cùng lúc
- **Trạng thái:** Xong (backend 2026-11-10 cho tuyến, loại nhân viên, nhân viên; 2026-11-23 thêm tỉnh, trạm, điểm dừng, hướng, khung giá: `PATCH /admin/{regions|stations|stop-stations|directions}/:id` và `PATCH /admin/price-frames/:routeId/:frameId` nhận `expected_updated_at` (ISO8601, lấy từ `updated_at` của bản ghi), lệch → 409 `STALE`, không gửi = không kiểm). Frontend gửi thêm `expected_updated_at` cho 5 loại mới · **Ghi ngày:** 2026-11-05
- **Vấn đề:** `latestById` chỉ thu hẹp khoảng thời gian dễ ghi đè, không chặn hẳn được.
- **Đề nghị:** thêm `updated_at` hoặc `version` vào bản ghi; khi sửa, frontend gửi kèm giá trị đó, backend trả `409` nếu bản ghi đã bị người khác đổi.
- **Frontend liên quan:** [shared/api/latest.ts](shared/api/latest.ts)

### C16. Vé nhóm: mỗi ghế một vé, sửa riêng từng ghế, trả mã nhóm cho các danh sách
- **Trạng thái:** Xong (backend 2026-11-20: mỗi ghế một vé + `tickets[]`, cọc chia đều, `info_scope`, `group_ticket_id` ở history / search / transship rows; chờ frontend thử) · **Ghi ngày:** 2026-11-18 · **Frontend:** ✅ đã làm phần không phụ thuộc backend (gộp dòng ở Hành khách / Rước đường / Trung chuyển trong phơi; form có nút "Tất cả" + từng ghế)
- **Đã chốt (18/11/2026):**
  1. Đặt / bán nhóm nhiều ghế thì **mỗi ghế một vé** (mã vé khác nhau), cùng `group_ticket_id` — như "Đặt thêm cho nhóm" (B8) đang làm. Vé cũ nhiều ghế vẫn tồn tại, frontend đọc được cả hai.
  2. Các danh sách gộp **một dòng** khi các vé cùng nhóm có **cùng thông tin** (khách, SĐT, loại khách, chặng, điểm đón / trả, hành lý, ghi chú, đại lý); **không** xét trạng thái / giá — dòng gộp cộng tiền, cột Đã thu / Còn nợ cho thấy ghế nào đã thu. Khác thông tin thì tách dòng. (Frontend tự gộp theo `group_ticket_id`.)
  3. Form sửa vé có nút **"Tất cả"** (sửa thông tin chung cho mọi vé đang đặt của nhóm) và **từng ghế** (chỉ sửa vé đó). Giá và cọc luôn sửa theo từng vé (khoá ở chế độ "Tất cả").
- **Backend cần làm:**
  1. `POST /booking/tickets` và `POST /booking/tickets/sell` nhận nhiều `seat_codes` → tạo **N vé** (mỗi ghế một vé), cùng `group_ticket_id` (vé đầu = chính nó, đối xứng như B30), cùng thông tin / giá. Vẫn trả `{ ticket_id, ticket_no }` của vé đầu (tương thích) **và thêm** `tickets: [{ ticket_id, ticket_no, seat_codes }]`. `deposit` là TỔNG cọc: chia đều theo ghế, phần dư dồn cho vé đầu; `fn_book_ticket` / `fn_sell_ticket` ghi lịch sử từng vé.
  2. `PATCH /booking/tickets/:id` nhận **`info_scope`** (tùy chọn): `'group'` = áp thông tin chung cho mọi vé **đang đặt (hold)** cùng nhóm (đúng B30 hiện tại, cũng là mặc định khi không truyền); `'one'` = **chỉ vé này**, không áp cho vé khác của nhóm. Giá / cọc vẫn theo vé (`price_scope` giữ nguyên).
  3. Trả thêm **`group_ticket_id`** ở các danh sách để frontend gộp dòng: `GET /booking/history` (+ `/history/cancellations` nếu cần), `GET /booking/search`, `GET /transship/rows` (dòng có vé). Hiện chỉ `seat-map.tickets[]` có.
  4. Hủy / bán / chuyển **từng ghế** của nhóm không còn phải tách vé (mỗi vé một ghế); vé cũ nhiều ghế vẫn tách như B21.
- **Cần xác nhận:** (a) tách `deposit` đều theo ghế có hợp lý với kế toán không (hay nhập cọc riêng từng ghế); (b) `info_scope: 'group'` chỉ áp cho vé **hold** cùng nhóm (vé sold luôn chỉ xem) — frontend giả định như vậy.
- **Frontend liên quan:** [entities/ticket/model/lib.ts](entities/ticket/model/lib.ts) (`mergePaxRows`, `paxMergeKey`, `combineTickets`, `holdGroupMates`), [entities/ticket/api/ticketApi.ts](entities/ticket/api/ticketApi.ts) (`editHoldTicket(..., infoScope)`), [pages/booking/ui/BookingPanel.tsx](pages/booking/ui/BookingPanel.tsx), [pages/booking/ui/Tables.tsx](pages/booking/ui/Tables.tsx), [pages/booking/ui/TransshipTables.tsx](pages/booking/ui/TransshipTables.tsx).
- **Khi backend xong:** (1) thông báo "Đã đặt vé" ở `BookingPanel.save` / `sell` đọc `tickets[]` để báo đủ các mã vé; (2) gộp dòng cho Lịch sử, Tìm kiếm vé, trang Trung chuyển (admin) khi có `group_ticket_id`. Trước đó, trên backend thật: đặt nhóm vẫn ra một vé nhiều ghế (một dòng sẵn); sửa riêng từng ghế vẫn áp cho cả nhóm vì backend bỏ qua `info_scope`.

### C17. Trung chuyển: trạng thái "Đã in vé" cho cả chặng đón và chặng trả
- **Trạng thái:** Xong (backend 2026-11-20; chờ frontend thử) · **Ghi ngày:** 2026-11-19
- **Vấn đề:** cột Trạng thái của tab Trung chuyển (Đặt vé và trang Trung chuyển Admin) cần thêm tag "Đã in vé", và tag **TC** trên sơ đồ ghế đổi màu khi vé trung chuyển đã in. Hiện chỉ chặng đón ghi giờ in (`POST /transship/legs/print-tickets`), seat-map không trả thông tin đã in.
- **Backend cần làm:**
  1. `POST /transship/legs/print-tickets` ghi `shuttle_assignment.ticket_printed_at` cho **cả chặng trả** (`leg = dropoff`), không chỉ chặng đón. Cột "In lúc" của tab Trả vẫn lấy giờ bán vé (TC-24) nên không đổi.
  2. `GET /booking/trips/:id/seat-map`, `tickets[]` trả thêm `shuttle_printed_legs: ("pickup" | "dropoff")[]` (chặng nào có `ticket_printed_at` NOT NULL, `[]` nếu chưa in). Tag TC đổi màu khi mảng khác rỗng.
  3. `GET /transship/rows` đã có `ticket_printed_at` ở từng chặng; chỉ cần chặng trả cũng có giá trị sau khi in.
- **Frontend liên quan:** [entities/ticket/api/ticketApi.ts](entities/ticket/api/ticketApi.ts) (`shuttlePrintedLegs`), [pages/booking/ui/TransshipTables.tsx](pages/booking/ui/TransshipTables.tsx), [pages/booking/ui/SeatCard.tsx](pages/booking/ui/SeatCard.tsx), [pages/admin-transship/ui/TransshipPage.tsx](pages/admin-transship/ui/TransshipPage.tsx).
- **Khi backend xong:** frontend đã đọc sẵn `shuttle_printed_legs`; chạy với backend cũ thì mảng rỗng (không có tag, tag TC giữ màu tím). Không cần đổi thêm.

### C18. Đặt vé: xác nhận ĐÃ LÊN XE thủ công (nhân viên bán vé)
- **Trạng thái:** Xong (backend 2026-11-20: `POST /booking/trips/:id/boarding`, `boarded_manual`; chờ frontend thử). Đã chốt 2026-11-23: lơ xe (phụ xe của phơi) quét QR vé khách bằng `POST /booking/boarding/scan` (khóa `scan_boarding`) để xác nhận lên xe; nhân viên bán vé chỉ xác nhận thủ công khi không quét được. Hoàn tác khi bấm nhầm: `POST /booking/boarding/undo` (khóa `undo_boarding`, quét lại QR) — không làm thêm "bỏ xác nhận" cho nhân viên bán vé · **Ghi ngày:** 2026-11-19
- **Vấn đề:** hiện chỉ app quét QR (tài xế / phụ xe, khóa `scan_boarding`) mới ghi `boarded_at`. Cần cho **nhân viên bán vé** tích chọn ghế rồi bấm "Xác nhận đã lên xe" khi khách không quét được QR.
- **Backend cần làm:** `POST /booking/trips/:id/boarding` body `{ items: [{ ticket_id, seat_code }] }`.
  - Quyền `sell_ticket`. Chỉ vé `sold`; phơi không hủy. Vé đã lên xe thì bỏ qua (idempotent).
  - Ghi `boarded_at = now`, `boarded_by = người gọi`, `boarded_manual = true` (theo từng vé với ghế nối tuyến). Ghi activity log, phát sự kiện realtime của phơi.
  - `GET /booking/trips/:id/seat-map`: `seats[].boarded_manual` (bool; true = xác nhận thủ công, false = quét QR) để tooltip phân biệt; `tickets[].boarded_*` như hiện tại.
- **Cần xác nhận:** có cần "bỏ xác nhận" khi bấm nhầm không (frontend chưa làm).
- **Frontend liên quan:** [entities/ticket/api/ticketApi.ts](entities/ticket/api/ticketApi.ts) (`confirmBoarding`), `boardableItems` trong [entities/ticket/model/lib.ts](entities/ticket/model/lib.ts), thanh nổi ở [pages/booking/ui/BookingPage.tsx](pages/booking/ui/BookingPage.tsx).
- **Khi backend xong:** không cần đổi thêm; nút gọi đúng đường dẫn trên (dev mock đã giả lập).

### C19. Phơi xe: trạng thái hiển thị mới "Chưa chạy" (khóa `notDeparted`)
- **Trạng thái:** Xong (backend 2026-11-20; chờ frontend thử) · **Ghi ngày:** 2026-11-19
- **Vấn đề:** "Đang bán" và "Chưa chạy" là hai trạng thái riêng. Phơi `open`, đã có xe, quá giờ chạy hơn 2 giờ mà chưa bấm Khởi hành hiện "Chưa chạy" (không còn là "Đang bán").
- **Backend cần làm:** `GET /admin/trips?status=` nhận thêm `notDeparted` (= `status = open`, `vehicle_id` có giá trị, `now - (trip_date + depart_time) > 2 giờ`, giờ Asia/Ho_Chi_Minh), và `selling` **loại** các phơi đó. Phơi chưa có xe vẫn là `unassigned`.
- **Frontend liên quan:** `tripDisplayKey(t, now)` trong [entities/trip/model/lib.ts](entities/trip/model/lib.ts); bộ lọc Trạng thái ở [TripsPage.tsx](pages/admin-trips/ui/TripsPage.tsx). Trước khi backend xong, lọc "Chưa chạy" trên backend thật sẽ không khớp.

### C20. Chỉ định xe rước: mỗi ghế một vé cùng nhóm (như đặt / bán thường)
- **Trạng thái:** Xong (backend 2026-11-23: `POST /transship/pickups/:id/assign` tạo N vé cùng `group_ticket_id`, trả `tickets[]`; đổi chỉ định thay cả nhóm vé; hủy / sửa khách theo cả nhóm; chờ frontend thử) · **Ghi ngày:** 2026-11-22
- **Backend đã làm:** (1) N ghế → N vé sold, vé đầu = `group_ticket_id` của cả nhóm, `unit_price` mỗi vé, ghế đôi vẫn 2 khách. (2) Trả `{ ticket_id, ticket_no, tickets: [{ ticket_id, ticket_no, seat_codes }] }`. (3) `pickup_request.ticket_id` trỏ vé đầu; `expect_ticket_id` nhận vé đầu HOẶC bất kỳ vé cùng nhóm (dòng ghế lẻ). Đổi chỉ định: mọi vé sold cùng nhóm của khách → `transferred`, tiền đã thu chia đều sang các vé mới (dư dồn vé đầu) rồi bù / hoàn từng vé; dòng chặng (tài xế, xe, trạng thái, giờ in) đi theo vé tương ứng. (4) `GET /transship/rows`: mọi vé của nhóm Rước liền đều có `pickup_request_id` (trước chỉ vé đầu); `PATCH /transship/pickups/:id` áp thông tin khách cho mọi vé còn hiệu lực của nhóm; hủy một vé của nhóm thì khách trỏ sang vé còn lại, hủy hết mới về hàng chờ; tài xế đã gán cho khách chờ được chép sang mọi vé của nhóm.
- **Lưu ý cho frontend:** `mergeKey` ở [entities/transship/model/lib.ts](entities/transship/model/lib.ts) đang KHÔNG gộp dòng có `pickupRequestId` nên các vé Rước liền cùng nhóm hiện mỗi vé một dòng (mỗi dòng gọi assign với `expect_ticket_id` của chính nó đều được). Muốn gộp thì bỏ điều kiện đó ở `mergeKey`; thao tác vẫn lặp qua `membersOf`.
- **Vấn đề:** `POST /booking/tickets` và `/booking/tickets/sell` đã tạo **N vé cho N ghế** cùng `group_ticket_id` (C16), nhưng `POST /transship/pickups/:id/assign` ([transship.ts](../backend/src/modules/transship.ts) `fn_assign_pickup`) vẫn tạo **MỘT vé gắn tất cả ghế** và không có `group_ticket_id`. Khách Rước liền đi 3 người ra một vé 3 ghế, lệch với quy tắc "mỗi ghế một vé": frontend gộp dòng theo `group_ticket_id` nên vé này không được coi là nhóm, và các thao tác theo từng ghế (hủy, bán, chuyển một ghế) phải tách vé như vé cũ nhiều ghế.
- **Đề nghị:**
  1. `fn_assign_pickup` tạo **N vé (mỗi ghế một vé)**, cùng `group_ticket_id` = id vé đầu, cùng thông tin khách / chặng / điểm đón (chép từ `pickup_request`), cùng giá (`unit_price` mỗi vé). Ghế đôi (`is_double_seat`) vẫn tính 2 khách cho vé đó.
  2. Kết quả trả `{ ticket_id, ticket_no, tickets: [{ ticket_id, ticket_no, seat_codes }] }` (vé đầu + danh sách), cùng dạng `POST /booking/tickets`.
  3. `pickup_request.ticket_id` trỏ vé đầu. Đổi chỉ định (`expect_ticket_id`): vé cũ và **mọi vé cùng nhóm** của khách chuyển sang `transferred`, tiền đã thu chuyển sang các vé mới (chia đều theo ghế như cọc, phần dư dồn vé đầu).
  4. Kiểm tra lại các nơi đọc `pickup_request.ticket_id` (dòng `T:<id>` ở `GET /transship/rows`, trạng thái chặng, in vé trung chuyển) khi một khách có nhiều vé.
- **Frontend liên quan:** [pages/admin-transship/ui/AssignModal.tsx](pages/admin-transship/ui/AssignModal.tsx), [entities/transship/api/transshipApi.ts](entities/transship/api/transshipApi.ts) (`assignPickup`), gộp dòng ở [entities/transship/model/lib.ts](entities/transship/model/lib.ts) (`mergeGroupRows`).
- **Khi backend xong:** frontend không phải sửa gì (đã đọc `group_ticket_id` và gộp dòng). Nên cập nhật `assignPickup` để đọc `tickets[]` nếu muốn báo đủ mã vé.

### C21. Lịch sử và Tìm kiếm vé: backend gộp sẵn vé nhóm, trả thêm trường để khóa gộp khớp với phơi
- **Trạng thái:** Xong (backend 2026-11-23: `GET /booking/history` phân trang và đếm `total` theo NHÓM; `GET /booking/search` tối đa 20 NHÓM; chờ frontend thử) · **Ghi ngày:** 2026-11-22
- **Backend đã làm:** khóa nhóm = `group_ticket_id` + phơi + trạng thái + khách (tên, SĐT chính + phụ) + loại khách + chặng + điểm đón / trả + ghi chú + baga + đại lý + mã điểm dừng. Mỗi nhóm một dòng: `ticket_id` = vé đầu (nhỏ nhất), `seat_codes` / `seat_count` / `sub_seat_count` / `total_amount` CỘNG, `ticket_nos[]` đủ mã vé, `acted_at` = mới nhất. Vé không thuộc nhóm hoặc khác thông tin là dòng riêng; nhóm không bị cắt giữa hai trang. Lịch sử trả thêm `from_station_id`, `to_station_id`, `has_luggage`, `luggage_note`, `agent_id`, `pickup_stop_id`, `dropoff_stop_id`; Tìm kiếm trả thêm `ticket_nos[]` (cùng `seat_codes` cộng).
- **Khi frontend thử:** `mergeHistoryRows` vẫn chạy được (mỗi dòng đã là một nhóm); có thể bỏ bước gộp ở Lịch sử, hoặc đưa `has_luggage`, `luggage_note`, `agentId`, mã điểm dừng vào khóa gộp để hai dòng khác baga không bị gộp lại.
- **Vấn đề:** `GET /booking/history` và `GET /booking/search` trả **mỗi vé một dòng**. Frontend gộp các vé cùng nhóm thành một dòng nhưng chỉ trong **một trang** phân trang, nên nhóm nằm ở ranh giới hai trang vẫn hiện hai dòng, và tổng số (`total`) đếm theo vé chứ không theo dòng hiển thị. Ngoài ra dòng Lịch sử không có baga / đại lý / mã điểm dừng nên khóa gộp ở Lịch sử lỏng hơn khóa gộp ở phơi (hai vé chỉ khác baga hoặc đại lý có thể bị gộp chung ở Lịch sử mà phơi tách).
- **Đề nghị:**
  1. `GET /booking/history`: phân trang và đếm `total` theo **nhóm** (các vé cùng `group_ticket_id`, cùng phơi, cùng trạng thái, cùng thông tin khách / chặng / điểm đón trả / ghi chú / baga / đại lý), mỗi nhóm một dòng gồm `seat_codes` (gộp), `seat_count`, `total_amount` (cộng), `ticket_nos[]` và vé đầu làm `ticket_id`. Hoặc giữ mỗi vé một dòng nhưng **sắp xếp để các vé cùng nhóm đứng liền nhau và không bị cắt ngang giữa hai trang**.
  2. Nếu giữ mỗi vé một dòng: trả thêm `has_luggage`, `luggage_note`, `agent_id`, `pickup_stop_id`, `dropoff_stop_id` để frontend dùng đúng khóa gộp của phơi.
  3. `GET /booking/search`: tương tự (hiện đã trả `group_ticket_id`).
- **Frontend liên quan:** `mergeHistoryRows` ở [entities/ticket/model/lib.ts](entities/ticket/model/lib.ts), [pages/booking-history/ui/HistoryPage.tsx](pages/booking-history/ui/HistoryPage.tsx), [pages/booking/ui/CustomerSearch.tsx](pages/booking/ui/CustomerSearch.tsx).
- **Khi backend xong:** nếu backend gộp sẵn, frontend bỏ bước gộp ở hai màn này. Nếu chỉ trả thêm trường, frontend đưa trường mới vào khóa gộp (một dòng trong `mergeHistoryRows`).

### C22. In lại vé: ghi mã của MỘT lần in để frontend gom đúng
- **Trạng thái:** Xong (backend 2026-11-23: cột `ticket_reprints.batch_id`, `seat-map.reprints[].batch_id`; chờ frontend đổi khóa gom) · **Ghi ngày:** 2026-11-22
- **Backend đã làm:** mỗi lần gọi `POST /booking/trips/:id/reprints` sinh MỘT `batch_id` (uuid) dùng chung cho mọi dòng tạo trong lần đó; `seat-map.reprints[]` trả `batch_id` (dòng in lại cũ = `null`, frontend giữ cách gom theo giây cho dòng đó). Vẫn mỗi vé một dòng `ticket_reprint`.
- **Vấn đề:** `POST /booking/trips/:id/reprints` ghi **mỗi vé sold một dòng** `ticket_reprint`, nên in lại 3 ghế (3 vé) ra 3 dòng ở `seat-map.reprints[]` và tab "In lại vé". Frontend gom lại bằng cách so giờ in (cùng giây) + người in + lý do + khách + chặng. Cách này có thể gộp nhầm hai lần in khác nhau cùng giây của cùng người, cùng lý do, cùng khách.
- **Đề nghị:** thêm cột `reprint_batch_id` (hoặc `batch_id`) vào `ticket_reprint`: các dòng tạo trong cùng một lần gọi API dùng chung một giá trị. `seat-map.reprints[]` trả thêm `batch_id` cho mỗi phần tử. Có thể trả thẳng mỗi lần in một phần tử với `ticket_ids[]` / `ticket_nos[]` và `seat_codes` gộp.
- **Frontend liên quan:** `mergeReprints` ở [entities/ticket/model/lib.ts](entities/ticket/model/lib.ts), `ReprintTable` ở [pages/booking/ui/Tables.tsx](pages/booking/ui/Tables.tsx), `toReprint` ở [entities/ticket/api/ticketApi.ts](entities/ticket/api/ticketApi.ts).
- **Khi backend xong:** frontend đổi khóa gom của `mergeReprints` sang `batch_id` (vài dòng); trước đó vẫn gom theo giây như hiện nay.

### C23. Vé cũ nhiều ghế còn trong dữ liệu (không gấp)
- **Trạng thái:** Xong phần công cụ (backend 2026-11-23: `scripts/split-legacy-tickets.mjs`, mặc định chỉ xem trước, `--apply` mới ghi; đã thử trên DB test: 8 vé cũ → 26 vé, tổng tiền đã thu không đổi). Đã chạy `--apply` trên DB `huenghia` (2026-11-25): 0 vé nhiều ghế còn hiệu lực nên không tách vé nào, tiền ròng 319640000 → 319640000 khớp · **Ghi ngày:** 2026-11-22
- **Đã chọn (2026-11-23):** giữ dạng script chạy tay (không làm migration tự chạy lúc deploy) vì đụng tiền thật: cần xem trước, sao lưu, rồi mới ghi. Script tự đối chiếu tổng tiền ròng và số ghế có vé trước / sau, lệch thì thoát mã 2. QR vé tính lại khi đọc nên tờ vé đã in vẫn quét được sau khi tách. Đã chạy trên DB dev; DB thật chờ chủ.
- **Cách chạy:** `npm run build` rồi `npm run migrate:split-legacy` (xem trước) → sao lưu DB → `npm run migrate:split-legacy -- --apply`. Mỗi vé một giao dịch, chạy lại an toàn (không còn vé nhiều ghế thì không làm gì). Chia tiền như tách vé B21, chép chặng trung chuyển (kể cả giờ in), giữ giờ lên xe, ghi lịch sử event `migrated`.
- **Vấn đề:** vé tạo trước C16 là **một vé nhiều ghế**. Frontend đọc được cả hai dạng nên không hỏng, nhưng một nơi sẽ hiện dòng "vé nhiều ghế" thật xen với dòng gộp từ nhiều vé; bán một phần vé cũ vẫn đi qua đường tách vé (B21) thay vì thao tác thẳng từng vé.
- **Đề nghị (tùy chủ quyết):** chạy migration tách các vé cũ còn hiệu lực (`hold` / `sold`, nhiều ghế) thành mỗi ghế một vé cùng `group_ticket_id`, chia đều tiền đã thu / cọc theo ghế (phần dư dồn vé đầu), ghi `ticket_history` cho từng vé mới. Không làm cũng được: giữ dạng cũ cho dữ liệu cũ.
- **Frontend liên quan:** không phải sửa gì; các hàm gộp dòng đã chịu được cả hai dạng.

### C24. Đặt lại vé ĐÃ BÁN đã hủy: cho người có quyền `cancel_sold_ticket`
- **Trạng thái:** Xong (backend 2026-11-25: `restore` cho `prev_status = 'sold'` khi người gọi là admin gốc hoặc có `cancel_sold_ticket`, thiếu → 403; migration `20261125090000_restore_sold_cancellation` sửa trigger `tickets_refs_trg`; kết quả là vé `hold` MỚI không mang tiền, HTTP 201) · **Ghi ngày:** 2026-11-23
- **Vấn đề:** `POST /booking/cancellations/:id/restore` từ chối ghế hủy của vé đã bán (`prev_status = 'sold'`, lỗi "Chỉ đặt lại được vé của ghế ĐÃ ĐẶT"). Chủ yêu cầu: người có quyền `cancel_sold_ticket` (mặc định chỉ admin gốc) được đặt lại cả ghế hủy của vé đã bán; người không có quyền thì vẫn không.
- **Đề nghị:** bỏ chặn `prev_status = 'sold'` trong `fn_restore_cancelled`; khi `prev_status = 'sold'` thì kiểm thêm `cancel_sold_ticket` (admin gốc luôn có), thiếu → 403. Kết quả giữ như vé đặt: vé `hold` MỚI, mã mới, không mang tiền (khách trả lại thì bán như bình thường). Các luật còn lại giữ nguyên (mỗi dòng hủy đặt lại một lần, kiểm phơi còn bán được).
- **Cần xác nhận:** vé tạo ra khi đặt lại vé đã bán là vé ĐẶT (`hold`) hay đã bán? Frontend đang giả định `hold` như dòng cũ.
- **Frontend liên quan:** `isRestorable` ở [entities/ticket/model/lib.ts](entities/ticket/model/lib.ts), [pages/booking/ui/SeatMapView.tsx](pages/booking/ui/SeatMapView.tsx), `CancelledTable` ở [pages/booking/ui/Tables.tsx](pages/booking/ui/Tables.tsx), `startRestore` ở [pages/booking/ui/BookingPage.tsx](pages/booking/ui/BookingPage.tsx).
- **Khi backend xong, frontend sẽ:** không phải sửa thêm (giao diện đã cho người có quyền đặt lại; trước khi backend xong thì bấm sẽ nhận lỗi 422 từ server).

### C25. Giữ xe: toàn bộ module (bảng, API, khóa quyền) theo Plan/ERD_GiuXe
- **Trạng thái:** Xong (backend 2026-11-25: migration `20261126090000_parking` — 5 bảng + nhóm quyền `parking` với `access_parking`, `manage_parking_rates`; module `src/backend/src/modules/parking.ts` đúng hợp đồng đầu `parkingApi.ts`; sweep `npm run test:parking` 69 kiểm tra đạt) · **Ghi ngày:** 2026-11-25
- **Vấn đề:** frontend đã xong trang Giữ xe (hai chế độ: Sổ giữ xe, Thiết lập giá, bố cục như admin.html cũ) chạy trên dữ liệu giả; backend chưa có bảng `PARKING_*` / `TICKET_*_SNAPSHOT`, chưa có API, chưa có khóa quyền.
- **Đề nghị:**
  1. Migration theo ERD: `PARKING_RATE_CONFIG` (singleton), `PARKING_CONFIG_BAND`, `PARKING_TICKET`, `TICKET_RATE_SNAPSHOT`, `TICKET_BAND_SNAPSHOT`.
  2. Seed nhóm quyền `parking` (nhãn "Giữ xe") + 2 khóa `access_parking`, `manage_parking_rates` (`protects_holder = false`); admin gốc có sẵn; backend tự kiểm khóa ở từng API.
  3. Làm đúng hợp đồng ghi ở đầu [entities/parking/api/parkingApi.ts](entities/parking/api/parkingApi.ts):
     `GET/PUT /admin/parking/rates`, `GET/POST /admin/parking/tickets`, `POST /admin/parking/tickets/:code/return`.
  4. Backend là nơi cấp `ticket_code` (GX- + 8 ký tự hex viết hoa, mã vạch tem dán chỉ in mã đúng dạng này), chụp bảng giá vào phiếu lúc nhận xe, và TÍNH tiền khi trả xe.
     Frontend chỉ tính tạm để hiển thị (cùng công thức ERD: số ngày = `max(1, ceil(giờ gửi / 24))`, chọn khoảng theo tổng số ngày, trùng mốc khoảng trước thắng, giảm = `min(tạm tính, giảm)` trừ một lần).
  5. Ghi `activity_logs` cho đổi bảng giá, nhận xe, trả xe.
- **Cần xác nhận (backend đang làm theo đúng đề nghị của frontend, chủ đổi ý thì sửa):**
  - Làm tròn ngày: `max(1, ceil(giờ gửi / 24))` theo mốc 24 giờ kể từ lúc nhận. Đã làm.
  - `access_parking` gồm xem bảng giá; `manage_parking_rates` (không kèm `access_parking`) cũng đọc được bảng giá nhưng KHÔNG xem / nhận / trả phiếu. Sửa bảng giá chỉ cần `manage_parking_rates`.
  - `409 DAYS_CHANGED` khi `expected_charged_days` lệch (message có số ngày mới). Đã làm; trả xe thành công HTTP 200.
  - Khác hợp đồng đề xuất: xe không biển số trả `license_plate = null` (không phải chuỗi rỗng); `PUT /admin/parking/rates` yêu cầu `expected_updated_at` khi đã có bảng giá (thiếu / lệch → 409 `STALE`), chưa có bảng giá thì gửi `null`; `bands` phải có ít nhất 1 khoảng; `limit` 1..200 (mặc định 20); `status` ngoài `parked` / `returned` → 422; mã lỗi thêm `422 NO_BAND_COVERS` (bản chụp không phủ số ngày).
- **Frontend liên quan:** [entities/parking/](entities/parking/), [pages/admin-parking/](pages/admin-parking/), khóa quyền ở [entities/session/model/access.ts](entities/session/model/access.ts).
- **Khi backend xong, frontend sẽ:** tắt dữ liệu giả, đối chiếu tên trường JSON thật, chỉnh nếu hợp đồng đổi.

### C26. Lịch sử kết ca (Thống kê nhân sự): lọc theo admin gốc
- **Trạng thái:** Xong (backend 2026-11-25: `type_code=admin` lọc `users.is_root`; kiểm: 34 dòng = số dòng kết ca của admin gốc trong DB) · **Ghi ngày:** 2026-11-25
- **Vấn đề:** ô "Loại nhân viên" của tab Lịch sử kết ca có thêm lựa chọn "Admin". Admin gốc không thuộc loại nhân viên nào nên `type_code` không lọc được; frontend đang tải mọi loại rồi lọc dòng không có `employee_type_name` ở trình duyệt (chỉ đúng trong 500 dòng mới nhất).
- **Đề nghị:** `GET /admin/hr-stats/shift-closings?type_code=admin` trả kết ca của tài khoản admin gốc (`users.is_root`).
- **Frontend liên quan:** [pages/admin-staff-stats/ui/ShiftClosingsTab.tsx](pages/admin-staff-stats/ui/ShiftClosingsTab.tsx).
- **Khi backend xong, frontend sẽ:** gửi `type_code=admin` thay vì lọc ở trình duyệt.

### C27. Quét QR lên xe (C18): xác nhận hình dạng phản hồi và lỗi
- **Trạng thái:** Xong (backend 2026-11-25: xác nhận bên dưới; `scan` và `undo` trả thêm `trip_name`, `depart_date`, `depart_time`; test trong `qr-sweep`) · **Ghi ngày:** 2026-11-25
- **Việc frontend đã làm:** trang toàn màn hình `/quet-ve` ([pages/boarding-scan](pages/boarding-scan/)) cho lơ xe / tài xế — quét bằng camera (BarcodeDetector; trình duyệt không hỗ trợ thì dùng ô nhập tay / máy quét cầm tay), gọi `POST /booking/boarding/scan { qr_text }` và `POST /booking/boarding/undo { qr_text }` (nút Hoàn tác chỉ hiện với khóa `undo_boarding`). Mục menu "Quét vé lên xe" và trang vào duy nhất của người chỉ có `scan_boarding`.
- **Cần xác nhận:**
  - Phản hồi của hai API có trả `{ ticket_no, seat_code, customer_name, trip_name, depart_date, depart_time, boarded_at }` không? Frontend chỉ HIỂN THỊ các trường này (thiếu thì để trống); nếu backend chỉ trả `{ ok }` thì lơ xe không thấy ghế / khách vừa quét.
  - Mã lỗi: 403 `FORBIDDEN` (không phải tài xế / phụ xe của phơi), 404 (QR sai chữ ký / vé không còn), 409 `ALREADY_BOARDED`, `NOT_BOARDED` (undo vé chưa lên xe), `TRIP_LOCKED` — frontend hiện nguyên `message` của backend; riêng `ALREADY_BOARDED` hiện cảnh báo vàng thay vì lỗi đỏ.
  - Undo có áp cho vé do nhân viên xác nhận THỦ CÔNG không? Frontend chỉ undo vé vừa quét trong phiên.
- **Backend trả lời:**
  - Phản hồi `scan`: `{ ticket_id, ticket_no, trip_id, seat_code, customer_name, trip_name, depart_date (YYYY-MM-DD), depart_time (HH:mm), boarded_at (ISO) }`. Phản hồi `undo`: cùng các trường, `boarded_at = null`.
  - Lỗi: 403 `FORBIDDEN` (không có `scan_boarding` / không phải tài xế hay phụ xe của phơi), 404 (không tìm thấy vé của mã QR), 422 `INVALID_QR` (QR sai chữ ký / sai dạng — KHÔNG phải 404), 409 `ALREADY_BOARDED`, 409 `NOT_BOARDED` (undo vé chưa lên xe), 409 `SEAT_NOT_HELD` (vé đã hủy / ghế đổi chủ), 409 `TRIP_CANCELLED` (phơi đã hủy). Chưa có `TRIP_LOCKED` cho quét QR.
  - Undo áp cho cả vé do nhân viên xác nhận THỦ CÔNG (không phân biệt cách lên xe), cần `undo_boarding`.
- **Khi backend xong, frontend sẽ:** chỉnh phần hiển thị theo phản hồi thật; thử quét bằng điện thoại thật (camera chỉ chạy trên HTTPS hoặc localhost).

### C28. In lại vé: ghi vào lịch sử vé (ticket_history) và trả `period_from` ở Thống kê nhân sự
- **Trạng thái:** Chưa làm · **Ghi ngày:** 2026-11-29
- **Vấn đề:**
  1. `POST /booking/trips/:id/reprints` chỉ ghi `ticket_reprint` nên lần in lại hiện ở tab "In lại vé" nhưng KHÔNG hiện ở dòng thời gian của vé (`GET /booking/tickets/:id/timeline`, đọc `ticket_history`).
  2. Tab Lịch sử kết ca (Thống kê nhân sự) nay có cột "Vào ca lúc" lấy từ `period_from`; chưa rõ `GET /admin/hr-stats/shift-closings` có trả trường này không (thiếu thì cột hiện "—").
- **Đề nghị:**
  1. Khi ghi reprint, mỗi vé có ghế được in lại ghi thêm một dòng `ticket_history` với `event_type = 'reprint'`, `reason` = lý do in lại, `seat_codes` = các ghế in lại, `acted_by` / `acted_at` = người và giờ in; không đổi `status`. Thêm `reprint` vào danh sách event_type hợp lệ (và vào `activity_logs.action` nếu có).
  2. `GET /admin/hr-stats/shift-closings` trả `period_from` (ISO 8601, như `/closing/shift/history`).
- **Frontend liên quan:** [entities/ticket/model/types.ts](entities/ticket/model/types.ts) (`TICKET_EVENTS`), [pages/booking/ui/TicketTimeline.tsx](pages/booking/ui/TicketTimeline.tsx), [pages/admin-staff-stats/ui/ShiftClosingsTab.tsx](pages/admin-staff-stats/ui/ShiftClosingsTab.tsx).
- **Khi backend xong, frontend sẽ:** đối chiếu thực tế (frontend đã hiển thị sẵn nhãn "In lại vé" và cột "Vào ca lúc").

### C29. Trang khách hàng đặt vé online: API công khai `/public/*`
- **Trạng thái:** Chưa làm · **Ghi ngày:** 2026-11-30
- **Việc frontend đã làm:** khu `/khach` (không cần đăng nhập, ngoài khung Admin): trang chủ tìm chuyến + tuyến phổ biến, `/khach/dat-ve` (Lộ trình → Chuyến & ghế → Hành khách → Xác nhận → Hoàn tất), `/khach/tra-cuu-ve`. Chạy thử bằng `VITE_DEV_MOCK_DATA=true`. Chưa làm (ngoài phạm vi lần này): đăng ký / đăng nhập khách (OTP), trang Tài khoản của tôi, Tuyển dụng.
- **Đề nghị (hợp đồng ở [entities/storefront/api/storefrontApi.ts](entities/storefront/api/storefrontApi.ts), JSON snake_case, KHÔNG cần phiên, chỉ trả dữ liệu đang bật, không lộ xe / tài xế / khách khác):**
  1. `GET /public/site` → `{ hotline, email, company_name, slogan, offices: [{ name, address }] }` (site_setting + station.address).
  2. `GET /public/regions` → `[{ id, name }]` (region.active, theo sort_order).
  3. `GET /public/popular-routes` → `[{ id, label, from_region_id, to_region_id, from_name, to_name, min_price|null, vehicle_types[] }]` (route active theo sort_order; min_price từ station_price; vehicle_types = loại xe featured_for_trip).
  4. `GET /public/route-stations?from_region_id&to_region_id` → `{ pickups: [{ id, name, address, kind: 'main'|'shuttle' }], dropoffs: [{ ... kind: 'main' }] }` (route_from_station + route_pickup_station = đón, route_to_station = trả).
  5. `GET /public/trips?from_region_id&to_region_id&date&pickup_station_id&dropoff_station_id` → `[{ id, depart_time, duration_min|null, vehicle_type, amenities[], price, seats_empty, seats_total, from_station, to_station }]`. Chỉ phơi `open`, không phải phơi mẫu; lọc theo ERD_KhachHang mục 5; giá = station_price; seats_empty đã loại vé hold còn hạn. Cần thêm cột `trip.duration_min` (ERD_KhachHang).
  6. `GET /public/trips/:id/seats` → `[{ code, floor: 'down'|'up'|'extra'|'sub', taken, price }]` (bỏ ghế ẩn; `price` = trip_seat.price).
  7. `POST /public/bookings` body `{ trip_id, seat_codes[], pickup_station_id, dropoff_station_id, passenger_name, phone, email|null, note|null }` → vé `{ ticket_no, status, route_label, depart_date, depart_time, vehicle_type, seat_codes[], pickup_name, dropoff_name, passenger_name, phone, total, hold_until|null }`. Lỗi: 409 `SEAT_TAKEN` (ghế vừa bị lấy; frontend đưa khách về chọn lại ghế), 409 `TRIP_CLOSED` (phơi đã khởi hành / hủy), 422 dữ liệu sai.
  8. `GET /public/tickets/lookup?ticket_no&phone` → cùng hình dạng vé ở mục 7; 404 `NOT_FOUND` khi không khớp (KHÔNG phân biệt sai mã / sai SĐT).
- **Cần xác nhận:**
  - Vé đặt online ở trạng thái `hold` hay trạng thái khác? Hạn giữ chỗ bao lâu, ai thu tiền / xác nhận `sold`? (Frontend chỉ hiện "đang giữ chỗ đến <hold_until>", không có thanh toán trực tuyến.)
  - Giới hạn số ghế một lần đặt: frontend tạm chặn 6 ghế (`MAX_SEATS_PER_BOOKING` ở [entities/storefront/model/lib.ts](entities/storefront/model/lib.ts)); backend quyết định giới hạn thật.
  - Chống lạm dụng endpoint công khai (rate limit theo IP / SĐT, captcha nếu cần), vì ai cũng giữ được ghế không cần đăng nhập.
  - SĐT backend chuẩn hoá `0xxxxxxxxx` (frontend đã gửi dạng người nhập, đã kiểm 9–11 số). Khách đặt có `ticket.customer_id` chỉ gắn sau khi xác thực OTP (ERD_KhachHang) — làm cùng phần đăng ký sau.
  - Phát thông báo realtime cho màn nhân viên khi khách đặt / giữ ghế (như đặt vé quầy).
- **Frontend liên quan:** [entities/storefront/](entities/storefront/), [widgets/customer-layout/](widgets/customer-layout/), [features/trip-search/](features/trip-search/), [pages/customer-home/](pages/customer-home/), [pages/customer-booking/](pages/customer-booking/), [pages/customer-lookup/](pages/customer-lookup/).
- **Khi backend xong, frontend sẽ:** tắt dữ liệu giả, đối chiếu tên trường JSON thật và mã lỗi, chỉnh nếu hợp đồng đổi.

### C30. Thông báo tuyển dụng (Admin) và trang Tuyển dụng của khách: API `recruitment_posts`
- **Trạng thái:** Chưa làm · **Ghi ngày:** 2026-11-30
- **Việc frontend đã làm (Plan/ERD_TuyenDung):**
  - Admin: Nhân sự › Thông báo tuyển dụng (`/admin/nhan-su/tuyen-dung`): bảng + lọc (từ khoá, khối, trạng thái), thêm / sửa bài (ảnh, mô tả ngắn, nội dung chi tiết có định dạng), ẩn / hiện, đánh dấu Tin nổi bật, xoá một và nhiều bài.
  - Khách: `/khach/tuyen-dung` (theo khối `?khoi=office|driver`, Tin nổi bật + Tất cả) và `/khach/tuyen-dung/:id` (bài đầy đủ + tin khác). Chạy thử bằng `VITE_DEV_MOCK_DATA=true`.
- **Đề nghị (hợp đồng ở [entities/recruitment/api/recruitmentApi.ts](entities/recruitment/api/recruitmentApi.ts), JSON snake_case theo cột `recruitment_posts`):**
  1. `GET /admin/recruitment-posts` → `[{ id, title, category, excerpt, content, image, date, status, featured }]` (mọi trạng thái, mới nhất trước).
  2. `POST /admin/recruitment-posts` body `{ id, title, category, excerpt, content, image, date, status, featured }`; `id` dạng `rc_xxxx` do frontend sinh (ERD), trùng → 409.
  3. `PATCH /admin/recruitment-posts/:id`: đủ trường của form, hoặc riêng `{ status }` / `{ featured }`. `DELETE /admin/recruitment-posts/:id`. `POST /admin/recruitment-posts/delete-many { ids }` → `{ results: [{ id, ok, error? }] }` (A3).
  4. `GET /public/recruitment-posts[?category=office|driver]` → danh sách bài `status = 'active'`, mới nhất trước, KHÔNG kèm `content`. `GET /public/recruitment-posts/:id` → bài đầy đủ; bài ẩn / không có → 404 `NOT_FOUND`. Hai API này không cần đăng nhập.
  5. Ghi `activity_logs` (entity `recruitment_post`, action create / update / delete, `before` / `after`) cho mọi thao tác ghi của Admin, kể cả ẩn / hiện và nổi bật.
- **Cần xác nhận:**
  - **Khoá quyền:** danh mục 27 khoá chưa có khoá cho Thông báo tuyển dụng. Frontend tạm gắn `manage_hr` ([access.ts](entities/session/model/access.ts)). Đề nghị khoá riêng (vd `manage_recruitment`); chủ chốt rồi frontend đổi một dòng.
  - **Lọc HTML khi lưu:** `content` là HTML do trình soạn thảo của frontend tạo (thẻ p, h2–h4, ul, ol, li, strong, em, u, a, br, blockquote, bảng cơ bản). Frontend luôn lọc theo danh sách cho phép trước khi hiển thị cho khách, nhưng backend PHẢI lọc lại khi lưu (bỏ script, iframe, `on*`, `javascript:`).
  - **Ảnh:** `image` là data URL JPEG (frontend thu nhỏ cạnh dài ≤ 1280px, thường vài trăm KB); giới hạn kích thước ở backend (frontend chặn > ~2,8 triệu ký tự). Đề nghị kiểm `data:image/(png|jpeg|gif|webp)`. Nếu muốn lưu file thay vì data URL thì đổi hợp đồng.
  - **Giới hạn độ dài:** frontend chặn tiêu đề ≤ 200, mô tả ngắn ≤ 300 ký tự; backend lặp lại đúng bộ này.
  - **Danh sách công khai không kèm `content`** (nhẹ); nếu muốn kèm thì báo để frontend không cần gọi lại chi tiết khi bấm vào thẻ.
- **Frontend liên quan:** [entities/recruitment/](entities/recruitment/), [pages/admin-recruitment/](pages/admin-recruitment/), [pages/customer-recruitment/](pages/customer-recruitment/), [shared/ui/RichText/](shared/ui/RichText/), [shared/lib/sanitizeHtml.ts](shared/lib/sanitizeHtml.ts).
- **Khi backend xong, frontend sẽ:** tắt dữ liệu giả, đối chiếu tên trường JSON thật và mã lỗi, đổi khoá quyền nếu có khoá riêng.
