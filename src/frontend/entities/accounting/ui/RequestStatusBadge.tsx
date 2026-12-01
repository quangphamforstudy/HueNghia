import { ak, cx } from '@/shared/ui';
import { REQUEST_STATUS_LABEL } from '../model/types';
import type { RequestStatus } from '../model/types';

const TONE: Record<RequestStatus, string> = { PENDING: ak.badgeBlue, APPROVED: ak.badgeOn, REJECTED: ak.badgeRed, CANCELLED: ak.badgeOff };

/** Nhãn trạng thái yêu cầu chi (K6): Chờ duyệt / Đã duyệt / Từ chối / Đã hủy. */
export const RequestStatusBadge = ({ status }: { status: RequestStatus }) => <span className={cx(ak.badge, TONE[status])}>{REQUEST_STATUS_LABEL[status]}</span>;
