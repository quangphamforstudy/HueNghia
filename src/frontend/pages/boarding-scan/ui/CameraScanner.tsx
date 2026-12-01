import { useEffect, useRef, useState } from 'react';
import { ak, cx } from '@/shared/ui';
import styles from './BoardingScanPage.module.css';

/** Phần của Shape Detection API (BarcodeDetector) mà ta dùng — chưa có trong lib.dom của TypeScript. Chrome / Edge / Android Chrome có; Safari / Firefox chưa. */
interface QrDetector {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>;
}
type QrDetectorCtor = new (options: { formats: string[] }) => QrDetector;

const detectorCtor = (): QrDetectorCtor | null => (window as unknown as { BarcodeDetector?: QrDetectorCtor }).BarcodeDetector ?? null;

/** Trình duyệt có tự quét được mã QR bằng camera không (không có thì chỉ còn ô nhập tay / máy quét cầm tay). */
export const cameraScanSupported = (): boolean => detectorCtor() !== null && !!navigator.mediaDevices?.getUserMedia;

const SCAN_INTERVAL_MS = 300;

/**
 * Quét QR bằng camera sau của điện thoại: bấm "Mở camera" → đọc khung hình mỗi 0,3 giây, thấy mã thì gọi `onDetect(chữ trong mã)`.
 * Cùng một mã nhìn thấy liên tục chỉ báo MỘT lần cho tới khi rời khỏi khung (tránh quét lặp một vé). Tắt camera khi rời trang / bấm "Tắt camera".
 */
export function CameraScanner({ onDetect, paused }: { onDetect: (text: string) => void; paused: boolean }) {
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  // Giữ hàm mới nhất mà không khởi động lại camera mỗi lần render.
  const latest = useRef({ onDetect, paused });
  useEffect(() => {
    latest.current = { onDetect, paused };
  });

  useEffect(() => {
    const Ctor = detectorCtor();
    const video = videoRef.current;
    if (!on || !Ctor || !video) return;
    const detector = new Ctor({ formats: ['qr_code'] });
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    let inFrame = '';

    const tick = async () => {
      if (stopped) return;
      try {
        if (!latest.current.paused && video.readyState >= 2) {
          const [hit] = await detector.detect(video);
          const text = hit?.rawValue ?? '';
          if (text && text !== inFrame) latest.current.onDetect(text);
          inFrame = text; // rời khỏi khung thì lần sau quét lại được
        }
      } catch {
        // Khung hình chưa sẵn sàng / lỗi tạm thời của bộ đọc: bỏ qua, lần sau thử lại.
      }
      if (!stopped) timer = window.setTimeout(tick, SCAN_INTERVAL_MS);
    };

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(async (s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        video.srcObject = s;
        await video.play();
        timer = window.setTimeout(tick, SCAN_INTERVAL_MS);
      })
      .catch((e: unknown) => {
        setError(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Chưa được cấp quyền dùng camera. Hãy cho phép camera cho trang này rồi thử lại.'
            : 'Không mở được camera.',
        );
        setOn(false);
      });

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
  }, [on]);

  return (
    <div className={styles.camera}>
      <div className={cx(styles.viewport, !on && styles.viewportOff)}>
        <video ref={videoRef} className={styles.video} muted playsInline aria-label="Camera quét mã QR" />
        {!on && <span className={styles.viewportHint}>Camera đang tắt</span>}
        {on && <span className={styles.frame} aria-hidden="true" />}
      </div>
      {error && (
        <p className={styles.cameraError} role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className={cx(ak.btn, on ? undefined : ak.btnPrimary, styles.cameraBtn)}
        onClick={() => {
          setError('');
          setOn((v) => !v);
        }}
      >
        {on ? 'Tắt camera' : 'Mở camera quét QR'}
      </button>
    </div>
  );
}
