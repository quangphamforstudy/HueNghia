// Public API của entity "session" — các layer trên chỉ import từ đây.
export type { Session, SessionUser, Role, PermissionKey, SessionState } from './model/types';
export { useSessionState, getSessionState, setAuthenticated, setAnonymous, restoreSession } from './model/sessionStore';
export { SESSION_ENDED_MESSAGE, markSessionEnded, hasSessionEnded, clearSessionEnded } from './model/sessionNotice';
export {
  PERMISSION_KEYS,
  ROOT_ROLE_CODE,
  isRootAdmin,
  hasPermission,
  ADMIN_PAGE_PERMISSIONS,
  canAccessPath,
  firstAllowedPath,
  useSession,
  usePermission,
} from './model/access';
export type { KnownPermission } from './model/access';
export { toSession } from './api/sessionDto';
export type { SessionDto } from './api/sessionDto';
