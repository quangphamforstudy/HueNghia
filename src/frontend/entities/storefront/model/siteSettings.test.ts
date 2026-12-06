import { describe, expect, it } from 'vitest';
import { toSiteSettingsForm, validateSiteSettings } from './siteSettings';
import type { SiteSettingsForm } from './siteSettings';
import type { SiteSettings } from './types';

const ok: SiteSettingsForm = {
  hotline: '1900 6067',
  email: 'a@b.vn',
  companyName: 'Huệ Nghĩa',
  slogan: '',
  maxSeats: '10',
  onlinePaymentEnabled: true,
  bookingCutoffMinutes: '180',
  maxOpenOrdersPerIp: '3',
  maxOrdersPerIpPerHour: '10',
  captchaEnabled: true,
};

describe('validateSiteSettings', () => {
  it('hợp lệ → không lỗi; email / hotline / khẩu hiệu để trống được', () => {
    expect(validateSiteSettings(ok)).toEqual({});
    expect(validateSiteSettings({ ...ok, hotline: '', email: '' })).toEqual({});
  });
  it('tên nhà xe bắt buộc, email sai định dạng', () => {
    expect(validateSiteSettings({ ...ok, companyName: '  ' }).companyName).toBeTruthy();
    expect(validateSiteSettings({ ...ok, email: 'abc' }).email).toBeTruthy();
  });
  it('số ghế 1–60 (số nguyên)', () => {
    expect(validateSiteSettings({ ...ok, maxSeats: '0' }).maxSeats).toBeTruthy();
    expect(validateSiteSettings({ ...ok, maxSeats: '61' }).maxSeats).toBeTruthy();
    expect(validateSiteSettings({ ...ok, maxSeats: '60' }).maxSeats).toBeUndefined();
    expect(validateSiteSettings({ ...ok, maxSeats: '2.5' }).maxSeats).toBeTruthy();
  });
  it('phút đóng bán trước giờ chạy 0–1440; để trống hoặc ra ngoài khoảng thì lỗi', () => {
    expect(validateSiteSettings({ ...ok, bookingCutoffMinutes: '' }).bookingCutoffMinutes).toBeTruthy();
    expect(validateSiteSettings({ ...ok, bookingCutoffMinutes: '1441' }).bookingCutoffMinutes).toBeTruthy();
    expect(validateSiteSettings({ ...ok, bookingCutoffMinutes: '0' }).bookingCutoffMinutes).toBeUndefined();
    expect(validateSiteSettings({ ...ok, bookingCutoffMinutes: '1440' }).bookingCutoffMinutes).toBeUndefined();
  });
  it('ngưỡng chống lạm dụng theo IP: đơn chờ 1–50, đơn mỗi giờ 1–200', () => {
    expect(validateSiteSettings({ ...ok, maxOpenOrdersPerIp: '0' }).maxOpenOrdersPerIp).toBeTruthy();
    expect(validateSiteSettings({ ...ok, maxOpenOrdersPerIp: '51' }).maxOpenOrdersPerIp).toBeTruthy();
    expect(validateSiteSettings({ ...ok, maxOrdersPerIpPerHour: '0' }).maxOrdersPerIpPerHour).toBeTruthy();
    expect(validateSiteSettings({ ...ok, maxOrdersPerIpPerHour: '201' }).maxOrdersPerIpPerHour).toBeTruthy();
    expect(validateSiteSettings({ ...ok, maxOpenOrdersPerIp: '50', maxOrdersPerIpPerHour: '200' })).toEqual({});
  });
  it('công tắc bật online / captcha không cần kiểm', () => {
    expect(validateSiteSettings({ ...ok, onlinePaymentEnabled: false, captchaEnabled: false })).toEqual({});
  });
  it('toSiteSettingsForm đổi số sang chữ và giữ nguyên công tắc; hạn giữ cố định không vào form', () => {
    const s: SiteSettings = {
      hotline: '',
      email: '',
      companyName: 'X',
      slogan: '',
      maxSeats: 5,
      onlinePaymentEnabled: false,
      bookingCutoffMinutes: 90,
      maxOpenOrdersPerIp: 4,
      maxOrdersPerIpPerHour: 12,
      captchaEnabled: false,
      holdMinutes: 15,
      minHoldMinutes: 5,
    };
    const f = toSiteSettingsForm(s);
    expect(f).toMatchObject({ maxSeats: '5', bookingCutoffMinutes: '90', maxOpenOrdersPerIp: '4', maxOrdersPerIpPerHour: '12', onlinePaymentEnabled: false, captchaEnabled: false });
    expect(f).not.toHaveProperty('holdMinutes');
  });
});
