import { mockApiError } from '@/shared/api';

/**
 * Dữ liệu giả CHO THÔNG BÁO TUYỂN DỤNG khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true): đủ API Admin lẫn công khai trên MỘT kho
 * trong bộ nhớ trang (F5 là về ban đầu), nên Admin ẩn / hiện / sửa bài thì trang khách đổi theo. JSON bám hợp đồng ở
 * entities/recruitment/api/recruitmentApi.ts. Mock KHÔNG kiểm khoá quyền — backend kiểm.
 */

type Row = Record<string, unknown>;

const body = (intro: string, items: string[]) => `<p>${intro}</p><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul><p>Liên hệ: Phòng Hành chính – Nhân sự, hotline <strong>1900 6067</strong>.</p>`;

const posts: Row[] = [
  {
    id: 'rc_seed_1', category: 'office', title: 'Tuyển nhân viên phòng vé — Chi nhánh Sài Gòn',
    excerpt: 'Cần tuyển nhân viên bán vé, tư vấn khách hàng tại quầy vé 508 Kinh Dương Vương, ưu tiên có kinh nghiệm ngành vận tải hành khách.',
    content: `<h3>Mô tả công việc</h3>${body('Bán vé, tư vấn lộ trình, xử lý đặt chỗ qua điện thoại, phối hợp điều hành phơi xe.', ['Tốt nghiệp THPT trở lên, giao tiếp tốt', 'Sử dụng thành thạo máy tính văn phòng, ưu tiên biết Excel', 'Lương thoả thuận theo năng lực, thưởng doanh số, BHXH đầy đủ'])}`,
    image: '', date: '2026-09-10', status: 'active', featured: true,
  },
  {
    id: 'rc_seed_2', category: 'office', title: 'Tuyển kế toán nội bộ — Ưu tiên có kinh nghiệm ngành vận tải',
    excerpt: 'Kế toán tổng hợp làm việc tại văn phòng, phụ trách thu chi, đối soát doanh thu các trạm và tuyến.',
    content: `<h3>Mô tả công việc</h3>${body('Hạch toán thu chi hằng ngày, đối soát doanh thu vé theo tuyến, lập báo cáo tài chính định kỳ.', ['Tốt nghiệp Cao đẳng / Đại học chuyên ngành Kế toán', 'Tối thiểu 1 năm kinh nghiệm', 'Lương thoả thuận, xét tăng lương định kỳ'])}`,
    image: '', date: '2026-09-05', status: 'active', featured: false,
  },
  {
    id: 'rc_seed_3', category: 'office', title: 'Tuyển nhân viên tổng đài chăm sóc khách hàng',
    excerpt: 'Trực tổng đài tiếp nhận đặt vé, tra cứu vé, hỗ trợ khách hàng qua điện thoại và Zalo.',
    content: `<h3>Mô tả công việc</h3>${body('Tiếp nhận cuộc gọi, tin nhắn đặt vé, tra cứu vé, giải đáp thắc mắc và ghi nhận phản hồi.', ['Giọng nói rõ ràng, kiên nhẫn', 'Có thể làm ca, kể cả cuối tuần', 'Lương cứng + phụ cấp ca, đào tạo nghiệp vụ từ đầu'])}`,
    image: '', date: '2026-08-28', status: 'active', featured: true,
  },
  {
    id: 'rc_seed_4', category: 'office', title: 'Tuyển nhân viên điều hành bến xe — Trạm Long Xuyên',
    excerpt: 'Điều phối phơi xe, xếp tài, giám sát giờ xuất bến tại trạm Long Xuyên, An Giang.',
    content: `<h3>Mô tả công việc</h3>${body('Điều phối phơi xe theo lịch, xếp tài xế và phụ xe, giám sát giờ xuất bến.', ['Nắm rõ địa bàn An Giang', 'Có khả năng xử lý tình huống', 'Lương thoả thuận, phụ cấp trách nhiệm'])}`,
    image: '', date: '2026-08-20', status: 'hidden', featured: false,
  },
  {
    id: 'rc_seed_5', category: 'driver', title: 'Tuyển tài xế chạy tuyến Sài Gòn — An Giang, thu nhập 15–20 triệu/tháng',
    excerpt: 'Cần tuyển tài xế bằng D/E chạy tuyến cố định Sài Gòn — Long Xuyên / Châu Đốc, thu nhập ổn định.',
    content: `<h3>Mô tả công việc</h3>${body('Lái xe khách đúng tuyến và lịch trình được phân công, đảm bảo an toàn và giờ giấc.', ['Bằng lái hạng D/E còn hạn', 'Có kinh nghiệm chạy tuyến cố định, lý lịch rõ ràng', 'Thu nhập 15–20 triệu/tháng, thưởng an toàn, hỗ trợ ăn nghỉ dọc tuyến'])}`,
    image: '', date: '2026-09-12', status: 'active', featured: true,
  },
  {
    id: 'rc_seed_6', category: 'driver', title: 'Tuyển tài xế trung chuyển nội thành — Có xe đưa đón',
    excerpt: 'Chạy trung chuyển đón, trả khách nội thành TP.HCM ra bến xe chính, xe công ty, không cần góp vốn.',
    content: `<h3>Mô tả công việc</h3>${body('Đón, trả khách tại các điểm hẹn nội thành, đưa ra trạm chính đúng giờ xe xuất bến.', ['Bằng lái hạng B2 trở lên', 'Thông thạo đường TP.HCM', 'Lương + phụ cấp theo chuyến, xe công ty cấp, đóng BHXH'])}`,
    image: '', date: '2026-09-01', status: 'active', featured: false,
  },
];

