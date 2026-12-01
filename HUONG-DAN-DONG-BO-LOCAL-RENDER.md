# Đồng bộ database local với PostgreSQL Render

Tài liệu này dành cho project Huệ Nghĩa khi PostgreSQL local chạy bằng Docker và API
đang chạy trên Render.

## Nguyên tắc quan trọng

- Database local và PostgreSQL Render là hai database độc lập.
- Chạy `npm run db:seed` ở local **không** tự cập nhật Render.
- Không dùng pipeline `pg_dump | psql` trong PowerShell cho dữ liệu tiếng Việt.
  Pipeline này có thể làm hỏng Unicode thành dấu `?`.
- Dùng định dạng dump custom (`pg_dump -Fc`) và `pg_restore` để giữ nguyên Unicode.
- `--clean --if-exists` sẽ xóa dữ liệu hiện có trên Render. Chỉ dùng khi Render
  được phép thay thế hoàn toàn.
- Không commit `render-db.env`, file dump hoặc bất kỳ URL database nào.

## Chuẩn bị chung

### 1. Khởi động PostgreSQL local

Từ thư mục gốc repository:

```powershell
docker compose up -d db
```

Kiểm tra container:

```powershell
docker compose ps db
```

### 2. Tạo `render-db.env` ( phần này t có sẵn r m khỏi làm qua bước 3 lun)

Tạo file `render-db.env` ở thư mục gốc repository:

```env
DATABASE_URL=postgresql://<external-user>:<password>@<external-host>/<database>
```

Lấy **External Database URL** từ Render PostgreSQL → **Connect**.
Không dùng Internal Database URL trên máy local.

Thêm file vào exclude cục bộ của Git:

```powershell
Add-Content .git/info/exclude "render-db.env"
```

Kiểm tra file không bị Git theo dõi:

```powershell
git status --short -- render-db.env
```

### 3. Kiểm tra kết nối Render

```powershell
docker run --rm `
  --env-file .\render-db.env `
  postgres:16 `
  sh -c 'psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_user;"'
```

Nếu lệnh không trả lỗi, Docker đã kết nối được PostgreSQL Render.

---

## Trường hợp 1: Seed toàn bộ database local lên Render một lần

Dùng trường hợp này khi database Render mới hoặc dữ liệu Render có thể bị thay thế
hoàn toàn bằng database local.

### Bước 1: Seed database local

Nếu API local chạy trong Docker:

```powershell
docker compose exec api npx tsx prisma/seed.ts
```


Kiểm tra nhanh local có dữ liệu:

```powershell
docker compose exec -T db psql `
  -U huenghia `
  -d huenghia `
  -c "SELECT count(*) AS users FROM users; SELECT count(*) AS tickets FROM tickets;"
```

### Bước 2: Tạo dump custom trong container local

Không ghi dump qua PowerShell pipeline. Tạo file trực tiếp trong container:

```powershell
docker compose exec -T db pg_dump `
  -Fc `
  -U huenghia `
  -d huenghia `
  -f /tmp/huenghia.dump
```

Lấy file dump ra thư mục hiện tại:

```powershell
$dbContainer = docker compose ps -q db
docker cp "${dbContainer}:/tmp/huenghia.dump" .\huenghia.dump
```

### Bước 3: Kiểm tra dump trước khi restore

```powershell
docker run --rm `
  -v "${PWD}\huenghia.dump:/tmp/huenghia.dump:ro" `
  postgres:16 `
  pg_restore --list /tmp/huenghia.dump
```

### Bước 4: Backup Render trước khi xóa bỏ qua đi ko qtrong

Tạo một bản backup riêng nếu database Render có dữ liệu cần giữ:

```powershell
docker run --rm `
  --env-file .\render-db.env `
  postgres:16 `
  sh -c 'pg_dump "$DATABASE_URL" -Fc -f /tmp/render-before-restore.dump'
```

Lệnh trên chỉ tạo file trong container tạm. Nếu cần giữ backup, dùng volume hoặc
`docker cp` từ một container đang chạy thay vì gửi dữ liệu qua PowerShell.

### Bước 5: Xóa Render và restore toàn bộ local

```powershell
docker run --rm `
  --env-file .\render-db.env `
  -v "${PWD}\huenghia.dump:/tmp/huenghia.dump:ro" `
  postgres:16 `
  sh -c 'pg_restore --clean --if-exists --no-owner --no-acl --dbname="$DATABASE_URL" /tmp/huenghia.dump'
```

Chờ lệnh kết thúc với exit code `0`. Nếu có lỗi, không tiếp tục deploy cho đến khi
đọc và xử lý lỗi đó.

### Bước 6: Đồng bộ migration với source code

Sau khi restore, chạy migration bằng source code hiện tại:

```powershell
docker run --rm `
  --env-file .\render-db.env `
  -v "${PWD}\src\backend:/app" `
  -w /app `
  node:24-slim `
  sh -c "apt-get update -qq && apt-get install -y -qq openssl >/dev/null && npm install && npx prisma generate && npx prisma migrate deploy"
```

Thông thường lệnh sẽ trả:

```text
No pending migrations to apply.
```

### Bước 7: Kiểm tra dữ liệu Unicode

```powershell
docker run --rm `
  --env-file .\render-db.env `
  postgres:16 `
  sh -c 'psql "$DATABASE_URL" -X -c "SELECT username FROM users LIMIT 5;"'
```

Kiểm tra thêm một chuỗi tiếng Việt nghiệp vụ:

