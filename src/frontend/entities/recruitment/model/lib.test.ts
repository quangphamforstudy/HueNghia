import { describe, expect, it } from 'vitest';
import { countPosts, filterPosts, isSafeImage, newPostId, parseCategory, sortNewest, splitPublic } from './lib';
import type { RecruitmentPost } from './types';
import { validateRecruitment } from './validation';

const post = (id: string, over: Partial<RecruitmentPost> = {}): RecruitmentPost => ({
  id,
  title: `Bài ${id}`,
  category: 'office',
  excerpt: '',
  content: '',
  image: '',
  date: '2026-09-01',
  status: 'active',
  featured: false,
  ...over,
});

describe('mã bài, khối', () => {
  it('mã bắt đầu rc_ và khác nhau', () => {
    expect(newPostId(1, 0.5)).toMatch(/^rc_/);
    expect(newPostId(1000, 0.123)).not.toBe(newPostId(1001, 0.123));
  });
  it('parseCategory chỉ nhận khối hợp lệ', () => {
    expect(parseCategory('driver')).toBe('driver');
    expect(parseCategory('x')).toBeNull();
    expect(parseCategory(null)).toBeNull();
  });
});

describe('sắp xếp / lọc', () => {
  it('mới nhất trước, cùng ngày thì id lớn trước', () => {
    const list = [post('a', { date: '2026-08-01' }), post('b', { date: '2026-09-01' }), post('c', { date: '2026-09-01' })];
    expect(sortNewest(list).map((p) => p.id)).toEqual(['c', 'b', 'a']);
  });
  it('lọc theo từ khoá, khối, trạng thái', () => {
    const list = [post('a', { title: 'Tuyển tài xế', category: 'driver' }), post('b', { excerpt: 'kế toán', status: 'hidden' }), post('c')];
    const f = { search: '', category: '' as const, status: '' as const };
    expect(filterPosts(list, f)).toHaveLength(3);
    expect(filterPosts(list, { ...f, search: 'TÀI XẾ' }).map((p) => p.id)).toEqual(['a']);
    expect(filterPosts(list, { ...f, search: 'kế toán' }).map((p) => p.id)).toEqual(['b']);
    expect(filterPosts(list, { ...f, category: 'driver' }).map((p) => p.id)).toEqual(['a']);
    expect(filterPosts(list, { ...f, status: 'hidden' }).map((p) => p.id)).toEqual(['b']);
  });
  it('số liệu tóm tắt', () => {
    expect(countPosts([post('a', { category: 'driver' }), post('b', { status: 'hidden' }), post('c')])).toEqual({ total: 3, office: 2, driver: 1, active: 2 });
  });
});

describe('isSafeImage', () => {
  it('chỉ nhận data:image và http(s)', () => {
    expect(isSafeImage('data:image/jpeg;base64,AAAA')).toBe(true);
    expect(isSafeImage('https://a/b.png')).toBe(true);
    expect(isSafeImage('javascript:alert(1)')).toBe(false);
    expect(isSafeImage('data:text/html;base64,AAAA')).toBe(false);
    expect(isSafeImage('')).toBe(false);
  });
});

describe('trang khách', () => {
  it('chỉ lấy bài active; nổi bật vẫn có mặt trong "Tất cả"', () => {
    const { featured, all } = splitPublic([post('a', { featured: true }), post('b', { status: 'hidden', featured: true }), post('c')]);
    expect(featured.map((p) => p.id)).toEqual(['a']);
    expect(all.map((p) => p.id)).toEqual(['c', 'a']);
  });
});

describe('validateRecruitment', () => {
  const ok = { title: 'Tuyển tài xế', category: 'driver' as const, excerpt: '', content: '', image: '', date: '2026-09-01', status: 'active' as const, featured: false };
  it('hợp lệ', () => expect(validateRecruitment(ok)).toEqual({}));
  it('thiếu tiêu đề / ngày sai / mô tả quá dài', () => {
    expect(validateRecruitment({ ...ok, title: '  ' }).title).toBeTruthy();
    expect(validateRecruitment({ ...ok, date: '' }).date).toBeTruthy();
    expect(validateRecruitment({ ...ok, date: '2026-13-45' }).date).toBeTruthy();
    expect(validateRecruitment({ ...ok, excerpt: 'x'.repeat(301) }).excerpt).toBeTruthy();
  });
});
