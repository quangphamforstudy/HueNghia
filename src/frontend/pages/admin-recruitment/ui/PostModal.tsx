import { useId, useRef, useState } from 'react';
import { CATEGORIES, CATEGORY_LABEL, EXCERPT_MAX, isSafeImage, newPostId, recruitmentApi, validateRecruitment } from '@/entities/recruitment';
import type { Errors, RecruitmentField, RecruitmentInput, RecruitmentPost } from '@/entities/recruitment';
import { useAction } from '@/shared/api';
import { imageFileToDataUrl, toLocalDateStr } from '@/shared/lib';
import { AdminModal, ak, cx, DateInput, EDIT_ICON, fieldA11y, FieldError, focusFirstError, FormSection, RichTextEditor, SearchSelect, showToast } from '@/shared/ui';
import s from './RecruitmentPage.module.css';

const CATEGORY_OPTIONS = CATEGORIES.map((c) => ({ value: c as string, label: CATEGORY_LABEL[c] }));

const toForm = (p: RecruitmentPost | null): RecruitmentInput =>
  p
    ? { title: p.title, category: p.category, excerpt: p.excerpt, content: p.content, image: p.image, date: p.date, status: p.status, featured: p.featured }
    : { title: '', category: 'office', excerpt: '', content: '', image: '', date: toLocalDateStr(Date.now()), status: 'active', featured: false };

/**
 * "Thêm bài tuyển dụng" / "Sửa bài tuyển dụng" (ERD_TuyenDung). Cột trái: tiêu đề, khối, ngày đăng, mô tả ngắn, ảnh, hiển thị / nổi bật;
 * cột phải: nội dung chi tiết (trình soạn thảo có định dạng). Mã bài `rc_xxxx` do frontend sinh khi tạo mới.
 */
export function PostModal({ post, onClose, onSaved }: { post: RecruitmentPost | null; onClose: () => void; onSaved: () => void }) {
  const uid = useId();
  const action = useAction();
  const [form, setForm] = useState<RecruitmentInput>(() => toForm(post));
  const [errors, setErrors] = useState<Errors<RecruitmentField>>({});
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  // Mã bài mới sinh MỘT lần cho lần mở modal (bấm Lưu lỗi rồi thử lại vẫn gửi cùng mã → backend không tạo trùng).
  const [newId] = useState(() => newPostId());
  const id = (k: string) => `${uid}-${k}`;

  const set = <K extends keyof RecruitmentInput>(key: K, value: RecruitmentInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const pickImage = async (f: File | undefined) => {
    if (!f) return;
    setImageBusy(true);
    setImageError('');
    try {
      set('image', await imageFileToDataUrl(f));
    } catch (e) {
      setImageError(e instanceof Error ? e.message : 'Không đọc được ảnh.');
    } finally {
      setImageBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  const submit = async () => {
    const found = validateRecruitment(form);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['title', id('title')],
        ['date', id('date')],
        ['excerpt', id('excerpt')],
      ]);
    if (await action.run(() => (post ? recruitmentApi.updatePost(post.id, form) : recruitmentApi.createPost(newId, form)))) {
      showToast(post ? 'Đã lưu bài tuyển dụng.' : 'Đã đăng bài tuyển dụng.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={post ? 'Sửa bài tuyển dụng' : 'Thêm bài tuyển dụng'}
      icon={EDIT_ICON}
      xwide
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel={post ? 'Lưu thay đổi' : 'Đăng bài'}
      cancelLabel="Hủy bỏ"
      pending={action.pending || imageBusy}
      error={action.error}
    >
      <div className={s.formGrid}>
        <div className={s.formMain}>
          <FormSection>Thông tin bài đăng</FormSection>
          <div className={ak.fld}>
            <label htmlFor={id('title')}>
              Tiêu đề <span className={ak.req}>*</span>
            </label>
            <input
              {...fieldA11y(id('title'), errors.title)}
              value={form.title}
              maxLength={220}
              autoFocus
              placeholder="VD: Tuyển tài xế chạy tuyến Sài Gòn — An Giang"
              onChange={(e) => set('title', e.target.value)}
            />
            <FieldError id={id('title')} error={errors.title} />
          </div>
          <div className={ak.fldRow}>
            <div className={ak.fld}>
              <label>
                Khối <span className={ak.req}>*</span>
              </label>
              <SearchSelect value={form.category} options={CATEGORY_OPTIONS} onChange={(v) => set('category', v === 'driver' ? 'driver' : 'office')} />
            </div>
            <div className={ak.fld}>
              <label htmlFor={id('date')}>
                Ngày đăng <span className={ak.req}>*</span>
              </label>
              <DateInput {...fieldA11y(id('date'), errors.date)} value={form.date} onChange={(e) => set('date', e.target.value)} />
              <FieldError id={id('date')} error={errors.date} />
            </div>
          </div>
          <div className={ak.fld}>
            <label htmlFor={id('excerpt')}>Mô tả ngắn (hiện trên thẻ bài đăng)</label>
            <textarea
              {...fieldA11y(id('excerpt'), errors.excerpt)}
              rows={3}
              value={form.excerpt}
              placeholder="Tóm tắt 1–2 câu…"
              onChange={(e) => set('excerpt', e.target.value)}
            />
            <div className={ak.fieldHint}>
              {form.excerpt.trim().length}/{EXCERPT_MAX} ký tự
            </div>
            <FieldError id={id('excerpt')} error={errors.excerpt} />
          </div>
          <div className={ak.fld}>
            <label>Ảnh bài đăng</label>
            <div className={s.imageBox}>
              <div className={s.preview}>{isSafeImage(form.image) ? <img src={form.image} alt="Ảnh bài đăng đã chọn" /> : <span>Chưa chọn ảnh</span>}</div>
              <div className={s.imageActions}>
                <input ref={file} id={id('file')} type="file" accept="image/*" hidden onChange={(e) => void pickImage(e.target.files?.[0])} />
                <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnPrimary)} disabled={imageBusy} onClick={() => file.current?.click()}>
                  {imageBusy ? 'Đang xử lý…' : form.image ? 'Đổi ảnh' : 'Tải ảnh lên'}
                </button>
                {form.image && (
                  <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnDanger)} onClick={() => set('image', '')}>
                    Xoá ảnh
                  </button>
                )}
                <div className={ak.fieldHint}>Ảnh tự thu nhỏ; chưa có ảnh thì trang khách hiện khung mặc định.</div>
              </div>
            </div>
            {(imageError || errors.image) && (
              <p className={s.imageError} role="alert">
                {imageError || errors.image}
              </p>
            )}
          </div>
          <div className={s.toggles}>
            <label className={ak.checkLabel}>
              <input type="checkbox" checked={form.status === 'active'} onChange={(e) => set('status', e.target.checked ? 'active' : 'hidden')} /> Hiển thị trên trang khách hàng
            </label>
            <label className={ak.checkLabel}>
              <input type="checkbox" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} /> Đánh dấu Tin nổi bật
            </label>
          </div>
        </div>
        <div className={s.formSide}>
          <FormSection>Nội dung chi tiết</FormSection>
          <RichTextEditor
            key={post?.id ?? 'new'}
            id={id('content')}
            ariaLabel="Nội dung chi tiết"
            value={form.content}
            placeholder="Mô tả công việc, yêu cầu, quyền lợi, liên hệ…"
            onChange={(html) => set('content', html)}
          />
        </div>
      </div>
    </AdminModal>
  );
}
