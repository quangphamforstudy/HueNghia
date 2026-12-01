import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ADMIN_PASSWORD, PRICING, login, waitApiQuiet } from './support';

/**
 * Đo thời gian hiển thị trên stack thật (không kiểm đúng sai, chỉ đặt ngưỡng rộng để bắt hồi quy lớn).
 * Chạy: npm run test:e2e:real -- perf   (đổi REAL_BASE=http://localhost:5173 để đo dev server).
 * Mỗi trang: tải lạnh (context mới, không cache) rồi tải nóng (có cache), N lần mỗi kiểu → trung vị.
 */
const N = Number(process.env.PERF_RUNS ?? 5);
const PAGES: [string, string, string][] = [
  ['Quản lý giá', PRICING, 'tbody tr'],
  ['Tuyến xe', '/admin/quan-ly-van-tai/tuyen-xe', 'tbody tr'],
  ['Loại xe', '/admin/quan-ly-van-tai/loai-xe', 'tbody tr'],
];
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

interface Sample {
  rows: number; // goto → dòng bảng đầu tiên hiện
  ttfb: number;
  dcl: number;
  load: number;
  fcp: number;
  apiMax: number;
  apiCount: number;
  apiTotal: number;
  jsKb: number;
  reqs: number;
}

async function measure(page: Page, path: string, rowSel: string): Promise<Sample> {
  const api: number[] = [];
  let bytes = 0;
  let reqs = 0;
  const starts = new Map<string, number>();
  page.on('request', (r) => starts.set(r.url(), performance.now()));
  page.on('requestfinished', async (r) => {
    reqs++;
    const t = starts.get(r.url());
    if (new URL(r.url()).pathname.startsWith('/api/') && t) api.push(performance.now() - t);
    const sizes = await r.sizes().catch(() => null);
    if (sizes && /\.js(\?|$)/.test(r.url())) bytes += sizes.responseBodySize;
  });
  const t0 = performance.now();
  await page.goto(path);
  await page.locator(rowSel).first().waitFor({ state: 'visible', timeout: 30_000 });
  const rows = performance.now() - t0;
  await waitApiQuiet(page); // không dùng networkidle: luồng SSE /api/events luôn mở
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
    return { ttfb: n.responseStart, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, fcp };
  });
  page.removeAllListeners('request');
  page.removeAllListeners('requestfinished');
  return { rows, ...nav, apiMax: Math.max(0, ...api), apiCount: api.length, apiTotal: api.reduce((a, b) => a + b, 0), jsKb: bytes / 1024, reqs };
}

test.describe.configure({ mode: 'serial' });

test('thời gian đăng nhập', async ({ page }) => {
  const t0 = performance.now();
  await login(page, 'admin', ADMIN_PASSWORD);
  const ms = performance.now() - t0;
  console.log(`\n[perf] đăng nhập (mở /login → vào trang đích): ${ms.toFixed(0)} ms`);
  if (!process.env.REAL_BASE) expect(ms).toBeLessThan(10_000); // dev server (REAL_BASE) chỉ để đo, không đặt ngưỡng
});

for (const [name, path, rowSel] of PAGES) {
  test(`hiển thị trang ${name}`, async ({ page, context, browser }) => {
    await login(page, 'admin', ADMIN_PASSWORD);
    const warm: Sample[] = [];
    for (let i = 0; i < N; i++) warm.push(await measure(page, path, rowSel));

    const state = await context.storageState();
    const cold: Sample[] = [];
    for (let i = 0; i < N; i++) {
      const ctx = await browser.newContext({ storageState: state });
      const p = await ctx.newPage();
      cold.push(await measure(p, path, rowSel));
      await ctx.close();
    }
    const row = (label: string, xs: Sample[]) =>
      `  ${label}: dòng đầu hiện ${median(xs.map((x) => x.rows)).toFixed(0)} ms | TTFB ${median(xs.map((x) => x.ttfb)).toFixed(0)} | FCP ${median(xs.map((x) => x.fcp)).toFixed(0)} | DCL ${median(xs.map((x) => x.dcl)).toFixed(0)} | load ${median(xs.map((x) => x.load)).toFixed(0)} | ${median(xs.map((x) => x.apiCount))} API (chậm nhất ${median(xs.map((x) => x.apiMax)).toFixed(0)} ms, tổng ${median(xs.map((x) => x.apiTotal)).toFixed(0)} ms) | JS ${median(xs.map((x) => x.jsKb)).toFixed(0)} KB | ${median(xs.map((x) => x.reqs))} request`;
    console.log(`\n[perf] ${name} (trung vị ${N} lần)\n${row('lạnh', cold)}\n${row('nóng', warm)}`);
    if (!process.env.REAL_BASE) expect(median(cold.map((x) => x.rows))).toBeLessThan(5000);
  });
}
