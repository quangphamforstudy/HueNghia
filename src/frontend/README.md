# Frontend Huệ Nghĩa

Giao diện quản trị nhà xe Huệ Nghĩa: React 18 + TypeScript (strict) + Vite, React Router 6. Không dùng thư viện state hay data-fetching ngoài.

## Chạy

```bash
npm install
cp .env.example .env.local   # rồi bật các cờ cần dùng (xem bên dưới)
npm run dev                  # http://localhost:5173
```

### Biến môi trường (`.env.local`)

| Biến | Ý nghĩa |
|---|---|
| `VITE_API_BASE_URL` | Gốc API, mặc định `/api` (cùng origin, cookie phiên httpOnly). |
| `VITE_API_PROXY_TARGET` | Chỉ khi `npm run dev`: chuyển `/api` sang backend (vd `http://localhost:8080`). |
| `VITE_DEV_MOCK_SESSION=true` | Chỉ ở dev: bỏ qua đăng nhập, dùng phiên **admin gốc giả** (không có mật khẩu, không tồn tại ở backend). |
| `VITE_DEV_MOCK_DATA=true` | Chỉ ở dev: Trạm/Tuyến xe, Nhân viên, Loại nhân viên, Tài khoản dùng **dữ liệu giả trong bộ nhớ** (F5 là về ban đầu). |

Lưu ý:
- Hai cờ `VITE_DEV_*` không có tác dụng trong bản build production (`import.meta.env.DEV`), dữ liệu giả không nằm trong `dist/`.
- Tài khoản tạo ở trang Tài khoản khi bật `VITE_DEV_MOCK_DATA` chỉ nằm trong trình duyệt → **không đăng nhập được** bằng backend thật.
- Bật phiên giả mà trang gọi API backend thật (vd Tuyến xe gọi `/admin/vehicle-types`): backend trả 401 vì không biết phiên giả — app KHÔNG đăng xuất
  (chỉ ở dev với phiên giả), lỗi hiện tại trang. Muốn chạy với backend thật: tắt cả hai cờ và đặt `VITE_API_PROXY_TARGET`.

## Lệnh

| Lệnh | Việc |
|---|---|
| `npm run check` | Typecheck + ESLint (kèm luật FSD) + unit test (Vitest). Chạy trước mỗi commit. |
| `npm run build` | Typecheck + build production ra `dist/`. |
| `npm run test:e2e` | Kiểm thử E2E (Playwright) trên bản build. Lần đầu: `npx playwright install chromium`. |
| `npm run format -- <file...>` | Định dạng file bằng Prettier (`.prettierrc.json`). Code cũ chưa định dạng hàng loạt: định dạng dần các file mình sửa. |

CI (`.github/workflows/frontend.yml`) chạy `check` + `build` và E2E khi có thay đổi trong `src/frontend`.

## Cấu trúc (Feature-Sliced Design)

```
app/       khởi động, router + guard, provider phiên, đăng ký dữ liệu giả dev
pages/     mỗi màn hình một slice (admin-staff, admin-accounts, ...); trang Admin tải theo route (React.lazy)
widgets/   admin-layout — khung Admin (topbar, sidebar, menu theo quyền)
features/  thao tác người dùng: auth-by-username, change-password, logout, hr-delegation (trần ủy quyền),
           edit-employee, change-employee-status, edit-account, lock-account
entities/  session (phiên, quyền), staff, account, network (trạm/tuyến), pricing (giá theo cặp trạm + loại xe, khung giá), trip (phơi xe, phơi mẫu), ticket (đặt / bán vé), transport (xe/ghế), activity-log
shared/    api (httpClient, DTO, hooks), ui (AdminKit), lib, config
```

Luật (ESLint `eslint.config.js` cưỡng chế):
1. Chỉ import từ tầng thấp hơn: `app > pages > widgets > features > entities > shared`.
2. Không import chéo giữa các slice cùng tầng (entity này không import entity kia).
3. Import slice khác chỉ qua Public API `index.ts` (`@/entities/staff`, không `@/entities/staff/api/...`).

Phân trang: mọi danh sách phẳng dùng thanh `TableFooter` (shared/ui) + hook `usePaged` (shared/lib) — đổi bộ lọc về trang 1, tải lại giữ trang,
STT liên tục; ô đầu bảng "Chọn tất cả trong trang" chỉ chọn dòng của trang đó, lựa chọn giữ qua các trang. Trạm xe / Tuyến xe (sắp thứ tự ▲▼)
cố ý không phân trang. Nhật ký phân trang ở backend (limit/offset).

Quy ước: comment tiếng Việt; alias `@/<tầng>/<slice>`; DTO đọc an toàn bằng `req*` / `opt*` (`shared/api/dto.ts`) — sai hình dạng thì ném lỗi
kèm tên trường, không âm thầm thành 0 / ''; frontend không tự sinh mã chính thức (mã NV, mã loại) — backend cấp.

