import type { SiteSettings } from './types';

/**
 * Giới hạn khớp backend (PUT /admin/site-settings): lệch thì backend trả 422. Hạn giữ chỗ (15 phút) và hạn giữ tối thiểu (5 phút) là CỐ ĐỊNH, không có ô nhập.
 * Các khoảng của cutoff và ngưỡng chống lạm dụng là đề xuất của frontend, chờ backend xác nhận (BACKEND_TODO C32).
 */
export const SITE_LIMITS = {
  hotline: 50,
  email: 200,
  companyName: 200,
  slogan: 300,
  maxSeats: [1, 60],
  bookingCutoffMinutes: [0, 1440],
  maxOpenOrdersPerIp: [1, 50],
  maxOrdersPerIpPerHour: [1, 200],
} as const;

/** Giá trị các ô của form (số giữ dạng chữ để người dùng gõ dở vẫn thấy được). */
export interface SiteSettingsForm {
  hotline: string;
  email: string;
  companyName: string;
  slogan: string;
  maxSeats: string;
  onlinePaymentEnabled: boolean;
  bookingCutoffMinutes: string;
  maxOpenOrdersPerIp: string;
  maxOrdersPerIpPerHour: string;
  captchaEnabled: boolean;
}

export type SiteSettingsField = keyof SiteSettingsForm;
export type SiteSettingsErrors = Partial<Record<SiteSettingsField, string>>;

export const toSiteSettingsForm = (s: SiteSettings): SiteSettingsForm => ({
  hotline: s.hotline,
  email: s.email,
  companyName: s.companyName,
  slogan: s.slogan,
  maxSeats: String(s.maxSeats),
  onlinePaymentEnabled: s.onlinePaymentEnabled,
  bookingCutoffMinutes: String(s.bookingCutoffMinutes),
  maxOpenOrdersPerIp: String(s.maxOpenOrdersPerIp),
  maxOrdersPerIpPerHour: String(s.maxOrdersPerIpPerHour),
  captchaEnabled: s.captchaEnabled,
});

const isIntIn = (v: string, [lo, hi]: readonly [number, number] | readonly number[]): boolean => /^\d{1,4}$/.test(v.trim()) && Number(v) >= lo && Number(v) <= hi;
const rangeMsg = (label: string, [lo, hi]: readonly [number, number] | readonly number[]) => `${label} là số nguyên từ ${lo} đến ${hi}.`;

/** Kiểm sớm ở giao diện; backend lặp lại đúng bộ này. */
export function validateSiteSettings(f: SiteSettingsForm): SiteSettingsErrors {
  const e: SiteSettingsErrors = {};
  if (!f.companyName.trim()) e.companyName = 'Vui lòng nhập tên nhà xe.';
  else if (f.companyName.trim().length > SITE_LIMITS.companyName) e.companyName = `Tên nhà xe tối đa ${SITE_LIMITS.companyName} ký tự.`;
  if (f.hotline.trim().length > SITE_LIMITS.hotline) e.hotline = `Hotline tối đa ${SITE_LIMITS.hotline} ký tự.`;
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Email chưa đúng định dạng.';
  else if (f.email.trim().length > SITE_LIMITS.email) e.email = `Email tối đa ${SITE_LIMITS.email} ký tự.`;
  if (f.slogan.trim().length > SITE_LIMITS.slogan) e.slogan = `Khẩu hiệu tối đa ${SITE_LIMITS.slogan} ký tự.`;
  if (!isIntIn(f.maxSeats, SITE_LIMITS.maxSeats)) e.maxSeats = rangeMsg('Số ghế tối đa', SITE_LIMITS.maxSeats);
  if (!isIntIn(f.bookingCutoffMinutes, SITE_LIMITS.bookingCutoffMinutes)) e.bookingCutoffMinutes = rangeMsg('Số phút đóng bán trước giờ chạy', SITE_LIMITS.bookingCutoffMinutes);
  if (!isIntIn(f.maxOpenOrdersPerIp, SITE_LIMITS.maxOpenOrdersPerIp)) e.maxOpenOrdersPerIp = rangeMsg('Số đơn chờ tối đa mỗi IP', SITE_LIMITS.maxOpenOrdersPerIp);
  if (!isIntIn(f.maxOrdersPerIpPerHour, SITE_LIMITS.maxOrdersPerIpPerHour)) e.maxOrdersPerIpPerHour = rangeMsg('Số đơn tối đa mỗi IP mỗi giờ', SITE_LIMITS.maxOrdersPerIpPerHour);
  return e;
}
