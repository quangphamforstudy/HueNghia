/**
 * Lần "người dùng thao tác" cuối với backend — phản chiếu cách backend tính phiên hết do không thao tác (common/auth.ts `isBackgroundPoll`):
 * mọi request tới backend đều tính, TRỪ request nền do trang tự gửi (tải lại sơ đồ ghế / danh sách phơi, chuông thông báo, gia hạn giữ ghế).
 * Danh sách nền ở đây phải khớp backend; thêm vòng tải lại ngầm mới thì báo backend thêm vào cả hai nơi (FRONTEND_TODO).
 * Ghi thêm vào localStorage để các tab cùng trình duyệt dùng chung (thao tác ở tab này cũng gia hạn phiên của tab kia).
 */
const STORAGE_KEY = 'huenghia.lastApiActivityAt';

/** Request nền (không phải người dùng thao tác); `path` là đường dẫn gửi tới API, không kèm `/api`. */
export function isBackgroundPoll(method: string, path: string): boolean {
  const p = path.split('?')[0].replace(/\/+$/, '');
  if (method === 'GET') return /^\/(booking\/trips(\/\d+\/seat-map)?|events|trips\/\d+\/events|transship\/notices)$/.test(p);
  return method === 'POST' && /^\/booking\/trips\/\d+\/holds$/.test(p);
}

/**
 * Request này có làm mới phiên đăng nhập ở backend không: không với request nền (trên) và request công khai không đọc phiên
 * (`/health` do vòng kiểm tra máy chủ gọi, `/public/*` của trang khách, `/auth/login`) — backend bỏ qua các route @Public ở bước kiểm phiên.
 */
export function countsAsActivity(method: string, path: string): boolean {
  const p = path.split('?')[0];
  if (p === '/health' || p === '/auth/login' || p.startsWith('/public/')) return false;
  return !isBackgroundPoll(method, path);
}

let last = Date.now();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function readStored(): number {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

/** Ghi nhận một lần thao tác (mặc định: bây giờ). */
export function markApiActivity(at: number = Date.now()): void {
  last = at;
  try {
    localStorage.setItem(STORAGE_KEY, String(at));
  } catch {
    /* trình duyệt chặn storage: chỉ mất việc dùng chung giữa các tab */
  }
  notify();
}

/** Mốc thao tác cuối (ms): lớn hơn trong bộ nhớ của tab này và mốc tab khác đã ghi. */
export function getLastApiActivityAt(): number {
  return Math.max(last, readStored());
}

export function subscribeApiActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) notify();
  });
}
