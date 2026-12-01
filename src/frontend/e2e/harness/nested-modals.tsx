import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminModal } from '@/shared/ui';
import '@/app/styles/global.css';

// Trang thử cho e2e/modal-safety.e2e.ts: hai modal anh em (như trang mở ConfirmModal khi một modal khác đang mở).
// ?dirty=1 → modal dưới coi như có thay đổi chưa lưu. window.__closed ghi thứ tự modal đã đóng.
const w = window as unknown as { __closed: string[] };
w.__closed = [];
const dirty = new URLSearchParams(location.search).has('dirty');

function App() {
  const [outer, setOuter] = useState(true);
  const [inner, setInner] = useState(true);
  return (
    <>
      {outer && (
        <AdminModal
          title="Modal ngoài"
          onSubmit={() => {}}
          dirty={dirty}
          onClose={() => {
            w.__closed.push('outer');
            setOuter(false);
          }}
        >
          <p>Modal ngoài</p>
        </AdminModal>
      )}
      {inner && (
        <AdminModal
          title="Modal trong"
          onClose={() => {
            w.__closed.push('inner');
            setInner(false);
          }}
        >
          <p>Modal trong</p>
        </AdminModal>
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
