import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// Khi chạy dev, nếu đặt VITE_API_PROXY_TARGET (vd http://localhost:8080) thì mọi request tới
// /api được chuyển tiếp sang backend. Frontend và backend vì vậy cùng origin, nên cookie phiên
// httpOnly hoạt động mà không cần cấu hình CORS.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxyTarget = env.VITE_API_PROXY_TARGET;

  return {
    plugins: [react()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
    },
    server: {
      port: 5173,
      proxy: proxyTarget ? { '/api': { target: proxyTarget, changeOrigin: true } } : undefined,
    },
    // Chế độ e2e (playwright.config.ts): build kèm trang thử của E2E ra dist-e2e. Bản build thường chỉ có index.html.
    build:
      mode === 'e2e'
        ? {
            outDir: 'dist-e2e',
            rollupOptions: {
              input: {
                main: fileURLToPath(new URL('index.html', import.meta.url)),
                nestedModals: fileURLToPath(new URL('e2e/harness/nested-modals.html', import.meta.url)),
              },
            },
          }
        : undefined,
  };
});
