// Lỗi chuẩn hoá từ mọi request API. `code` là mã lỗi máy đọc được do backend trả về
// (body dạng { error: { code, message } }); khi backend không trả mã, code = null và chỉ còn `status`.
// status = 0 nghĩa là không nhận được phản hồi (mất mạng, hết thời gian chờ, CORS...).
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  /** Câu mô tả backend gửi trong error.message (nếu có) — khác `message` (có thể chỉ là statusText kỹ thuật). */
  readonly serverMessage: string | null;

  constructor(status: number, code: string | null, message: string, serverMessage: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.serverMessage = serverMessage;
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** Máy chủ trả về dữ liệu sai hình dạng (vd chưa có API, nhận về trang HTML thay vì JSON). */
export class InvalidResponseError extends Error {
  /** Chi tiết để chẩn đoán (vd: trường "id" phải là số). Không có = phản hồi không phải JSON mong đợi. */
  readonly detail: string | null;

  constructor(detail: string | null = null) {
    super(detail ? `Phản hồi từ máy chủ không hợp lệ: ${detail}.` : 'Phản hồi từ máy chủ không đúng định dạng.');
    this.name = 'InvalidResponseError';
    this.detail = detail;
  }
}

/**
 * Lỗi do frontend tự tạo với `message` đã là câu hiển thị được cho người dùng (vd tổng hợp kết quả xoá/tắt hàng loạt
 * thất bại một phần) — describeError trả nguyên `message`. Error thường không dùng được vì describeError coi là lỗi không xác định.
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
  }
}

/** Mã lỗi đề xuất cho backend khi route không tồn tại (phân biệt với NOT_FOUND = bản ghi không tồn tại). */
const ROUTE_NOT_FOUND = 'ROUTE_NOT_FOUND';

/** Câu thông báo lỗi cho người dùng — dùng chung cho mọi màn hình gọi API. */
export function describeError(err: unknown): string {
  if (err instanceof UserFacingError) return err.message;
  if (err instanceof InvalidResponseError) {
    return err.detail ? `Dữ liệu máy chủ trả về không hợp lệ (${err.detail}).` : 'Chức năng chưa sẵn sàng: máy chủ chưa cung cấp API này.';
  }
  if (isApiError(err)) {
    if (err.code === 'TIMEOUT') return 'Máy chủ phản hồi quá chậm. Thao tác có thể đã được ghi — tải lại danh sách để kiểm tra trước khi thử lại.';
    if (err.isNetworkError) return 'Chưa kết nối được máy chủ. Vui lòng thử lại sau.';
    // Sai SĐT / mật khẩu cũng là 401 nhưng KHÔNG phải hết phiên: hiện đúng câu của máy chủ.
    if (err.status === 401) return err.code === 'INVALID_CREDENTIALS' && err.serverMessage ? err.serverMessage : 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    // 403 / 404 của backend kèm lý do cụ thể (vd ngoài phạm vi trạm, bản ghi vừa bị người khác xoá) → hiện nguyên câu đó.
    // Không có câu (chưa có backend, proxy trả HTML) hoặc route không tồn tại (ROUTE_NOT_FOUND) mới dùng câu chung.
    if (err.status === 403) return err.serverMessage ?? 'Bạn không có quyền thực hiện thao tác này.';
    if (err.status === 404 && err.serverMessage && err.code !== ROUTE_NOT_FOUND) return err.serverMessage;
    if (err.status === 404 || err.status === 501) return 'Chức năng chưa sẵn sàng: máy chủ chưa cung cấp API này.';
    return err.serverMessage ?? 'Máy chủ gặp lỗi khi xử lý yêu cầu.';
  }
  return 'Đã xảy ra lỗi không xác định.';
}
