import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { describeError, UserFacingError } from '@/shared/api';
import { ConfirmModal, FieldError, fieldA11y, FilterField, guardedDeleteRequest, StateRows } from './AdminKit';
import { TableFooter } from './FormKit';

describe('FilterField', () => {
  it('nhãn gắn với ô nhập (htmlFor === id), kể cả khi ô không tự đặt id', () => {
    const html = renderToString(
      <FilterField label="Trạng thái">
        <select />
      </FilterField>,
    );
    const forId = /for="([^"]+)"/.exec(html)?.[1];
    expect(forId).toBeTruthy();
    expect(html).toContain(`id="${forId}"`);
  });

  it('giữ id có sẵn của ô nhập', () => {
    const html = renderToString(
      <FilterField label="Tìm">
        <input id="q1" />
      </FilterField>,
    );
    expect(html).toContain('for="q1"');
  });
});

describe('FieldError / fieldA11y', () => {
  it('có lỗi → aria-invalid + aria-describedby trỏ tới dòng lỗi', () => {
    const html = renderToString(
      <>
        <input {...fieldA11y('acUser', 'Nhập tên tài khoản.')} />
        <FieldError id="acUser" error="Nhập tên tài khoản." />
      </>,
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="acUser-err"');
    expect(html).toContain('id="acUser-err"');
  });

  it('không lỗi → không render dòng lỗi, không aria-invalid', () => {
    const html = renderToString(
      <>
        <input {...fieldA11y('acUser')} />
        <FieldError id="acUser" />
      </>,
    );
    expect(html).not.toContain('aria-invalid');
    expect(html).not.toContain('acUser-err');
  });
});

describe('TableFooter (thanh phân trang dùng chung)', () => {
  // renderToString chèn <!-- --> giữa các đoạn chữ — bỏ đi để so nội dung.
  const html = (page: number, opts: { pageSizes?: number[] } = {}) =>
    renderToString(<TableFooter page={page} pageSize={50} total={120} pageSizes={opts.pageSizes} onPage={() => {}} onPageSize={() => {}} />).replace(
      /<!-- -->/g,
      '',
    );

  it('hiển thị khoảng bản ghi; trang đầu khoá "Trước", trang cuối khoá "Tiếp"; đánh dấu trang hiện tại', () => {
    const first = html(1);
    expect(first).toContain('Hiển thị 1 đến 50 của 120 mục');
    expect(first).toMatch(/<button[^>]*disabled=""[^>]*>Trước/);
    expect(first).toMatch(/aria-current="page"[^>]*>1</);
    const last = html(3);
    expect(last).toContain('Hiển thị 101 đến 120 của 120 mục');
    expect(last).toMatch(/<button[^>]*disabled=""[^>]*>Tiếp/);
  });

  it('ô số dòng mỗi trang theo pageSizes truyền vào', () => {
    expect(html(1, { pageSizes: [25, 50, 100] })).toMatch(
      /<option value="25">25<\/option><option value="50" selected="">50<\/option><option value="100">100<\/option>/,
    );
  });
});

describe('StateRows', () => {
  const rows = (state: Parameters<typeof StateRows>[0]['state'], count: number) =>
    renderToString(
      <table>
        <tbody>
          <StateRows state={state} colSpan={3} count={count} empty="Chưa có dữ liệu." onRetry={() => {}}>
            <tr>
              <td>DATA</td>
            </tr>
          </StateRows>
        </tbody>
      </table>,
    );

  it('phân biệt đang tải / lỗi / rỗng / có dữ liệu', () => {
    expect(rows({ status: 'loading' }, 0)).toContain('Đang tải dữ liệu');
    const err = rows({ status: 'error', message: 'Chưa kết nối được máy chủ.' }, 0);
    expect(err).toContain('Chưa kết nối được máy chủ.');
    expect(err).toContain('Thử lại');
    expect(rows({ status: 'success', data: [] }, 0)).toContain('Chưa có dữ liệu.');
    expect(rows({ status: 'success', data: [1] }, 1)).toContain('DATA');
  });
});

describe('ConfirmModal', () => {
  it('hiện câu hỏi + nút xác nhận đúng nhãn, là dialog', () => {
    const html = renderToString(
      <ConfirmModal request={{ title: 'Xoá loại nhân viên', message: 'Xoá "Bán vé"?', confirmLabel: 'Xoá', run: async () => {} }} onClose={() => {}} />,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Xoá &quot;Bán vé&quot;?');
    expect(html).toMatch(/type="submit"[^>]*>Xoá</);
  });
});

describe('ConfirmModal chế độ chỉ thông báo', () => {
  it('không có run → chỉ nút Đóng, không có nút xác nhận', () => {
    const html = renderToString(<ConfirmModal request={{ title: 'Không thể xóa', message: 'Đang được dùng.' }} onClose={() => {}} />);
    expect(html).toContain('Đang được dùng.');
    expect(html).toContain('Đóng');
    expect(html).not.toContain('type="submit"');
  });
});

describe('guardedDeleteRequest (xóa chặn cứng)', () => {
  type Item = { n: string; used: boolean; on: boolean };
  const A: Item = { n: 'A', used: true, on: true }; // đang dùng, đang bật
  const B: Item = { n: 'B', used: false, on: true }; // xóa được
  const C: Item = { n: 'C', used: true, on: false }; // đang dùng, đã tắt
  const setup = (items: Item[]) => {
    const remove = vi.fn(async () => {});
    const off = vi.fn(async () => {});
    const onDone = vi.fn();
    const req = guardedDeleteRequest({
      title: 'Xoá',
      noun: 'mục',
      items,
      name: (i) => i.n,
      block: (i) => (i.used ? `Không thể xóa ${i.n}: đang dùng.` : null),
      remove,
      disable: { isActive: (i) => i.on, run: off },
      onDone,
    });
    return { req, remove, off, onDone };
  };

  it('tất cả bị chặn, còn mục đang bật → đề nghị "Tắt thay vì xóa"; chạy thì chỉ tắt mục đang bật, không xóa gì', async () => {
    const { req, remove, off, onDone } = setup([A, C]);
    expect(req.title).toBe('Không thể xóa');
    expect(req.message).toContain('Không thể xóa A: đang dùng.');
    expect(req.confirmLabel).toBe('Tắt thay vì xóa');
    await req.run!();
    expect(off).toHaveBeenCalledTimes(1);
    expect(off).toHaveBeenCalledWith(A);
    expect(remove).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  it('tất cả bị chặn và đã tắt hết → chỉ thông báo, không có nút hành động', () => {
    const { req } = setup([C]);
    expect(req.run).toBeUndefined();
    expect(req.confirmLabel).toBeUndefined();
    expect(req.message).toContain('Hãy gỡ các liên kết');
  });

  it('một phần bị chặn → chỉ xóa mục xóa được, ghi chú mục bị bỏ qua', async () => {
    const { req, remove } = setup([A, B]);
    expect(req.confirmLabel).toBe('Xoá');
    expect(req.message).toContain('Bạn có chắc chắn muốn xóa mục "B"?');
    expect(req.message).toContain('Bỏ qua 1 mục đang được dùng');
    expect(req.message).toContain('Không thể xóa A: đang dùng.');
    await req.run!();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(B);
  });

  it('không mục nào bị chặn → xóa hết; backend vẫn từ chối (409) thì báo lỗi kèm gợi ý Tắt', async () => {
    const { req, remove } = setup([B]);
    remove.mockRejectedValueOnce(new Error('409'));
    await expect(req.run!()).rejects.toThrow(/Không xoá được: B .*Tắt/);
  });

  it('lỗi xoá/tắt một phần đi qua describeError (như ConfirmModal) vẫn giữ tên mục và lý do', async () => {
    const del = setup([B]);
    del.remove.mockRejectedValueOnce(new Error('409'));
    const delErr = await del.req.run!().catch((e: unknown) => e);
    expect(delErr).toBeInstanceOf(UserFacingError);
    expect(describeError(delErr)).toMatch(/^Không xoá được: B \(.*\)\. .*Tắt/);

    const off = setup([A, C]);
    off.off.mockRejectedValueOnce(new Error('500'));
    const offErr = await off.req.run!().catch((e: unknown) => e);
    expect(describeError(offErr)).toMatch(/^Không tắt được: A \(/);
  });
});