## Chạy với backend

Backend (`src/backend`, NestJS + Prisma + PostgreSQL trong Docker) đã có đủ API cho mọi màn hiện có: Trạm/Tuyến xe, Nhân viên, Loại nhân viên,
Tài khoản, Thiết lập vận tải, Nhật ký. **Riêng Quản lý giá** (`/admin/price-frames`, Plan/ERD_Gia.mmd) và **Phơi xe** (`/admin/trips`, `/admin/trip-templates`,
`/admin/cancel-reasons`, Plan/ERD_Phoi) và **Đặt vé** (`/booking/*`, Plan/ERD_DatVe giai đoạn 1 — khu Đặt vé toàn màn hình `widgets/booking-layout` gồm `/dat-ve` Quản lý vé, `/dat-ve/lich-su`, `/dat-ve/phoi-xe` (dùng lại trang Phơi xe Admin), `/dat-ve/trung-chuyen`; mở từ menu Vận hành vé > Đặt vé) mới có ở frontend:
hợp đồng đề xuất nằm ở `entities/pricing/api/pricingApi.ts`, `entities/trip/api/tripApi.ts` và `entities/ticket/api/ticketApi.ts`, chạy thử bằng `VITE_DEV_MOCK_DATA=true` (Thiết lập vận tải có dữ liệu giả chỉ đọc để chọn loại xe / xe / tài xế). Cách dùng frontend với backend thật:

1. Backend chạy ở cổng 8080. `chay-web.bat` mỗi lần bật backend đều tự chạy `prisma migrate deploy` + `prisma generate`
   (backend đang chạy sẵn thì bỏ qua — vừa pull code mới thì đóng cửa sổ backend rồi chạy lại). Tự chạy `npm run dev` trong `src/backend`
   thì **sau mỗi lần pull code backend mới** phải tự chạy `npm install`, `npx prisma migrate deploy`, `npx prisma generate`
   — thiếu bước này thì cơ sở dữ liệu cũ hơn code và đăng nhập lỗi 500.
2. `.env.local` của frontend: `VITE_API_PROXY_TARGET=http://localhost:8080`, `VITE_DEV_MOCK_DATA=false`, `VITE_DEV_MOCK_SESSION=false`; khởi động lại `npm run dev`.
3. Tài khoản mẫu do `npm run db:seed` tạo dùng mật khẩu chung `Demo12345` (vd `ha.hr` — nhân sự); admin gốc tạo lần đầu bằng `SEED_ADMIN_PASSWORD`.

## Dữ liệu giả khi dev (chạy không cần backend)

Dùng khi làm giao diện mà không chạy backend. Một cơ chế duy nhất: bộ chặn request (`setRequestInterceptor`) đăng ký ở `app/index.tsx`,
ghép kho cục bộ của từng entity (`entities/network/api/mock`, `entities/staff/api/*Store.ts`, `entities/account/api/accountStore.ts`).
Kho nào nhận đường dẫn thì trả lời, không kho nào nhận thì request đi tới backend thật. Các kho nạp động nên không vào bản build.
Không thêm dữ liệu nghiệp vụ giả ngoài cơ chế này.

## Phân quyền

- Quyền hiệu lực lấy từ `session.permissions` (`GET /auth/session`); admin gốc có mọi quyền. Hàm: `entities/session/model/access.ts`
  (`hasPermission`, `canAccessPath`, danh mục 27 key theo ERD).
- **Thêm trang Admin mới**: thêm route ở `app/router/AppRouter.tsx`, mục menu ở `widgets/admin-layout/model/navigation.tsx` và một dòng
  `[đường dẫn, quyền]` vào `ADMIN_PAGE_PERMISSIONS`. Thiếu dòng này thì chỉ admin gốc vào được (an toàn mặc định). Chưa có key quyền thì ghi TODO, không tự đặt key.
- Trần ủy quyền của nhân sự (chỉ trao quyền admin cho phép) và nhóm được bảo vệ: `features/hr-delegation`, `entities/staff/model/delegation.ts`.
- Frontend chỉ ẩn / chặn giao diện — backend bắt buộc kiểm quyền ở từng API.

## Kiểm thử

- **Unit** (`*.test.ts(x)`, Vitest): logic thuần, DTO, hợp đồng API (`shared/api/apiContract.test.ts`).
- **E2E** (`e2e/*.e2e.ts`, Playwright): giả lập toàn bộ `/api` bằng `mockApi()` trong `e2e/support/api.ts`, dữ liệu mẫu ở `e2e/support/fixtures.ts`.
  Mỗi test tự đặt phiên (`/auth/session`) nên kiểm được theo từng loại tài khoản. Test nên kiểm cả request gửi đi (`api.writes`), không chỉ giao diện.
  Chạy trên bản build (`vite build --mode e2e` + `vite preview`, cổng 5174) — dev server chạy song song nhiều worker dễ quá tải làm request giả trễ quá 15s.
