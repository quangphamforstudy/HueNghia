// Thông báo tuyển dụng (Plan/ERD_TuyenDung, BACKEND_TODO C30): Admin thêm / sửa / ẩn / xoá bài; khách đọc bài `active` qua /public/recruitment-posts (không cần đăng nhập).
// Hợp đồng JSON theo frontend entities/recruitment/api/recruitmentApi.ts. Quyền tạm dùng manage_hr (FE access.ts); đổi khóa riêng chỉ cần sửa ADMIN_KEY.
// Backend lọc HTML (common/html-sanitize.ts) và kiểm ảnh data URL khi lưu — không tin frontend.
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post, Query } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Prisma, type RecruitmentPost } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ActivityService } from '../common/activity';
import { conflict, invalid, notFound } from '../common/api-error';
import { Auth, AuthCtx, Public, RequirePermission } from '../common/auth';
import { isRealDate } from '../common/booking-rules';
import { bulk } from '../common/bulk';
import { sanitizeHtml } from '../common/html-sanitize';

const ADMIN_KEY = 'manage_hr';
const CATEGORIES = ['office', 'driver'] as const;
const STATUSES = ['active', 'hidden'] as const;
const MAX_IMAGE = 3_000_000; // ký tự data URL (frontend chặn ~2,8 triệu)
const MAX_CONTENT = 200_000;
const ID_RE = /^rc_[A-Za-z0-9]{3,40}$/;
const IMAGE_RE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

class PostFields {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsIn(CATEGORIES) category?: (typeof CATEGORIES)[number];
  @IsOptional() @IsString() @MaxLength(300) excerpt?: string;
  @IsOptional() @IsString() @MaxLength(MAX_CONTENT) content?: string;
  @IsOptional() @IsString() @MaxLength(MAX_IMAGE) image?: string;
  @IsOptional() @Matches(DATE_RE, { message: 'Ngày đăng phải dạng YYYY-MM-DD.' }) date?: string;
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
  @IsOptional() @IsBoolean() featured?: boolean;
}
class CreateBody extends PostFields {
  @Matches(ID_RE, { message: 'Mã bài phải dạng rc_xxxx.' }) id: string;
}
class DeleteManyBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(60, { each: true }) ids: string[];
}
class PublicQuery {
  @IsOptional() @IsIn(CATEGORIES) category?: (typeof CATEGORIES)[number];
}

type Fields = Omit<RecruitmentPost, 'id' | 'created_at' | 'updated_at' | 'date'> & { date: string };
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const full = (r: RecruitmentPost) => ({ id: r.id, title: r.title, category: r.category, excerpt: r.excerpt, content: r.content, image: r.image, date: dateOnly(r.date), status: r.status, featured: r.featured });
// Nhật ký không chứa ảnh / HTML dài.
const snapshot = (r: RecruitmentPost) => ({ ...full(r), image: r.image ? `(ảnh ${r.image.length} ký tự)` : '', content: `(${r.content.length} ký tự)` });

/** Gộp các trường gửi lên vào bài hiện có (hoặc bài trống), kiểm hợp lệ và lọc HTML. */
function merge(cur: Fields | null, b: PostFields): Fields {
  const f: Fields = {
    title: (b.title ?? cur?.title ?? '').trim(), category: b.category ?? cur?.category ?? '', excerpt: (b.excerpt ?? cur?.excerpt ?? '').trim(),
    content: b.content != null ? sanitizeHtml(b.content) : cur?.content ?? '', image: b.image ?? cur?.image ?? '', date: b.date ?? cur?.date ?? '',
    status: b.status ?? cur?.status ?? 'active', featured: b.featured ?? cur?.featured ?? false,
  };
  if (!f.title) throw invalid('VALIDATION_ERROR', 'Nhập tiêu đề bài tuyển dụng.');
  if (!f.category) throw invalid('VALIDATION_ERROR', 'Chọn khối tuyển dụng.');
  if (!isRealDate(f.date)) throw invalid('VALIDATION_ERROR', 'Ngày đăng không hợp lệ.');
  if (f.content.length > MAX_CONTENT) throw invalid('VALIDATION_ERROR', 'Nội dung quá dài.');
  if (f.image && !IMAGE_RE.test(f.image)) throw invalid('VALIDATION_ERROR', 'Ảnh phải là data URL png / jpeg / gif / webp.');
  return f;
}

