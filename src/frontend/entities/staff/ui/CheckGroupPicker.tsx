import type { ReactNode } from 'react';
import { ak, cx } from '@/shared/ui';
import styles from './PermissionPicker.module.css';

export interface CheckGroup {
  key: string;
  label: string;
  /** `disabled` = ô khoá (vd quyền ngoài trần ủy quyền): vẫn hiện, không đổi được; "chọn cả nhóm" bỏ qua ô khoá. */
  items: { key: string; label: string; title?: string; disabled?: boolean }[];
}

/**
 * Khung tick theo nhóm, có ô "chọn cả nhóm" — dùng chung cho chọn quyền (PermissionPicker), trạm theo khu vực và khu vực được xem.
 * Không truyền `onChange` = chế độ chỉ xem. `children` hiện giữa nhãn và các nhóm (trạng thái tải, lỗi).
 */
export function CheckGroupPicker({
  title,
  hint,
  groups,
  value,
  onChange,
  children,
}: {
  title: string;
  hint?: string;
  groups: CheckGroup[];
  value: string[];
  onChange?: (next: string[]) => void;
  children?: ReactNode;
}) {
  const selected = new Set(value);
  const edit = (keys: string[], on: boolean) => {
    if (!onChange) return;
    const next = new Set(selected);
    keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
    onChange([...next]);
  };

  return (
    <div className={ak.fld}>
      <label>{title}</label>
      {hint && <div className={ak.fieldHint}>{hint}</div>}
      {children}
      <div className={cx(styles.permGroups, groups.length === 1 && styles.permGroupsOne)}>
        {groups.map((g) => {
          const keys = g.items.filter((p) => !p.disabled).map((p) => p.key);
          const all = keys.length > 0 && keys.every((k) => selected.has(k));
          return (
            <div key={g.key} className={styles.permGroup}>
              <label className={cx(styles.permCheck, styles.permGroupHead)}>
                <input
                  type="checkbox"
                  checked={all}
                  disabled={!onChange || !keys.length}
                  onChange={(e) => edit(keys, e.target.checked)}
                  aria-label={`Chọn cả nhóm ${g.label}`}
                />
                <b>{g.label}</b>
              </label>
              <div className={styles.permItems}>
                {g.items.map((p) => (
                  <label key={p.key} className={styles.permCheck} title={p.title}>
                    <input type="checkbox" checked={selected.has(p.key)} disabled={!onChange || p.disabled} onChange={(e) => edit([p.key], e.target.checked)} />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
