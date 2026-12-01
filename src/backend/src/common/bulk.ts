// A3: thao tác hàng loạt — chạy lần lượt từng mục bằng chính hàm của thao tác đơn; mục lỗi không làm hỏng cả lô.
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, Max, Min } from 'class-validator';
import { ApiError } from './api-error';

export const BULK_MAX = 200;
// Body hàng loạt theo id số.
export class BulkIds {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(BULK_MAX) @IsInt({ each: true }) @Min(1, { each: true }) @Max(Number.MAX_SAFE_INTEGER, { each: true }) ids: number[];
}

export interface BulkResult<T> { id: T; ok: boolean; error?: { code: string; message: string } }

/** Lần lượt (không song song: xoá tuyến / trạm đánh lại thứ tự, hủy phơi động tới tiền) → { results: [{ id, ok, error? }] } theo đúng thứ tự `ids` (id lặp chỉ chạy một lần). */
export async function bulk<T extends string | number>(ids: readonly T[], run: (id: T) => Promise<unknown>): Promise<{ results: BulkResult<T>[] }> {
  const results: BulkResult<T>[] = [];
  for (const id of new Set(ids)) {
    try {
      await run(id);
      results.push({ id, ok: true });
    } catch (e) {
      const err = e instanceof ApiError ? (e.getResponse() as { error: { code: string; message: string } }).error : { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ, vui lòng thử lại sau.' };
      results.push({ id, ok: false, error: err });
    }
  }
  return { results };
}