@Injectable()
export class RecruitmentService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  private async load(id: string) {
    const r = await this.db.recruitmentPost.findUnique({ where: { id } });
    if (!r) throw notFound('Không tìm thấy bài tuyển dụng.');
    return r;
  }
  private log(ctx: AuthCtx, action: 'create' | 'update' | 'delete', id: string, summary: string, before: object | null, after: object | null, tx: Prisma.TransactionClient) {
    return this.activity.log(ctx, { category: 'admin', event_type: action, entity: 'recruitment_post', entity_id: id, summary, detail: { before, after } }, tx);
  }

  list = async () => (await this.db.recruitmentPost.findMany({ orderBy: [{ date: 'desc' }, { created_at: 'desc' }] })).map(full);

  async create(ctx: AuthCtx, b: CreateBody) {
    const f = merge(null, b);
    if (await this.db.recruitmentPost.findUnique({ where: { id: b.id }, select: { id: true } })) throw conflict('DUPLICATE_ID', 'Mã bài đã tồn tại.');
    return this.db.$transaction(async (tx) => {
      const r = await tx.recruitmentPost.create({ data: { id: b.id, ...f, date: new Date(f.date) } });
      await this.log(ctx, 'create', r.id, `Thêm bài tuyển dụng "${r.title}"`, null, snapshot(r), tx);
      return full(r);
    });
  }

  async update(ctx: AuthCtx, id: string, b: PostFields) {
    const cur = await this.load(id);
    const f = merge({ ...cur, date: dateOnly(cur.date) }, b);
    return this.db.$transaction(async (tx) => {
      const r = await tx.recruitmentPost.update({ where: { id }, data: { ...f, date: new Date(f.date) } });
      await this.log(ctx, 'update', id, `Sửa bài tuyển dụng "${r.title}"`, snapshot(cur), snapshot(r), tx);
      return full(r);
    });
  }

  async remove(ctx: AuthCtx, id: string) {
    const cur = await this.load(id);
    await this.db.$transaction(async (tx) => {
      await tx.recruitmentPost.delete({ where: { id } });
      await this.log(ctx, 'delete', id, `Xoá bài tuyển dụng "${cur.title}"`, snapshot(cur), null, tx);
    });
  }

  removeMany = (ctx: AuthCtx, ids: string[]) => bulk(ids, (id) => this.remove(ctx, id));

  // ----- công khai -----

  /** Danh sách cho khách: chỉ bài active, KHÔNG kèm content. */
  async publicList(category?: string) {
    const rows = await this.db.recruitmentPost.findMany({ where: { status: 'active', ...(category ? { category } : {}) }, orderBy: [{ date: 'desc' }, { created_at: 'desc' }] });
    return rows.map((r) => ({ ...full(r), content: '' }));
  }
  async publicOne(id: string) {
    const r = await this.db.recruitmentPost.findFirst({ where: { id, status: 'active' } });
    if (!r) throw notFound('Không tìm thấy bài tuyển dụng.');
    return full(r);
  }
}

@Controller('admin/recruitment-posts')
export class RecruitmentAdminController {
  constructor(private readonly s: RecruitmentService) {}

  @RequirePermission(ADMIN_KEY) @Get() list() { return this.s.list(); }
  @RequirePermission(ADMIN_KEY) @Post() create(@Auth() ctx: AuthCtx, @Body() b: CreateBody) { return this.s.create(ctx, b); }
  @RequirePermission(ADMIN_KEY) @Post('delete-many') @HttpCode(200) removeMany(@Auth() ctx: AuthCtx, @Body() b: DeleteManyBody) { return this.s.removeMany(ctx, b.ids); }
  @RequirePermission(ADMIN_KEY) @Patch(':id') update(@Auth() ctx: AuthCtx, @Param('id') id: string, @Body() b: PostFields) { return this.s.update(ctx, id, b); }
  @RequirePermission(ADMIN_KEY) @Delete(':id') @HttpCode(204) remove(@Auth() ctx: AuthCtx, @Param('id') id: string) { return this.s.remove(ctx, id); }
}

@Controller('public/recruitment-posts')
export class RecruitmentPublicController {
  constructor(private readonly s: RecruitmentService) {}

  @Public() @Get() list(@Query() q: PublicQuery) { return this.s.publicList(q.category); }
  @Public() @Get(':id') one(@Param('id') id: string) { return this.s.publicOne(id); }
}