```powershell
docker run --rm `
  --env-file .\render-db.env `
  postgres:16 `
  sh -c 'psql "$DATABASE_URL" -X -c "SELECT guest_type, count(*) FROM tickets GROUP BY guest_type;"'
```

Các giá trị phải giữ nguyên dấu, ví dụ:

```text
Khách trạm
Trung chuyển
Rước đường
```

### Bước 8: Redeploy API Render

Sau khi restore, redeploy service `huenghia-api` trên Render để API khởi động lại
và dùng database mới. Sau đó kiểm tra đăng nhập và các màn hình chính.

### Bước 9: Dọn file tạm

```powershell
Remove-Item .\huenghia.dump
```

---

## Trường hợp 2: Các lần sau thêm dữ liệu mẫu ở local

Có hai cách. Chọn theo việc Render có dữ liệu production cần giữ hay không.

### Cách 2A: Render chỉ là môi trường demo, cho phép thay thế toàn bộ

Đây là cách đơn giản và ít rủi ro về foreign key nhất:

1. Seed hoặc chỉnh dữ liệu ở local.
2. Tạo `huenghia.dump` bằng `pg_dump -Fc`.
3. Restore với `pg_restore --clean --if-exists`.
4. Chạy `prisma migrate deploy`.
5. Redeploy API.

Lặp lại các bước ở Trường hợp 1 từ **Bước 2** đến **Bước 9**.

Không dùng cách này nếu người dùng đã tạo dữ liệu mới trên Render, vì dữ liệu đó
sẽ bị xóa.

### Cách 2B: Giữ dữ liệu Render và chỉ chạy seed bổ sung

Nếu chỉ muốn thêm dữ liệu mẫu, có thể chạy seed trực tiếp vào Render bằng
`DATABASE_URL` của Render, không cần dump local:

```powershell
docker run --rm `
  --env-file .\render-db.env `
  -e SEED_ADMIN_USERNAME=admin `
  -e SEED_ADMIN_PASSWORD="Không-dùng-để-ghi-đè-mật-khẩu" `
  -e SEED_DEMO=0 `
  -v "${PWD}\src\backend:/app" `
  -w /app `
  node:24-slim `
  sh -c "apt-get update -qq && apt-get install -y -qq openssl >/dev/null && npm install && npx prisma generate && npx prisma migrate deploy && npx tsx prisma/seed.ts"
```

Lưu ý:

- Seed chạy trực tiếp vào Render, không phải local.
- `SEED_ADMIN_PASSWORD` chỉ tạo mật khẩu khi chưa có admin root; không ghi đè
  mật khẩu admin đã tồn tại.
- Chỉ dùng cách này khi các hàm seed liên quan đã được viết idempotent.
- Một số seed nghiệp vụ có thể tạo thêm dữ liệu demo hoặc cần dữ liệu phụ thuộc.
- Không chạy lặp nhiều lần nếu chưa kiểm tra seed có `upsert`/kiểm tra tồn tại.

### Cách 2C: Đồng bộ một nhóm bảng cụ thể từ phần này đổ xuống đ qtrong lắm khỏi đc cg oke

Không nên dùng `pg_dump --data-only` cho toàn bộ database production nếu không
hiểu rõ thứ tự khóa ngoại, sequence, trigger và dữ liệu phụ thuộc.

Nếu cần đồng bộ một nhóm bảng, hãy:

1. Xác định chính xác bảng và quan hệ phụ thuộc.
2. Backup Render trước.
3. Dùng script SQL/seed riêng có `upsert`.
4. Chạy script trực tiếp với `DATABASE_URL` Render.
5. Kiểm tra số lượng bản ghi và sequence sau khi chạy.

Không sao chép trực tiếp ID hoặc dữ liệu từ local vào Render nếu các bảng liên
quan đã có dữ liệu khác, vì có thể gây trùng khóa hoặc sai quan hệ.

---

## Cách tránh lỗi Unicode

### Không dùng

```powershell
pg_dump ... | docker run ... psql ...
```

Đặc biệt tránh cách này khi terminal hoặc pipeline PowerShell không giữ UTF-8.

### Nên dùng

```text
pg_dump -Fc
docker cp
pg_restore
```

Định dạng custom giữ dữ liệu nhị phân, không để PowerShell diễn giải lại chuỗi
tiếng Việt.

### Kiểm tra encoding database

```powershell
docker run --rm `
  --env-file .\render-db.env `
  postgres:16 `
  sh -c 'psql "$DATABASE_URL" -X -c "SELECT current_database(), pg_encoding_to_char(encoding) FROM pg_database WHERE datname = current_database();"'
```

Kết quả cần là:

```text
UTF8
```

Nếu dữ liệu đã bị lưu thành dấu `?`, đổi encoding database sau đó không khôi phục
được ký tự gốc. Khi đó phải restore lại từ bản local còn đúng Unicode.

---

## Checklist sau mỗi lần đồng bộ

- [ ] Đã backup Render nếu dữ liệu cần giữ.
- [ ] Đã dùng `pg_dump -Fc`, không dùng pipe text.
- [ ] Restore kết thúc với exit code `0`.
- [ ] Đã chạy `prisma migrate deploy`.
- [ ] Đã redeploy/restart API Render.
- [ ] `users` có tài khoản đăng nhập.
- [ ] Các giá trị tiếng Việt không biến thành `?`.
- [ ] `guest_type` chỉ gồm `Khách trạm`, `Trung chuyển`, `Rước đường`.
- [ ] Đã xóa file dump và không commit `render-db.env`.
