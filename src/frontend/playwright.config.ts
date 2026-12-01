import { defineConfig, devices } from '@playwright/test';

/**
 * Kiểm thử E2E trên trình duyệt (`npm run test:e2e`). Mọi request /api được giả lập trong từng test (e2e/support/api.ts) —
 * không cần backend. Chạy trên BẢN BUILD production (vite build --mode e2e + vite preview, cổng 5174), không phải dev server:
 * dev server biên dịch từng module cho mỗi trang nên khi nhiều worker chạy song song, request bị trễ quá 15s (giới hạn chờ API)
 * → app coi như chưa đăng nhập. Bản build còn đảm bảo dữ liệu giả của dev không lọt vào (cờ VITE_DEV_* chỉ có tác dụng ở dev).
 * CI truyền thêm `--forbid-only --reporter=github` qua dòng lệnh.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx vite build --mode e2e && npx vite preview --mode e2e --port 5174 --strictPort',
    url: 'http://localhost:5174',
    // Không dùng lại server có sẵn: có thể đang phục vụ bản build cũ → kết quả sai.
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
