import { useEffect, useMemo, useRef, useState } from 'react';
import {
  bookableSeatCount,
  buildLayoutSeats,
  cleanSeatPrefix,
  colsFor,
  DEFAULT_DRIVER_SEAT_LABEL,
  DEFAULT_SEAT_PREFIX,
  displayLabel,
  MAX_SEATS_PER_FLOOR,
  NEW_SEAT_NAMING,
  readSeatNaming,
  transportApi,
  validateSeatLayout,
  validateSeatNaming,
} from '@/entities/transport';
import type { Errors, LayoutSeat, SeatFloor, SeatLayout, SeatLayoutField, SeatLayoutInput, SeatNaming } from '@/entities/transport';
import { useAction } from '@/shared/api';
import { AdminModal, ak, cx, FieldError, fieldA11y, LAYOUT_ICON, showToast } from '@/shared/ui';
import styles from './SeatLayoutsPage.module.css';

const toInput = (l: SeatLayout | null): SeatLayoutInput =>
  l
    ? {
        name: l.name,
        description: l.description,
        isDoubleDeck: l.isDoubleDeck,
        colsPerRow: l.colsPerRow,
        driverSeatLabel: l.driverSeatLabel,
        isActive: l.isActive,
        seats: l.seats,
      }
    : { name: '', description: '', isDoubleDeck: true, colsPerRow: 2, driverSeatLabel: '', isActive: true, seats: [] };

/** Một ô trên lưới: bấm/kéo = ẩn↔hiện, bấm đúp = đổi tên (như _slEditorAttachEvents() cũ). */
function Cell({
  label,
  isHidden,
  isCustom,
  driver,
  defaultLabel,
  title,
  onDown,
  onEnter,
  onRename,
}: {
  label: string;
  isHidden: boolean;
  isCustom: boolean;
  driver?: boolean;
  defaultLabel: string;
  title: string;
  onDown: () => void;
  onEnter: () => void;
  onRename: (name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    const v = text.trim();
    onRename(v && v !== defaultLabel ? v : ''); // trùng tên mặc định = bỏ tên tuỳ chỉnh
    setEditing(false);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      title={title}
      aria-pressed={!isHidden}
      className={cx(styles.cell, driver && styles.driver, isHidden && styles.cellHidden)}
      onMouseDown={(e) => {
        if (editing) return;
        e.preventDefault();
        onDown();
      }}
      onMouseEnter={onEnter}
      onDoubleClick={(e) => {
        e.preventDefault();
        setText(label);
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (editing) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onDown();
        } else if (e.key === 'F2') {
          setText(label);
          setEditing(true);
        }
      }}
    >
      {editing ? (
        <input
          ref={inputRef}
          className={styles.renameInput}
          value={text}
          maxLength={10}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <span className={cx(styles.code, isCustom && styles.custom)}>{label}</span>
      )}
    </div>
  );
}

