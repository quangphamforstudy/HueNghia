import { Injectable } from '@nestjs/common';
import { Db, PrismaService } from '../prisma.service';

export interface Who {
  userId?: string | null;
  username?: string | null;
  sessionId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

export interface LogEvent {
  category: 'auth' | 'admin';
  event_type: string;
  entity?: string;
  entity_id?: string;
  summary?: string;
  detail?: object;
}

// Dịch vụ ghi nhật ký hoạt động (activity_logs); truyền client giao dịch để nhật ký commit / rollback cùng nghiệp vụ.
@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ghi nhật ký; truyền `db` là client giao dịch để log commit/rollback cùng nghiệp vụ. */
  async log(who: Who, e: LogEvent, db: Db = this.prisma) {
    await db.activityLog.create({
      data: {
        category: e.category,
        event_type: e.event_type,
        entity: e.entity,
        entity_id: e.entity_id,
        summary: e.summary,
        detail: e.detail,
        user_id: who.userId ?? null,
        username: who.username ?? null,
        session_id: who.sessionId ?? null,
        ip: who.ip ?? null,
        user_agent: who.userAgent ?? null,
      },
    });
  }
}

/** Thu hồi mọi phiên còn hiệu lực của user (trừ `exceptSessionId`). Trả số phiên đã thu hồi. */
export async function revokeSessions(db: Db, userId: string, reason: string, exceptSessionId?: string) {
  const { count } = await db.userSession.updateMany({
    where: { user_id: userId, revoked_at: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revoked_at: new Date(), revoke_reason: reason },
  });
  return count;
}
