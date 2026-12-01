import { ak, FieldError, fieldA11y, SearchSelect, ThousandField } from '@/shared/ui';
import type { Errors, RequestField } from '../model/validation';
import type { AccountingOptions, ExpenseGroup } from '../model/types';

export interface ExpenseFieldValues {
  stationId: string;
  categoryId: string;
  vehicleId: string;
  payee: string;
  amount: string;
}

/** Các ô dùng chung của form Yêu cầu chi và Phiếu chi trực tiếp: trạm, hạng mục (Nhóm › Hạng mục), biển số, người nhận, số tiền (K4, K8). */
export function ExpenseFields<T extends ExpenseFieldValues>({
  form,
  set,
  errors,
  options,
  groups,
}: {
  form: T;
  set: <K extends keyof ExpenseFieldValues>(key: K, value: string) => void;
  errors: Errors<RequestField>;
  options: AccountingOptions;
  groups: ExpenseGroup[];
}) {
  // Hạng mục đã tắt không chọn được cho bản ghi mới (K10); giữ lại hạng mục đang chọn khi mở bản ghi cũ.
  const categoryOptions = [
    { value: '', label: '— Chọn hạng mục chi —' },
    ...groups.flatMap((g) =>
      g.categories
        .filter((c) => (g.isActive && c.isActive) || String(c.id) === form.categoryId)
        .map((c) => ({ value: String(c.id), label: `${g.name} › ${c.name}` })),
    ),
  ];
  return (
    <>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="exStation">
            Trạm xe <span className={ak.req}>*</span>
          </label>
          <SearchSelect
            id="exStation"
            value={form.stationId}
            onChange={(v) => set('stationId', v)}
            invalid={!!errors.stationId}
            options={[{ value: '', label: '— Chọn trạm —' }, ...options.stations.map((s) => ({ value: String(s.id), label: s.name }))]}
          />
          <FieldError id="exStation" error={errors.stationId} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="exVehicle">Biển số xe</label>
          <SearchSelect
            id="exVehicle"
            value={form.vehicleId}
            onChange={(v) => set('vehicleId', v)}
            options={[{ value: '', label: '— Không gắn xe —' }, ...options.vehicles.map((v) => ({ value: String(v.id), label: v.plate }))]}
          />
        </div>
      </div>
      <div className={ak.fld}>
        <label htmlFor="exCategory">
          Hạng mục chi <span className={ak.req}>*</span>
        </label>
        <SearchSelect id="exCategory" value={form.categoryId} onChange={(v) => set('categoryId', v)} invalid={!!errors.categoryId} options={categoryOptions} />
        <FieldError id="exCategory" error={errors.categoryId} />
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="exPayee">
            Người nhận <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y('exPayee', errors.payee)}
            value={form.payee}
            onChange={(e) => set('payee', e.target.value)}
            placeholder="Người / đơn vị nhận tiền"
          />
          <FieldError id="exPayee" error={errors.payee} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="exAmount">
            Số tiền <span className={ak.req}>*</span>
          </label>
          <ThousandField {...fieldA11y('exAmount', errors.amount)} value={form.amount} onChange={(v) => set('amount', v)} placeholder="VD: 2.500" />
          <FieldError id="exAmount" error={errors.amount} />
        </div>
      </div>
    </>
  );
}
