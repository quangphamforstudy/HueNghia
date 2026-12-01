import { defineConfig, devices } from '@playwright/test';

/**
 * E2E trên STACK THẬT (`npm run test:e2e:real`): trình duyệt → bản build production của frontend → proxy /api → backend NestJS → PostgreSQL đã seed.
 * Khác playwright.config.ts (giả lập toàn bộ /api). Cần: Docker DB đang chạy, `npm run db:seed` ở src/backend, backend đã build (`npm run build`).
 * Mật khẩu admin: Admin12345 (đổi bằng E2E_ADMIN_PASSWORD). Backend chạy cổng 8091 và frontend cổng 5175 để không đụng bản đang dùng.
 * Chạy tuần tự (1 worker): các test chia sẻ dữ liệu trong cùng DB.
 */
export default defineConfig({
  testDir: './e2e/real',
  testMatch: '**/*.real.ts',
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  reporter: 'list',
  // SLOWMO=300 (ms giữa các thao tác) + `--headed` để xem trình duyệt chạy từng bước.
  use: { baseURL: process.env.REAL_BASE ?? 'http://localhost:5175', trace: 'retain-on-failure', launchOptions: { slowMo: Number(process.env.SLOWMO ?? 0) } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.REAL_BASE
    ? undefined
    : [
        {
          command: 'node dist/main.js',
          cwd: '../backend',
          env: { PORT: '8091' },
          url: 'http://localhost:8091/api/admin/price-frames', // 401 khi chưa đăng nhập = đã sẵn sàng
          reuseExistingServer: true,
          timeout: 60_000,
        },
        {
          command: 'npx vite build --outDir node_modules/.cache/dist-real && npx vite preview --outDir node_modules/.cache/dist-real --port 5175 --strictPort',
          env: { VITE_API_PROXY_TARGET: 'http://localhost:8091' },
          url: 'http://localhost:5175',
          reuseExistingServer: true,
          timeout: 180_000,
        },
      ],
});
