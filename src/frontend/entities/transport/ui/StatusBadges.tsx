import { StatusBadge } from '@/shared/ui';

/** Nhãn "Được Kích Hoạt / Chưa Kích Hoạt" như getActiveBadge() của source cũ. */
export function ActiveBadge({ active }: { active: boolean }) {
  return <StatusBadge tone={active ? 'on' : 'off'}>{active ? 'Được Kích Hoạt' : 'Chưa Kích Hoạt'}</StatusBadge>;
}

/** Nhãn "Đã xóa / Chưa Xóa" — xoá mềm (deleted_at). */
export function DeletedBadge({ deleted }: { deleted: boolean }) {
  return <StatusBadge tone={deleted ? 'off' : 'on'}>{deleted ? 'Đã xóa' : 'Chưa Xóa'}</StatusBadge>;
}

export function YesNoBadge({ value }: { value: boolean }) {
  return <StatusBadge tone={value ? 'on' : 'off'}>{value ? 'Có' : 'Không'}</StatusBadge>;
}
