import { useId, useState } from 'react';
import { storefrontApi, storefrontQueries, toSiteSettingsForm, validateSiteSettings } from '@/entities/storefront';
import type { SiteSettings, SiteSettingsErrors, SiteSettingsField, SiteSettingsForm } from '@/entities/storefront';
import { useAction, useQuery } from '@/shared/api';
import { ak, cx, fieldA11y, FieldError, focusFirstError, FormSection, showToast } from '@/shared/ui';
import s from './SiteSettingsPage.module.css';

/** Form sửa cài đặt; tách riêng để chỉ dựng khi đã có dữ liệu (giá trị đầu form lấy từ bản đã tải, không bị ghi đè khi tải lại ngầm). */
function SettingsForm({ initial }: { initial: SiteSettings }) {
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const action = useAction();
  const [base, setBase] = useState(initial);
  const [form, setForm] = useState<SiteSettingsForm>(() => toSiteSettingsForm(initial));
  const [errors, setErrors] = useState<SiteSettingsErrors>({});

  const set = <K extends SiteSettingsField>(key: K, value: SiteSettingsForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const original = toSiteSettingsForm(base);
  const dirty = (Object.keys(form) as SiteSettingsField[]).some((k) => form[k] !== original[k]);

  const submit = async () => {
    const found = validateSiteSettings(form);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['companyName', id('companyName')],
        ['hotline', id('hotline')],
        ['email', id('email')],
        ['slogan', id('slogan')],
        ['maxSeats', id('maxSeats')],
        ['bookingCutoffMinutes', id('bookingCutoffMinutes')],
        ['maxOpenOrdersPerIp', id('maxOpenOrdersPerIp')],
        ['maxOrdersPerIpPerHour', id('maxOrdersPerIpPerHour')],
      ]);
    let saved: SiteSettings | null = null;
    if (await action.run(async () => (saved = await storefrontApi.saveSiteSettings(form)))) {
      if (saved) {
        setBase(saved);
        setForm(toSiteSettingsForm(saved));
      }
      showToast('Đã lưu cài đặt trang khách.');
    }
  };

  return (
    <form
      className={s.card}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className={s.lead}>Các thông tin dưới đây hiện ở đầu trang, chân trang và bước đặt vé của trang khách hàng.</p>

      <section className={s.group}>
        <FormSection>Thông tin nhà xe</FormSection>
        <div className={ak.fld}>
          <label htmlFor={id('companyName')}>
            Tên nhà xe <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y(id('companyName'), errors.companyName)}
            value={form.companyName}
            maxLength={200}
            onChange={(e) => set('companyName', e.target.value)}
          />
          <FieldError id={id('companyName')} error={errors.companyName} />
        </div>
        <div className={s.row}>
          <div className={ak.fld}>
            <label htmlFor={id('hotline')}>Hotline</label>
            <input
              {...fieldA11y(id('hotline'), errors.hotline)}
              value={form.hotline}
              maxLength={50}
              placeholder="VD: 1900 6067"
              onChange={(e) => set('hotline', e.target.value)}
            />
            <FieldError id={id('hotline')} error={errors.hotline} />
          </div>
          <div className={ak.fld}>
            <label htmlFor={id('email')}>Email liên hệ</label>
            <input
              {...fieldA11y(id('email'), errors.email)}
              type="email"
              value={form.email}
              maxLength={200}
              placeholder="VD: hotro@huenghia.vn"
              onChange={(e) => set('email', e.target.value)}
            />
            <FieldError id={id('email')} error={errors.email} />
          </div>
        </div>
        <div className={ak.fld}>
          <label htmlFor={id('slogan')}>Khẩu hiệu</label>
          <input {...fieldA11y(id('slogan'), errors.slogan)} value={form.slogan} maxLength={300} onChange={(e) => set('slogan', e.target.value)} />
          <FieldError id={id('slogan')} error={errors.slogan} />
        </div>
      </section>

      <section className={s.group}>
        <FormSection>Đặt vé online</FormSection>
        <div className={ak.fld}>
          <label className={ak.checkLabel} htmlFor={id('onlinePaymentEnabled')}>
            <input
              id={id('onlinePaymentEnabled')}
              type="checkbox"
              checked={form.onlinePaymentEnabled}
              onChange={(e) => set('onlinePaymentEnabled', e.target.checked)}
            />{' '}
            Cho khách đặt vé online
          </label>
          <div className={cx(ak.fieldHint, s.indent)}>Tắt thì trang khách vẫn xem chuyến nhưng không đặt được.</div>
        </div>
        <div className={s.row}>
          <div className={ak.fld}>
            <label htmlFor={id('maxSeats')}>
              Số ghế tối đa mỗi lần đặt <span className={ak.req}>*</span>
            </label>
            <input
              {...fieldA11y(id('maxSeats'), errors.maxSeats)}
              inputMode="numeric"
              value={form.maxSeats}
              onChange={(e) => set('maxSeats', e.target.value)}
            />
            <div className={ak.fieldHint}>Từ 1 đến 60 ghế.</div>
            <FieldError id={id('maxSeats')} error={errors.maxSeats} />
          </div>
          <div className={ak.fld}>
            <label htmlFor={id('bookingCutoffMinutes')}>
              Đóng bán online trước giờ chạy (phút) <span className={ak.req}>*</span>
            </label>
            <input
              {...fieldA11y(id('bookingCutoffMinutes'), errors.bookingCutoffMinutes)}
              inputMode="numeric"
              value={form.bookingCutoffMinutes}
              onChange={(e) => set('bookingCutoffMinutes', e.target.value)}
            />
            <div className={ak.fieldHint}>Mặc định 60 (1 giờ). Chuyến còn ít hơn mức này cộng {base.minHoldMinutes} phút thì khách không đặt được.</div>
            <FieldError id={id('bookingCutoffMinutes')} error={errors.bookingCutoffMinutes} />
          </div>
        </div>
        <p className={cx(ak.fieldHint, s.note)}>
          Thời gian giữ chỗ chờ thanh toán: <b>{base.holdMinutes} phút</b>, tính từ lúc khách bấm Thanh toán và cố định, không chỉnh được. Chưa trả đủ trong
          thời gian này thì vé tự hủy và nhả ghế.
        </p>
      </section>

      <section className={s.group}>
        <FormSection>Chống lạm dụng</FormSection>
        <p className={cx(ak.fieldHint, s.lead)}>
          Khách đặt vé không cần đăng nhập nên hệ thống giới hạn ngầm theo địa chỉ IP. Khách bình thường không nhìn thấy các giới hạn này; vượt giới hạn chỉ
          chặn tạo đơn mới.
        </p>
        <div className={s.row}>
          <div className={ak.fld}>
            <label htmlFor={id('maxOpenOrdersPerIp')}>
              Đơn chờ thanh toán tối đa mỗi IP <span className={ak.req}>*</span>
            </label>
            <input
              {...fieldA11y(id('maxOpenOrdersPerIp'), errors.maxOpenOrdersPerIp)}
              inputMode="numeric"
              value={form.maxOpenOrdersPerIp}
              onChange={(e) => set('maxOpenOrdersPerIp', e.target.value)}
            />
            <div className={ak.fieldHint}>Mặc định 3. Nâng lên nếu nhiều khách thật dùng chung một mạng (4G, văn phòng).</div>
            <FieldError id={id('maxOpenOrdersPerIp')} error={errors.maxOpenOrdersPerIp} />
          </div>
          <div className={ak.fld}>
            <label htmlFor={id('maxOrdersPerIpPerHour')}>
              Đơn tạo tối đa mỗi IP mỗi giờ <span className={ak.req}>*</span>
            </label>
            <input
              {...fieldA11y(id('maxOrdersPerIpPerHour'), errors.maxOrdersPerIpPerHour)}
              inputMode="numeric"
              value={form.maxOrdersPerIpPerHour}
              onChange={(e) => set('maxOrdersPerIpPerHour', e.target.value)}
            />
            <div className={ak.fieldHint}>Mặc định 10.</div>
            <FieldError id={id('maxOrdersPerIpPerHour')} error={errors.maxOrdersPerIpPerHour} />
          </div>
        </div>
        <div className={ak.fld}>
          <label className={ak.checkLabel} htmlFor={id('captchaEnabled')}>
            <input id={id('captchaEnabled')} type="checkbox" checked={form.captchaEnabled} onChange={(e) => set('captchaEnabled', e.target.checked)} /> Bật
            captcha ẩn khi phát hiện bất thường
          </label>
          <div className={cx(ak.fieldHint, s.indent)}>Chỉ hiện với phiên hoặc IP bị nghi ngờ; khách bình thường không thấy.</div>
        </div>
      </section>

      {action.error && (
        <p className={s.error} role="alert">
          {action.error}
        </p>
      )}
      <div className={s.actions}>
        <button type="button" className={ak.btn} disabled={!dirty || action.pending} onClick={() => setForm(toSiteSettingsForm(base))}>
          Hoàn tác
        </button>
        <button type="submit" className={cx(ak.btn, ak.btnPrimary)} disabled={!dirty || action.pending}>
          {action.pending ? 'Đang lưu…' : 'Lưu cài đặt'}
        </button>
      </div>
    </form>
  );
}

/** Nhân sự › Cài đặt trang khách: hotline, email, tên, khẩu hiệu và giới hạn đặt vé online của trang khách hàng (quyền manage_hr). */
export function SiteSettingsPage() {
  const settings = useQuery(storefrontQueries.siteSettings());
  if (settings.status === 'loading') return <div role="status">Đang tải cài đặt…</div>;
  if (settings.status === 'error') {
    return (
      <div role="alert">
        <p>{settings.message}</p>
        <button type="button" className={ak.btn} onClick={settings.reload}>
          Thử lại
        </button>
      </div>
    );
  }
  return <SettingsForm initial={settings.data} />;
}
