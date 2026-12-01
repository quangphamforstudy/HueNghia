import type { QueryState } from '@/shared/api';
import { ak } from '@/shared/ui';
import type { CatalogPermission, PermissionCatalog } from '../model/employeeType';
import { CheckGroupPicker } from './CheckGroupPicker';

/**
 * Khung chọn quyền theo nhóm (permission_groups), có ô "chọn cả nhóm". Không truyền `onChange` = chế độ chỉ xem.
 *  - `hide`: quyền không hiện (vd quyền protects_holder ở loại thường).
 */
export function PermissionPicker({
  title,
  hint,
  catalog,
  value,
  onChange,
  hide,
  locked,
}: {
  title: string;
  hint?: string;
  catalog: QueryState<PermissionCatalog>;
  value: string[];
  onChange?: (next: string[]) => void;
  hide?: (p: CatalogPermission) => boolean;
  /** Ô khoá: vẫn hiện nhưng không tick/bỏ tick được (vd quyền ngoài trần ủy quyền). */
  locked?: (p: CatalogPermission) => { reason: string } | null;
}) {
  const groups = (catalog.status === 'success' ? catalog.data.groups : [])
    .map((g) => ({
      key: g.key,
      label: g.label,
      items: g.items
        .filter((p) => !hide?.(p))
        .map((p) => {
          const lock = locked?.(p);
          return { key: p.key, label: p.label, title: lock ? lock.reason : p.description || undefined, disabled: !!lock };
        }),
    }))
    .filter((g) => g.items.length);

  return (
    <CheckGroupPicker title={title} hint={hint} groups={groups} value={value} onChange={onChange}>
      {catalog.status === 'loading' && <div className={ak.hintInline}>Đang tải danh mục quyền...</div>}
      {catalog.status === 'error' && <div className={ak.textRed}>Không tải được danh mục quyền: {catalog.message}</div>}
      {catalog.status === 'success' && !groups.length && <div className={ak.hintInline}>Chưa có quyền nào trong hệ thống.</div>}
    </CheckGroupPicker>
  );
}