/** Nhóm lựa chọn dạng nút liền nhau (radio ẩn bên trong — vẫn dùng phím mũi tên được). */
function Segment({
  label,
  name,
  value,
  options,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  options: Array<[string, string]>;
  onChange: (v: string) => void;
}) {
  return (
    <div className={cx(ak.fld, ak.fldFlush)} role="radiogroup" aria-label={label}>
      <span className={styles.segLabel}>{label}</span>
      <div className={styles.segment}>
        {options.map(([v, text]) => (
          <label key={v} className={cx(styles.segItem, value === v && styles.segOn)}>
            <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
            {text}
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * Modal "Tạo sơ đồ ghế mới / Chỉnh sửa — <tên>": như adminOpenSeatLayoutModal() của source cũ. Nhập số ghế + chữ cái của từng tầng
 * (để trống: tầng dưới A, tầng trên B) là sơ đồ hiện ngay với mã A1, A2… / B1, B2…; bấm/kéo để ẩn ô (lối đi — ô ẩn vẫn giữ mã của nó),
 * bấm đúp để đổi tên hiển thị, ô đầu là ghế tài xế. Không còn danh mục "Ghế xe": mã ghế do form này sinh.
 */
export function SeatLayoutEditor({ layout, onClose, onSaved }: { layout: SeatLayout | null; onClose: () => void; onSaved: () => void }) {
  const action = useAction();
  const [form, setForm] = useState<SeatLayoutInput>(() => toInput(layout));
  // Số ghế mỗi hàng (cols_per_row: 2 hoặc 3): sơ đồ mới tự gợi ý theo số ghế cho tới khi người dùng chọn; sơ đồ đã lưu giữ đúng giá trị đã lưu.
  const [colsTouched, setColsTouched] = useState(!!layout);
  // Số ghế + chữ cái từng tầng. Sơ đồ cũ có mã tự đặt (custom): giữ nguyên mã cho tới khi người dùng đổi một ô ở đây.
  const initial = useMemo(() => (layout ? readSeatNaming(layout) : { naming: NEW_SEAT_NAMING, custom: false }), [layout]);
  const [naming, setNaming] = useState<SeatNaming>(initial.naming);
  const [namingTouched, setNamingTouched] = useState(false);
  const [errors, setErrors] = useState<Errors<SeatLayoutField>>({});
  const drag = useRef<'hide' | 'show' | null>(null);

  useEffect(() => {
    const up = () => {
      drag.current = null;
    };
    document.addEventListener('mouseup', up);
    return () => document.removeEventListener('mouseup', up);
  }, []);

  const total = form.seats.length;
  const hidden = form.seats.filter((s) => s.isHidden).length;
  const visible = bookableSeatCount(form);
  const patch = (p: Partial<SeatLayoutInput>) => {
    setForm((f) => ({ ...f, ...p }));
    setErrors((e) => ({ ...e, name: p.name !== undefined ? undefined : e.name }));
  };
  // Đổi số ghế / chữ cái / số tầng → sinh lại ghế. Ô cùng mã giữ tên tuỳ chỉnh và trạng thái ẩn (thêm bớt ghế không mất lối đi).
  const regenerate = (next: SeatNaming, isDoubleDeck: boolean) => {
    setErrors((e) => ({ ...e, seats: undefined }));
    setNaming(next);
    setNamingTouched(true);
    setForm((f) => ({
      ...f,
      isDoubleDeck,
      colsPerRow: colsTouched ? f.colsPerRow : colsFor(next.down + (isDoubleDeck ? next.up : 0)),
      seats: buildLayoutSeats(next, isDoubleDeck, f.seats),
    }));
  };
  const setCount = (k: 'down' | 'up', v: string) =>
    regenerate({ ...naming, [k]: Math.min(MAX_SEATS_PER_FLOOR, Math.max(0, parseInt(v, 10) || 0)) }, form.isDoubleDeck);
  const setPrefix = (k: 'prefixDown' | 'prefixUp', v: string) => regenerate({ ...naming, [k]: cleanSeatPrefix(v).slice(0, 3) }, form.isDoubleDeck);
  // Sửa sơ đồ đã lưu mà mã ghế đổi → phơi đã tạo giữ mã cũ (đã chép sang ghế của phơi), phơi tạo sau dùng mã mới.
  const codesChanged =
    !!layout &&
    layout.seats
      .map((x) => `${x.floor}:${x.seatCode}`)
      .sort()
      .join() !==
      form.seats
        .map((x) => `${x.floor}:${x.seatCode}`)
        .sort()
        .join();

  // Ẩn/hiện ghế bằng chuột không qua ô nhập → báo modal có thay đổi chưa lưu (hỏi lại khi đóng).
  const [seatsEdited, setSeatsEdited] = useState(false);
  const setHidden = (code: string, isHidden: boolean) => {
    setSeatsEdited(true);
    setForm((f) => ({ ...f, seats: f.seats.map((s) => (s.seatCode === code ? { ...s, isHidden } : s)) }));
  };
  const rename = (code: string, label: string) => setForm((f) => ({ ...f, seats: f.seats.map((s) => (s.seatCode === code ? { ...s, label } : s)) }));

  const down_ = (code: string, isHidden: boolean) => {
    drag.current = isHidden ? 'show' : 'hide'; // theo trạng thái của ô đầu tiên bấm
    setHidden(code, !isHidden);
  };
  const enter = (code: string) => {
    if (drag.current) setHidden(code, drag.current === 'hide');
  };
  const reset = () => {
    setSeatsEdited(true);
    setForm((f) => ({ ...f, driverSeatLabel: '', seats: f.seats.map((s) => ({ ...s, isHidden: false, label: '' })) }));
  };

  const submit = async () => {
    const found = validateSeatLayout(form);
    // Sơ đồ cũ có mã tự đặt mà chưa đụng tới số ghế / chữ cái thì giữ nguyên, không bắt theo quy tắc chữ + số.
    const namingErr = layout && !namingTouched ? null : validateSeatNaming(naming, form.isDoubleDeck);
    if (namingErr) found.seats = namingErr;
    setErrors(found);
    if (found.name) return document.getElementById('slName')?.focus();
    if (found.seats) return document.getElementById('slDown')?.focus();
    const ok = await action.run(() => (layout ? transportApi.updateSeatLayout(layout.id, form) : transportApi.createSeatLayout(form)));
    if (ok) {
      showToast('Đã lưu sơ đồ ghế.');
      onSaved();
    }
  };

  const floors: SeatFloor[] = form.isDoubleDeck ? [1, 2] : [1];
  const cols = cx(styles.grid, form.colsPerRow === 3 && styles.cols3);
  const counter =
    total > 0 ? (
      <>
        {visible} ghế · {form.isDoubleDeck ? '2 tầng' : '1 tầng'}
        {hidden > 0 && <span className={styles.counterHidden}> · {hidden} ẩn</span>}
      </>
    ) : (
      'Nhập số ghế để xem sơ đồ'
    );

  return (
    <AdminModal
      title={layout ? `Chỉnh sửa — ${layout.name}` : 'Tạo sơ đồ ghế mới'}
      icon={LAYOUT_ICON}
      titleExtra={counter}
      fill
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu sơ đồ"
      pending={action.pending}
      error={action.error}
      dirty={seatsEdited}
    >
      <div className={styles.formBody}>
        {/* Một hàng gọn: tên, mô tả, rồi 3 nhóm nút chỉ rộng vừa chữ */}
        <div className={styles.topRow}>
          <div className={cx(ak.fld, ak.fldFlush)}>
            <label htmlFor="slName">
              Tên sơ đồ <span className={ak.req}>*</span>
            </label>
            <input
              {...fieldA11y('slName', errors.name)}
              value={form.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="VD: Sơ đồ xe 34 giường"
              autoFocus
            />
            <FieldError id="slName" error={errors.name} />
          </div>
          <div className={cx(ak.fld, ak.fldFlush)}>
            <label htmlFor="slContent">Mô tả</label>
            <input id="slContent" value={form.description} onChange={(e) => patch({ description: e.target.value })} placeholder="Mô tả ngắn bố trí ghế..." />
          </div>
          <Segment
            label="Số tầng"
            name="slDeck"
            value={form.isDoubleDeck ? '2' : '1'}
            options={[
              ['2', '2 tầng'],
              ['1', '1 tầng'],
            ]}
            onChange={(v) => regenerate(naming, v === '2')}
          />
          <Segment
            label="Ghế mỗi hàng"
            name="slCols"
            value={String(form.colsPerRow)}
            options={[
              ['2', '2 ghế'],
              ['3', '3 ghế'],
            ]}
            onChange={(v) => {
              setColsTouched(true);
              patch({ colsPerRow: v === '3' ? 3 : 2 });
            }}
          />
          <Segment
            label="Kích hoạt"
            name="slActive"
            value={form.isActive ? 'on' : 'off'}
            options={[
              ['on', 'Bật'],
              ['off', 'Tắt'],
            ]}
            onChange={(v) => patch({ isActive: v === 'on' })}
          />
        </div>

        {/* Hàng cài đặt tầng: mỗi tầng một khung (tên tầng + ô Số ghế / Chữ cái), thẳng cột với tầng tương ứng của lưới bên dưới */}
        <div className={styles.floorCards}>
          {floors.map((floor) => {
            const down = floor === 1;
            return (
              <div key={floor} className={styles.floorHead}>
                <span className={styles.floorTitle}>{form.isDoubleDeck ? (down ? 'Tầng dưới' : 'Tầng trên') : 'Mã ghế'}</span>
                <div className={styles.floorCfg}>
                  <label className={styles.cfgField}>
                    <span>
                      Số ghế<span className={ak.req}>*</span>
                    </span>
                    <input
                      {...(down ? fieldA11y('slDown', errors.seats) : { id: 'slUp' })}
                      type="number"
                      min={1}
                      max={MAX_SEATS_PER_FLOOR}
                      placeholder="—"
                      value={(down ? naming.down : naming.up) || ''}
                      onChange={(e) => setCount(down ? 'down' : 'up', e.target.value)}
                    />
                  </label>
                  <label className={styles.cfgField}>
                    <span>Chữ cái</span>
                    <input
                      id={down ? 'slPrefixDown' : 'slPrefixUp'}
                      maxLength={3}
                      placeholder={DEFAULT_SEAT_PREFIX[floor]}
                      className={styles.upper}
                      value={down ? naming.prefixDown : naming.prefixUp}
                      onChange={(e) => setPrefix(down ? 'prefixDown' : 'prefixUp', e.target.value)}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
        <FieldError id="slDown" error={errors.seats} />
        {layout && initial.custom && !namingTouched && (
          <p className={ak.fieldHint}>Sơ đồ này đang dùng mã ghế tự đặt. Đổi số ghế, chữ cái hoặc số tầng sẽ đặt lại mã theo dạng chữ + số (A1, A2…).</p>
        )}
        {codesChanged && (
          <p className={ak.fieldHint} role="status">
            Mã ghế đã đổi so với lúc mở. Phơi đã tạo vẫn giữ mã ghế cũ; phơi tạo sau khi lưu sẽ dùng mã mới.
          </p>
        )}

        {total > 0 && (
          <div className={styles.legend}>
            <div className={styles.legendItem}>
              <span className={cx(styles.legendDot, styles.dotNormal)} />
              Ghế bình thường
            </div>
            <div className={styles.legendItem}>
              <span className={cx(styles.legendDot, styles.dotHidden)} />Ô ẩn
            </div>
            <div className={styles.legendItem}>
              <span className={cx(styles.legendDot, styles.dotCustom)} />
              Tên tuỳ chỉnh
            </div>
            <div className={styles.legendItem}>
              <span className={cx(styles.legendDot, styles.dotDriver)} />
              Ghế tài xế
            </div>
            <span className={styles.legendHint}>Click để ẩn · Double-click để đổi tên</span>
            <button type="button" className={cx(ak.btn, ak.btnSm, styles.legendReset)} onClick={reset}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                <polyline points="1 4 1 10 7 10" />
                <path d="M3.51 15a9 9 0 1 0 .49-4.65" />
              </svg>
              Đặt lại
            </button>
          </div>
        )}

        <div className={styles.body}>
          {total === 0 ? (
            <div className={styles.bodyEmpty}>Nhập số ghế ở trên để hiện sơ đồ</div>
          ) : (
            <div className={styles.floors}>
              {floors.map((floor) => (
                <div key={floor} className={styles.floor}>
                  {form.isDoubleDeck && <div className={styles.floorLabel}>{floor === 1 ? 'TẦNG DƯỚI' : 'TẦNG TRÊN'}</div>}
                  <div className={cx(cols, styles.driverRow)}>
                    {floor === 1 ? (
                      <Cell
                        driver
                        label={form.driverSeatLabel || DEFAULT_DRIVER_SEAT_LABEL}
                        defaultLabel={DEFAULT_DRIVER_SEAT_LABEL}
                        isCustom={!!form.driverSeatLabel}
                        isHidden={false}
                        title="Ghế tài xế (không ẩn được, bấm đúp để đổi tên)"
                        onDown={() => undefined}
                        onEnter={() => undefined}
                        onRename={(v) => patch({ driverSeatLabel: v })}
                      />
                    ) : (
                      <div className={cx(styles.cell, styles.spacerCell)} aria-hidden="true" />
                    )}
                  </div>
                  <div className={cols}>
                    {form.seats
                      .filter((x: LayoutSeat) => x.floor === floor)
                      .map((x) => (
                        <Cell
                          key={x.seatCode}
                          label={displayLabel(x)}
                          defaultLabel={x.seatCode}
                          isCustom={!!x.label}
                          isHidden={x.isHidden}
                          title={x.seatCode}
                          onDown={() => down_(x.seatCode, x.isHidden)}
                          onEnter={() => enter(x.seatCode)}
                          onRename={(v) => rename(x.seatCode, v)}
                        />
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AdminModal>
  );
}
