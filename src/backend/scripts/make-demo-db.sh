#!/bin/sh
# Tạo DB mẫu để test tay / test tự động: huenghia_demo = DB sạch + migration + seed (đủ phơi, vé, kết ca, tài khoản theo vai trò).
# Cần: docker compose up -d db; chạy từ src/backend. DB cũ cùng tên bị xóa.
set -e
DB=${1:-huenghia_demo}
docker exec huenghia-db-1 psql -U huenghia -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
export DATABASE_URL=postgresql://huenghia:huenghia@localhost:5433/$DB
export SEED_ADMIN_PASSWORD=${SEED_ADMIN_PASSWORD:-Admin12345}
npx prisma migrate deploy
npx tsx prisma/seed.ts
echo "Xong: $DB. Chạy API: PORT=8092 DATABASE_URL=$DATABASE_URL node dist/main.js"
