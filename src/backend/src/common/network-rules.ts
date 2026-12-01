// Quy tắc THUẦN của module Mạng lưới tuyến (Trạm xe + Tuyến xe), bám Plan/station-erd.mmd, Plan/route-erd.mmd và
// src/frontend/entities/network/model/{lib,usage,validation}.ts — hai bên phải cùng câu chữ để lỗi 409 IN_USE hiển thị nguyên văn.

const noAccents = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd');

/** Mã tỉnh = chữ cái đầu mỗi từ ("Sài Gòn" → SG); trùng thì thêm số (SG2, SG3...). */
export function regionCode(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = noAccents(name).split(/\s+/).filter(Boolean).map((w) => w[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'T';
  let code = base;
  for (let n = 2; used.has(code); n++) code = base + n;
  return code;
}

/** Mã trạm = mã tỉnh + số thứ tự 2 chữ số, tiếp theo số lớn nhất trong CÙNG tỉnh (SG03). */
export function stationCode(regionCodeValue: string, codesInRegion: string[]): string {
  const max = codesInRegion.reduce((m, c) => (c.startsWith(regionCodeValue) ? Math.max(m, Number(c.slice(regionCodeValue.length)) || 0) : m), 0);
  return `${regionCodeValue}${String(max + 1).padStart(2, '0')}`;
}

/** Mã điểm dừng: D001, D002... tiếp theo số lớn nhất trên toàn bảng. */
export const stopCode = (codes: string[]) => `D${String(codes.reduce((m, c) => Math.max(m, Number(c.slice(1)) || 0), 0) + 1).padStart(3, '0')}`;

/** Lộ trình của hướng theo thứ tự: tỉnh đi, các tỉnh giữa, tỉnh đến. */
export const directionPath = (from: number, via: number[], to: number) => [from, ...via, to];

/** Mã hướng = ghép mã các tỉnh theo lộ trình, chữ thường: "sg-ct-ag". */
export const directionCode = (regionCodes: string[]) => regionCodes.map((c) => c.toLowerCase()).join('-');

/** Lỗi của hướng (CHECK của ERD), hoặc null. */
export function directionError(from: number, via: number[], to: number): string | null {
  if (from === to) return 'Tỉnh đến phải khác tỉnh đi.';
  if (via.includes(from) || via.includes(to) || new Set(via).size !== via.length) return 'Tỉnh giữa không được trùng tỉnh đi, tỉnh đến hoặc nhau.';
  return null;
}

/** Mã tuyến (route.abbr) dạng chuẩn: bỏ dấu, chữ hoa, chỉ giữ A-Z, 0-9 và "-". Rỗng → null. */
export const normalizeAbbr = (s: string | null | undefined): string | null => noAccents(s ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '') || null;

/** Tên tuyến sao chép: "<tên> (Copy)", trùng thì "(Copy 2)", "(Copy 3)"... */
export function copyLabel(label: string, taken: string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  let name = `${label} (Copy)`;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${label} (Copy ${n})`;
  return name;
}

const SHOWN = 3;
/** Tối đa 3 tên, còn nữa thì thêm "…": "a, b, c, …". */
export const shortList = (names: string[]) => `${names.slice(0, SHOWN).join(', ')}${names.length > SHOWN ? ', …' : ''}`;

export interface RouteStations {
  from: number[];
  to: number[];
  pickup: number[];
}

/**
 * Lỗi trạm của tuyến, hoặc null. `path` là lộ trình của hướng; `regionOf` tra tỉnh của trạm (trạm không có trong map = không tồn tại).
 * Trạm đi: ≥ 1, thuộc tỉnh đi. Trạm đến: đúng 1, thuộc tỉnh đến. Trạm nhận thêm: tuỳ chọn, nằm trên lộ trình.
 */
export function routeStationsError(s: RouteStations, path: number[], regionOf: Map<number, number>): string | null {
  if (!s.from.length) return 'Chọn trạm đi.';
  if (s.to.length !== 1) return 'Chọn đúng 1 trạm đến.';
  if ([...s.from, ...s.to, ...s.pickup].some((id) => !regionOf.has(id))) return 'Trạm không tồn tại.';
  if (s.from.some((id) => regionOf.get(id) !== path[0])) return 'Trạm đi phải thuộc tỉnh đi của hướng.';
  if (s.to.some((id) => regionOf.get(id) !== path[path.length - 1])) return 'Trạm đến phải thuộc tỉnh đến của hướng.';
  if (s.pickup.some((id) => !path.includes(regionOf.get(id)!))) return 'Trạm nhận thêm phải nằm trên lộ trình của hướng.';
  return null;
}
