import type { Direction, Region, Route } from './types';

export const byOrder = <T extends { sortOrder: number }>(a: T, b: T) => a.sortOrder - b.sortOrder;

/** Lộ trình đầy đủ của hướng: tỉnh đi, các tỉnh giữa theo thứ tự, tỉnh đến. */
export const directionPath = (d: Pick<Direction, 'fromRegionId' | 'viaRegionIds' | 'toRegionId'>) => [d.fromRegionId, ...d.viaRegionIds, d.toRegionId];

export const nameOf = (list: { id: number; name: string }[], id: number | null | undefined) => list.find((x) => x.id === id)?.name ?? '';

export interface RegionGroup<T> {
  region: Region | null;
  items: T[];
}

/** Gom theo tỉnh đúng thứ tự trên quãng đường; mục không có tỉnh hợp lệ (mồ côi) dồn xuống nhóm cuối `region: null`. */
export function groupByRegion<T>(items: T[], regions: Region[], regionOf: (t: T) => number | null | undefined): RegionGroup<T>[] {
  const groups = [...regions].sort(byOrder).map((region) => ({ region: region as Region | null, items: items.filter((t) => regionOf(t) === region.id) }));
  const orphans = items.filter((t) => !regions.some((r) => r.id === regionOf(t)));
  return [...groups, { region: null, items: orphans }].filter((g) => g.items.length);
}

/** Mã tuyến (route.abbr) dạng chuẩn: bỏ dấu, chữ hoa, chỉ giữ A-Z, 0-9 và "-". */
export const normalizeAbbr = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');

/** Gợi ý mã tuyến từ tên tuyến: chữ đầu mỗi từ, mỗi đoạn tách bởi gạch ngang — "Sài Gòn - Long Xuyên" → "SG-LX". */
export const suggestAbbr = (label: string) =>
  label
    .split(/[-–—]/)
    .map((part) =>
      normalizeAbbr(
        part
          .split(/[\s.]+/)
          .map((w) => w.charAt(0))
          .join(''),
      ),
    )
    .filter(Boolean)
    .join('-');

/** Tên tuyến sao chép: "<tên> (Copy)", trùng thì "(Copy 2)", "(Copy 3)"... — dùng cho dữ liệu giả, backend thật tự sinh. */
export function copyLabel(label: string, routes: Pick<Route, 'label'>[]): string {
  const taken = new Set(routes.map((r) => r.label));
  let name = `${label} (Copy)`;
  for (let n = 2; taken.has(name); n++) name = `${label} (Copy ${n})`;
  return name;
}