const newestFirst = (a: Row, b: Row) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id));
const find = (id: string) => posts.find((p) => p.id === id);
const notFound = () => mockApiError(404, 'NOT_FOUND', 'Không tìm thấy bài tuyển dụng.');
const clean = (b: Row): Row => ({
  title: String(b.title ?? '').trim(),
  category: b.category === 'driver' ? 'driver' : 'office',
  excerpt: String(b.excerpt ?? '').trim(),
  content: String(b.content ?? ''),
  image: String(b.image ?? ''),
  date: String(b.date ?? ''),
  status: b.status === 'hidden' ? 'hidden' : 'active',
  featured: b.featured === true,
});

export function handleRecruitmentMock(path: string, method: string, body: unknown): unknown {
  const [pathname, query = ''] = path.split('?');
  const b = (body ?? {}) as Row;

  if (pathname === '/public/recruitment-posts' && method === 'GET') {
    const cat = new URLSearchParams(query).get('category');
    return posts
      .filter((p) => p.status === 'active' && (!cat || p.category === cat))
      .sort(newestFirst)
      .map((p) => ({ ...p, content: '' }));
  }
  const pub = /^\/public\/recruitment-posts\/([^/]+)$/.exec(pathname);
  if (pub && method === 'GET') {
    const p = find(decodeURIComponent(pub[1]));
    if (!p || p.status !== 'active') throw notFound();
    return p;
  }

  if (pathname === '/admin/recruitment-posts') {
    if (method === 'GET') return [...posts].sort(newestFirst);
    if (method === 'POST') {
      const id = String(b.id ?? '');
      if (!/^rc_[a-z0-9]{3,40}$/i.test(id)) throw mockApiError(422, 'VALIDATION', 'Mã bài không hợp lệ.');
      if (find(id)) throw mockApiError(409, 'DUPLICATE_ID', 'Mã bài đã tồn tại.');
      if (!String(b.title ?? '').trim()) throw mockApiError(422, 'VALIDATION', 'Vui lòng nhập tiêu đề bài tuyển dụng.');
      posts.push({ id, ...clean(b) });
      return { id };
    }
  }
  if (pathname === '/admin/recruitment-posts/delete-many' && method === 'POST') return undefined; // app/mockBulk.ts tách thành từng DELETE
  const one = /^\/admin\/recruitment-posts\/([^/]+)$/.exec(pathname);
  if (one) {
    const p = find(decodeURIComponent(one[1]));
    if (!p) throw notFound();
    if (method === 'PATCH') {
      // Chỉ { status } / { featured } → đổi riêng; còn lại là sửa đủ trường.
      if ('title' in b) Object.assign(p, clean(b));
      else {
        if (b.status === 'active' || b.status === 'hidden') p.status = b.status;
        if (typeof b.featured === 'boolean') p.featured = b.featured;
      }
      return { id: p.id };
    }
    if (method === 'DELETE') {
      posts.splice(posts.indexOf(p), 1);
      return null;
    }
  }
  return undefined;
}
