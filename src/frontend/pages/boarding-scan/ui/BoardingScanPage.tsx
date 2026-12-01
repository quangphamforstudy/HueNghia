import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ticketApi } from '@/entities/ticket';
import type { BoardingResult } from '@/entities/ticket';
import { usePermission } from '@/entities/session';
import { describeError, isApiError } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate, formatDateTime } from '@/shared/lib';
import { ak, cx } from '@/shared/ui';
import { CameraScanner, cameraScanSupported } from './CameraScanner';
import styles from './BoardingScanPage.module.css';

type EntryState = 'boarded' | 'undone' | 'warning' | 'error';
interface Entry {
  id: number;
  qr: string;
  state: EntryState;
  /** Kết quả backend trả (khi quét / hoàn tác thành công). */
  result?: BoardingResult;
  /** Câu báo lỗi (khi thất bại). */
  message?: string;
  at: number;
}

const TITLE: Record<EntryState, string> = {
  boarded: 'Đã xác nhận lên xe',
  undone: 'Đã hoàn tác — vé chưa lên xe',
  warning: 'Vé này đã lên xe',
  error: 'Không xác nhận được',
};
const MAX_HISTORY = 12;

/** Dòng mô tả vé: ghế, số vé, khách, chuyến — trường nào chưa có thì bỏ. */
function Detail({ r }: { r: BoardingResult }) {
  const trip = [r.tripName, [r.departDate && formatDate(r.departDate), r.departTime].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  return (
    <>
      <div className={styles.seat}>{r.seatCode ? `Ghế ${r.seatCode}` : '—'}</div>
      <div className={styles.line}>{[r.ticketNo, r.customerName].filter(Boolean).join(' · ') || '—'}</div>
      {trip && <div className={styles.sub}>{trip}</div>}
    </>
  );
}

/**
 * Quét vé lên xe (C18): lơ xe / tài xế quét QR in trên vé (camera hoặc máy quét cầm tay gõ vào ô nhập) → POST /booking/boarding/scan.
 * Ghế đổi sang xanh "Đã lên xe" ở sơ đồ ghế. Bấm nhầm thì "Hoàn tác" (khóa undo_boarding). Chỉ tài xế / phụ xe của phơi quét được — backend kiểm
 * từng lần quét; vé đã lên xe quét lại báo ALREADY_BOARDED.
 */
export function BoardingScanPage() {
  const canUndo = usePermission('undo_boarding');
  const [manual, setManual] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [pending, setPending] = useState(false);
  const busy = useRef(false); // chặn quét chồng: mỗi lần chỉ một request, kể cả khi camera thấy mã liên tục
  const seq = useRef(0);

  const push = (e: Omit<Entry, 'id' | 'at'>) => setEntries((list) => [{ ...e, id: ++seq.current, at: Date.now() }, ...list].slice(0, MAX_HISTORY));

  const scan = async (qr: string) => {
    const text = qr.trim();
    if (!text || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      push({ qr: text, state: 'boarded', result: await ticketApi.scanBoarding(text) });
    } catch (e) {
      push({ qr: text, state: isApiError(e) && e.code === 'ALREADY_BOARDED' ? 'warning' : 'error', message: describeError(e) });
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const undo = async (entry: Entry) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const result = await ticketApi.undoBoarding(entry.qr);
      setEntries((list) => list.map((x) => (x.id === entry.id ? { ...x, state: 'undone', result } : x)));
    } catch (e) {
      push({ qr: entry.qr, state: 'error', message: describeError(e) });
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const submitManual = (event: FormEvent) => {
    event.preventDefault();
    void scan(manual).then(() => setManual(''));
  };

  const [latest, ...older] = entries;
  const canCamera = cameraScanSupported();

  return (
    <div className={cx(ak.theme, styles.page)}>
      <header className={styles.header}>
        <h1>Quét vé lên xe</h1>
        <Link to={ROUTES.home} className={ak.btn}>
          Về trang chủ
        </Link>
      </header>

      {canCamera && <CameraScanner onDetect={(text) => void scan(text)} paused={pending} />}

      <form className={styles.manual} onSubmit={submitManual}>
        <div className={ak.field}>
          <label htmlFor="bdQr">{canCamera ? 'Hoặc nhập / dán mã QR của vé' : 'Mã QR của vé (máy quét cầm tay sẽ tự điền)'}</label>
          <input
            id="bdQr"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="HN1|…"
          />
        </div>
        <button type="submit" className={cx(ak.btn, ak.btnPrimary)} disabled={pending || !manual.trim()}>
          Xác nhận lên xe
        </button>
      </form>

      {latest ? (
        <section className={cx(styles.result, styles[latest.state])} aria-live="polite" role={latest.state === 'error' ? 'alert' : 'status'}>
          <div className={styles.resultTitle}>{TITLE[latest.state]}</div>
          {latest.result ? <Detail r={latest.result} /> : <div className={styles.line}>{latest.message}</div>}
          {latest.state === 'boarded' && canUndo && (
            <button type="button" className={cx(ak.btn, styles.undo)} disabled={pending} onClick={() => void undo(latest)}>
              Hoàn tác (quét nhầm)
            </button>
          )}
        </section>
      ) : (
        <p className={styles.empty}>Đưa mã QR trên vé vào khung camera để xác nhận khách đã lên xe.</p>
      )}

      {older.length > 0 && (
        <section aria-labelledby="bdHistory">
          <h2 id="bdHistory" className={styles.historyTitle}>
            Vừa quét
          </h2>
          <ul className={styles.history}>
            {older.map((x) => (
              <li key={x.id} className={cx(styles.historyRow, styles[x.state])}>
                <span className={styles.historyMain}>
                  {x.result
                    ? [x.result.seatCode && `Ghế ${x.result.seatCode}`, x.result.ticketNo, x.result.customerName].filter(Boolean).join(' · ')
                    : x.message}
                </span>
                <span className={styles.historyMeta}>
                  {TITLE[x.state]} · {formatDateTime(x.at).split(' ')[1]}
                </span>
                {x.state === 'boarded' && canUndo && (
                  <button type="button" className={cx(ak.btn, ak.btnSm)} disabled={pending} onClick={() => void undo(x)}>
                    Hoàn tác
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
