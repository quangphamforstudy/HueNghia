import type { ReactNode } from 'react';

// Icon SVG của khu Đặt vé (thanh trên, Quản lý vé, Lịch sử, Đặt lại vé…) — chép từ ticketstaff.html của source cũ.
const svg = (children: ReactNode, strokeWidth = 2) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const CHEVRON_DOWN = svg(<path d="m6 9 6 6 6-6" />, 2.5);
export const CHEVRON_LEFT = svg(<path d="m15 18-6-6 6-6" />, 2.5);
export const CHEVRON_RIGHT = svg(<path d="m9 18 6-6-6-6" />, 2.5);
export const CHEVRON_UP = svg(<path d="m18 15-6-6-6 6" />, 2.5);
export const SEARCH = svg(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m21 21-4.3-4.3" />
  </>,
  2.5,
);
export const CALENDAR = svg(
  <>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M16 3v4M8 3v4M3 10h18" />
  </>,
);
export const CLOCK = svg(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 3" />
  </>,
);
export const FILTER = svg(<path d="M3 5h18l-7 8v6l-4 2v-8z" />);
export const BUS = svg(
  <>
    <path d="M4 16V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9" />
    <path d="M4 16h16" />
    <path d="M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
    <path d="M18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
  </>,
);
export const GEAR = svg(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.5 1Z" />
  </>,
);
export const CAR = svg(
  <>
    <path d="M5 17h14" />
    <path d="M5 17a2 2 0 0 1-2-2v-3.2a1 1 0 0 1 .3-.7l2.6-2.6A2 2 0 0 1 7.3 8H16a2 2 0 0 1 1.6.8l2.1 2.8a1 1 0 0 0 .5.3l1.4.4a1 1 0 0 1 .7 1v1.7a2 2 0 0 1-2 2" />
    <circle cx="7" cy="17" r="2" />
    <circle cx="17" cy="17" r="2" />
  </>,
);
export const PLATE = svg(
  <>
    <rect x="2.5" y="7" width="19" height="10" rx="2" />
    <path d="M2.5 12h19M7 7V5.5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1V7" />
  </>,
);
export const PERSON = svg(
  <>
    <circle cx="12" cy="7.5" r="3.3" />
    <path d="M5 20a7 7 0 0 1 14 0" />
  </>,
);
export const PEOPLE = svg(
  <>
    <path d="M4 19v-1.5a4.5 4.5 0 0 1 4.5-4.5h1a4.5 4.5 0 0 1 4.5 4.5V19" />
    <circle cx="8.5" cy="8" r="3" />
    <path d="M15.5 6.5a2.8 2.8 0 0 1 0 5.5M18 19v-1.2a3.8 3.8 0 0 0-2.3-3.5" />
  </>,
);
export const CHECK = svg(<path d="m5 13 4 4L19 7" />);
export const DOLLAR = svg(<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />);
export const SAVE = svg(
  <>
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
    <path d="M17 21v-8H7v8M7 3v5h8" />
  </>,
);
export const PRINT = svg(
  <>
    <path d="M6 9V2h12v7" />
    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    <path d="M6 14h12v8H6z" />
  </>,
);
export const CLOSE = svg(
  <>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </>,
  2.4,
);
export const SWAP = svg(
  <>
    <path d="M17 3v18" />
    <path d="m21 7-4-4-4 4" />
    <path d="M7 21V3" />
    <path d="m3 17 4 4 4-4" />
  </>,
);
export const PLUS = svg(
  <>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </>,
);
export const GROUP_ADD = svg(
  <>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M19 8v6M22 11h-6" />
  </>,
);
export const LOCK = svg(
  <>
    <rect x="4" y="10" width="16" height="10" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </>,
);
export const CASH = svg(
  <>
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <circle cx="12" cy="12" r="3" />
  </>,
);
export const BANK = svg(
  <>
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <path d="M2 10h20M6 15h3" />
  </>,
);
export const GRID = svg(
  <>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
  </>,
  1.5,
);
export const DOC = svg(
  <>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z" />
    <path d="M14 2v6h6M9 13h6M9 17h6" />
  </>,
);
export const REOPEN = svg(
  <>
    <path d="M1 4v6h6" />
    <path d="M3.5 15a9 9 0 1 0 2-9.5L1 10" />
  </>,
);
export const WALLET = svg(
  <>
    <path d="M3 7a2 2 0 0 1 2-2h13v4" />
    <path d="M3 7v11a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z" />
    <circle cx="16.5" cy="14.5" r="1" />
  </>,
);

// Icon trang khách hàng (đặt vé online).
export const PIN = svg(
  <>
    <path d="M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12Z" />
    <circle cx="12" cy="9" r="2.5" />
  </>,
);
export const PHONE = svg(
  <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" />,
);
export const MAIL = svg(
  <>
    <rect x="2" y="4" width="20" height="16" rx="2" />
    <path d="m22 7-10 6L2 7" />
  </>,
);
export const SHIELD = svg(<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />);
export const ARROW_RIGHT = svg(<path d="M5 12h14M13 6l6 6-6 6" />);
export const TICKET = svg(
  <>
    <path d="M3 10a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1a2 2 0 0 0 0 4v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a2 2 0 0 0 0-4Z" />
    <path d="M9 8v8" />
  </>,
);
export const WIFI = svg(
  <>
    <path d="M5 12.5a10 10 0 0 1 14 0M2 9a15 15 0 0 1 20 0M8.5 16a5 5 0 0 1 7 0" />
    <circle cx="12" cy="19.5" r=".8" />
  </>,
);
export const BOLT = svg(<path d="M13 2 4 14h7l-1 8 9-12h-7Z" />);
export const BOTTLE = svg(
  <>
    <path d="M10 2h4v3l1.5 3v12a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V8L10 5Z" />
    <path d="M8.5 12h7" />
  </>,
);
export const BLANKET = svg(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 10h18M9 4v16" />
  </>,
);
export const INFO = svg(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4M12 8h.01" />
  </>,
);

// Loa thông báo (tuyển dụng).
export const MEGAPHONE = svg(
  <>
    <path d="m3 11 18-5v12L3 14v-3z" />
    <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
  </>,
);
