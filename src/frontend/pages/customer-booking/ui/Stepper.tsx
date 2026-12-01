import { cx } from '@/shared/ui';
import { CHECK } from '@/shared/ui/icons';
import { STEPS } from './flow';
import type { Step } from './flow';
import s from './BookingPage.module.css';

/** Thanh tiến trình: bước đã qua bấm được để quay lại; bước chưa tới không bấm được. */
export function Stepper({ step, onGo }: { step: Step; onGo: (to: Step) => void }) {
  const current = step === 'done' ? STEPS.length : STEPS.findIndex((x) => x.key === step);
  return (
    <ol className={s.stepper} aria-label="Các bước đặt vé">
      {STEPS.map((x, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={x.key} className={cx(s.step, done && s.stepDone, active && s.stepActive)} aria-current={active ? 'step' : undefined}>
            <button type="button" className={s.stepBtn} disabled={!done || step === 'done'} onClick={() => onGo(x.key)}>
              <span className={s.stepDot}>{done ? CHECK : i + 1}</span>
              <span className={s.stepLabel}>{x.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
