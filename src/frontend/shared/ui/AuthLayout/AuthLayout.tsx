import type { ReactNode } from 'react';
import backgroundUrl from '../../assets/login-bg.webp';
import styles from './AuthLayout.module.css';

export interface AuthLayoutProps {
  /** Dòng nhỏ phía trên tiêu đề (vd "Công nhân viên"). */
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}

const BusMark = (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 17V6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5V17" />
    <path d="M5 12h14" />
    <path d="M5 17h14" />
    <path d="M7.5 20v-3M16.5 20v-3" />
    <path d="M8.5 14.5h.01M15.5 14.5h.01" />
  </svg>
);

/**
 * Góc "giấy gấp" hồng nhạt — 1 hình dùng cho cả 4 góc (xoay/lật bằng CSS).
 * Vẽ cho góc TRÊN-PHẢI: mảng hồng bo cong + lớp gấp đậm hơn chút sát góc + đường trắng mảnh chạy theo mép trong.
 */
const CornerFold = ({ className }: { className: string }) => (
  <svg className={className} viewBox="0 0 160 160" preserveAspectRatio="none" aria-hidden="true">
    <path d="M160 0H34C86 8 148 62 160 126Z" fill="var(--color-deco-pink)" />
    <path d="M160 0H96C124 8 152 34 160 66Z" fill="var(--color-deco-pink-fold)" />
    <path d="M62 0C106 12 150 56 160 100" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/**
 * Khung màn hình xác thực (đăng nhập, đổi mật khẩu): ảnh nền đội xe Huệ Nghĩa toàn màn hình,
 * thẻ TRẮNG ở khoảng 35%–65% bề ngang (không che dãy xe bên trái), thương hiệu góc trên trái,
 * lưu ý bảo mật nội bộ ở chân thẻ (mọi lượt đăng nhập được ghi vào user_sessions / auth_events).
 * Chỉ là khung trình bày — không chứa logic.
 */
export function AuthLayout({ eyebrow, title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className={styles.page} style={{ backgroundImage: `url(${backgroundUrl})` }}>
      <div className={styles.brand}>
        <div className={styles.wordmark}>
          <span className={styles.mark}>{BusMark}</span>
          {/* 2 dòng, đọc từ trên xuống: "NHÀ XE" (nhỏ, đỏ, giãn chữ) / "HUỆ NGHĨA" (lớn, trắng). */}
          <span className={styles.wordmarkText}>
            <span>NHÀ XE</span>
            <b>HUỆ NGHĨA</b>
          </span>
        </div>
        <p className={styles.tagline}>
          An toàn <span aria-hidden="true">•</span> Nhanh chóng <span aria-hidden="true">•</span> Đồng hành cùng bạn
        </p>
      </div>

      {/* Khẩu hiệu viết tay + vệt đỏ ở góc dưới trái nền — chỉ trang trí. */}
      <svg className={styles.slogan} viewBox="0 0 360 140" aria-hidden="true">
        <defs>
          {/* Cung vồng ~25px. Cả khối được xoay lên bằng CSS để hướng lên về bên phải. */}
          <path id="authSloganArc" d="M10 90C120 52 240 47 352 76" />
          {/* Vệt đỏ: đậm ở đầu dưới, nhạt dần khi lên trên. */}
          <linearGradient id="authSloganStroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--color-brand)" />
            <stop offset="0.55" stopColor="var(--color-brand)" stopOpacity="0.75" />
            <stop offset="1" stopColor="var(--color-brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* Vệt cọ song song cung chữ (thấp hơn ~15px), bắt đầu dưới giữa chữ "Kết":
            đầu trái bo tròn, dày ~6px, thon dần thành mũi nhọn bên phải. */}
        <path d="M40 101C140 69 250 64 358 90C250 67 140 74 40 107A3 3 0 0 1 40 101Z" fill="url(#authSloganStroke)" />
        <text className={styles.sloganText}>
          <textPath href="#authSloganArc" startOffset="1%">
            Kết nối mọi hành trình
          </textPath>
        </text>
      </svg>

      <main className={styles.card}>
        <CornerFold className={`${styles.deco} ${styles.decoTopRight}`} />
        <CornerFold className={`${styles.deco} ${styles.decoBottomLeft}`} />
        <CornerFold className={`${styles.deco} ${styles.decoTopLeft}`} />
        <CornerFold className={`${styles.deco} ${styles.decoBottomRight}`} />

        <header className={styles.heading}>
          <span className={styles.rule} aria-hidden="true" />
          {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
          <h1>{title}</h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        </header>

        {children}

        <footer className={styles.footer}>
          <p className={styles.copy}>© {new Date().getFullYear()} Nhà Xe Huệ Nghĩa</p>
        </footer>
      </main>
    </div>
  );
}
