import { API_BASE_URL, API_TIMEOUT_MS, API_WRITE_TIMEOUT_MS } from '../config';
import { countsAsActivity, markApiActivity } from './activity';
import { ApiError } from './apiError';
import { markQueriesStale, refreshActiveQueries } from './queryClient';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  signal?: AbortSignal;
  /** Gửi được cả khi trang đang đóng / tải lại (fetch keepalive) — vd nhả ghế đang giữ lúc rời trang. */
  keepalive?: boolean;
  /** Ghi này không làm đổi dữ liệu đã đệm của máy gọi (vd giữ / nhả ghế tạm) → không đánh dấu cũ, không huỷ / tải lại các truy vấn đang chạy. */
  keepCache?: boolean;
}

interface ErrorBody {
  error?: { code?: unknown; message?: unknown };
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Gộp tín hiệu huỷ của nơi gọi (vd component unmount) với bộ hẹn giờ timeout.
function withTimeout(signal: AbortSignal | undefined, ms: number): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), ms);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cancel: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Bộ chặn request do tầng app đăng ký (chỉ dùng khi dev chạy không có backend, xem app/index.tsx): trả về khác `undefined`
 * thì dùng làm kết quả luôn, không gọi mạng; trả `undefined` thì request đi tiếp tới backend. shared không biết domain nào.
 */
export type RequestInterceptor = (path: string, method: string, body: unknown) => unknown;
let interceptor: RequestInterceptor | null = null;

export function setRequestInterceptor(handler: RequestInterceptor | null): void {
  interceptor = handler;
}

// Xử lý chung khi backend trả 401 (phiên hết hạn / bị thu hồi) — tầng app đăng ký, vì shared không
// được biết tới entity session. Mọi request đều đi qua đây nên chỉ cần 1 chỗ. Nhận `path` để bộ xử lý bỏ qua 401 của phiên KHÁCH (`/customer/...`),
// không lẫn với phiên nhân viên.
let onUnauthorized: ((path: string) => void) | null = null;

export function setUnauthorizedHandler(handler: ((path: string) => void) | null): void {
  onUnauthorized = handler;
}

/**
 * Gọi API JSON. Phiên đăng nhập do backend quản lý bằng cookie httpOnly
 * (`credentials: 'include'`) — frontend KHÔNG đọc, không lưu token ở bất kỳ đâu.
 * Trả về body đã parse (unknown) để từng slice tự kiểm tra/ánh xạ DTO của mình.
 */
export async function request(path: string, options: RequestOptions = {}): Promise<unknown> {
  return (await requestWithHeaders(path, options)).data;
}

/** Như `request` nhưng trả thêm header của phản hồi (vd `X-Total-Count` của danh sách phân trang). Request do bộ chặn (dữ liệu giả) trả lời thì header rỗng. */
export async function requestWithHeaders(path: string, options: RequestOptions = {}): Promise<{ data: unknown; headers: Headers }> {
  const { method = 'GET' } = options;
  if (method === 'GET') return send(path, options);
  // Ghi (kể cả lỗi — vd 409 nghĩa là dữ liệu đã đổi): dữ liệu đã đệm của useQuery có thể không còn đúng.
  let seatConflict = false;
  try {
    return await send(path, options);
  } catch (e) {
    // Ghế vừa bị người khác đặt / đang giữ (409): sơ đồ ghế đang hiện đã cũ → sau khi đánh dấu cũ (finally) tải lại ngay, người dùng thấy ghế mới.
    seatConflict = e instanceof ApiError && e.status === 409 && (e.code === 'SEAT_TAKEN' || e.code === 'SEAT_HELD');
    throw e;
  } finally {
    if (!options.keepCache) markQueriesStale(path);
    if (seatConflict) refreshActiveQueries(); // sau markQueriesStale để mỗi truy vấn chỉ tải lại MỘT lần
  }
}

async function send(path: string, options: RequestOptions): Promise<{ data: unknown; headers: Headers }> {
  const { method = 'GET', body, signal, keepalive } = options;
  if (interceptor) {
    const intercepted = interceptor(path, method, body);
    if (intercepted !== undefined) return { data: intercepted, headers: new Headers() };
  }
  const timeout = withTimeout(signal, method === 'GET' ? API_TIMEOUT_MS : API_WRITE_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: timeout.signal,
      keepalive,
    });
  } catch (err) {
    // Huỷ chủ động từ nơi gọi → ném lại nguyên lỗi AbortError để nơi gọi bỏ qua.
    if (signal?.aborted) throw err;
    // Hết giờ chờ ≠ mất mạng: máy chủ vẫn nhận được yêu cầu và có thể đã ghi xong.
    if (timeout.signal.aborted) throw new ApiError(0, 'TIMEOUT', 'Máy chủ phản hồi quá chậm.');
    throw new ApiError(0, null, 'Không nhận được phản hồi từ máy chủ.');
  } finally {
    timeout.cancel();
  }

  const data = await readJson(res);
  // Phản chiếu backend: request không phải nền và đã qua xác thực là một lần người dùng thao tác (làm mới đồng hồ "hết phiên do không thao tác").
  if (res.status !== 401 && countsAsActivity(method, path)) markApiActivity();
  if (res.status === 401) onUnauthorized?.(path);
  if (!res.ok) {
    const errBody = (data ?? {}) as ErrorBody;
    const code = typeof errBody.error?.code === 'string' ? errBody.error.code : null;
    const serverMessage = typeof errBody.error?.message === 'string' ? errBody.error.message : null;
    throw new ApiError(res.status, code, serverMessage ?? `HTTP ${res.status} ${res.statusText}`, serverMessage);
  }
  return { data, headers: res.headers };
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}
