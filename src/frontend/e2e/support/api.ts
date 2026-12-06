import { expect } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

/** Một request ghi (POST/PATCH/DELETE) trang đã gửi. */
export interface ApiWrite {
  method: string;
  path: string;
  body: unknown;
}

type ReadMode = 'ok' | 'hold' | 'fail';

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * Giả lập toàn bộ /api cho một trang: GET trả `data[path]` (không có → 404, như "chưa có API"); request ghi được ghi lại và trả 200
 * (hoặc theo `onWrite`). `setMode(path, 'hold' | 'fail')` để treo / làm lỗi một truy vấn đọc; `holdWrites` treo mọi request ghi.
 * Chỉ chặn đường dẫn bắt đầu bằng /api/ — không chặn nhầm file mã nguồn Vite phục vụ (vd /shared/api/index.ts).
 */
export async function mockApi(
  page: Page,
  data: Record<string, unknown>,
  opts: { holdWrites?: boolean; onWrite?: (w: ApiWrite) => { status: number; body?: unknown } | undefined } = {},
) {
  const modes = new Map<string, ReadMode>();
  const gets = new Map<string, number>();
  const writes: ApiWrite[] = [];
  const heldReads: { route: Route; body: unknown }[] = [];
  const heldWrites: Route[] = [];

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    if (req.method() !== 'GET') {
      let body: unknown = null;
      try {
        body = req.postDataJSON();
      } catch {
        body = req.postData();
      }
      const w = { method: req.method(), path, body };
      writes.push(w);
      if (opts.holdWrites) return void heldWrites.push(route);
      const custom = opts.onWrite?.(w);
      return route.fulfill(json(custom?.status ?? 200, custom?.body ?? bulkOk(path, body)));
    }
    gets.set(path, (gets.get(path) ?? 0) + 1);
    // GET theo id (A4: /admin/routes/:id, /admin/employees/:id…): không khai riêng thì lấy phần tử cùng id trong danh sách `data[<cha>]`.
    const byId = /^(.*)\/(\d+)$/.exec(path);
    if (!(path in data) && byId && Array.isArray(data[byId[1]])) {
      const one = (data[byId[1]] as { id?: unknown }[]).find((x) => String(x.id) === byId[2]);
      return route.fulfill(one ? json(200, one) : json(404, { error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } }));
    }
    if (!(path in data)) return route.fulfill(json(404, {}));
    const mode = modes.get(path) ?? 'ok';
    if (mode === 'hold') return void heldReads.push({ route, body: data[path] });
    if (mode === 'fail') return route.fulfill(json(500, { error: { code: 'INTERNAL', message: 'Máy chủ lỗi.' } }));
    // Danh sách nhân viên phân trang như backend thật (GET /admin/employees?limit&offset&q): lọc theo q, cắt trang, header X-Total-Count.
    if (path === '/admin/employees' && Array.isArray(data[path])) {
      const params = new URL(req.url()).searchParams;
      const q = (params.get('q') ?? '').trim().toLowerCase();
      const hit = (e: Record<string, unknown>) => [e.employee_code, e.full_name, e.phone_number, e.username].some((v) => typeof v === 'string' && v.toLowerCase().includes(q));
      const matched = (data[path] as Record<string, unknown>[]).filter((e) => !q || hit(e));
      if (params.has('limit') || q) {
        const limit = Number(params.get('limit') ?? matched.length);
        const offset = Number(params.get('offset') ?? 0);
        return route.fulfill({ ...json(200, matched.slice(offset, offset + limit)), headers: { 'X-Total-Count': String(matched.length) } });
      }
    }
    return route.fulfill(json(200, data[path]));
  });

  return {
    writes,
    gets: (path: string) => gets.get(path) ?? 0,
    setMode: (path: string, mode: ReadMode) => void modes.set(path, mode),
    /** Trả các truy vấn đọc đang treo. */
    releaseReads: async () => {
      for (const { route, body } of heldReads.splice(0)) await route.fulfill(json(200, body));
    },
    /** Trả các request ghi đang treo (thành công). */
    releaseWrites: async () => {
      for (const route of heldWrites.splice(0)) await route.fulfill(json(200, {}));
    },
  };
}

/** Mở menu "Cập nhật ▾" của dòng có chữ `rowText` rồi chọn `item`. */
export async function rowMenu(page: Page, rowText: string, item: string) {
  await page.locator('tr', { hasText: rowText }).locator('[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: item }).click();
}

/**
 * Mở trang và CHỜ SẴN SÀNG trước khi thao tác: hết "Đang kiểm tra phiên đăng nhập…", hết "Đang tải trang…" (chunk React.lazy) và
 * — nếu `networkIdle` — mọi request API giả đã trả lời. Bấm nút ngay sau `goto` khi máy bận dễ gặp: chunk trang chưa tải xong, hoặc
 * danh mục chưa về nên trang (cố ý) chỉ báo "Chưa tải xong" thay vì mở form → test chập chờn.
 * Test cố ý treo request (setMode 'hold') truyền `networkIdle: false` (request treo thì mạng không bao giờ rảnh).
 */
export async function gotoReady(page: Page, path: string, opts: { networkIdle?: boolean } = {}) {
  await page.goto(path);
  // Không chờ mạng rảnh (có request treo) → chờ khung Admin hiện trước, để "Đang tải trang…" không bị bỏ lỡ vì React chưa kịp vẽ.
  if (opts.networkIdle === false) await expect(page.locator('nav[aria-label="Menu quản trị"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Đang kiểm tra phiên đăng nhập…')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText('Đang tải trang…')).toHaveCount(0, { timeout: 15_000 });
  if (opts.networkIdle ?? true) await page.waitForLoadState('networkidle');
}

/** Endpoint hàng loạt (A3: …-many): mặc định mọi mục thành công → `{ results: [{ id, ok: true }] }`; request khác → `{}`. */
function bulkOk(path: string, body: unknown): unknown {
  if (!/-many$/.test(path)) return {};
  const b = (body ?? {}) as { ids?: unknown[]; items?: Array<{ route_id: unknown; frame_id: unknown }> };
  const ids = b.ids ?? (b.items ?? []).map((x) => `${x.route_id}/${x.frame_id}`);
  return { results: ids.map((id) => ({ id, ok: true })) };
}
