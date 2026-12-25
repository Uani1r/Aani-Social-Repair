import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import PopularityGiftsSheet from '@/components/PopularityGiftsSheet';
import '@/index.css';

const CURRENT_USER_ID = 'a0000000-0000-4000-8000-00000000000a';

function GoldenLionOwnerHarness() {
  const [open, setOpen] = useState(true);

  return (
    <div
      dir="rtl"
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(160deg, #1b1b20 0%, #0b0b0e 100%)',
        color: '#f4f4f5',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div
        id="harness-controls"
        style={{ position: 'fixed', bottom: 8, left: 8, zIndex: 1900, display: 'flex', gap: 8 }}
      >
        <button
          id="harness-reopen"
          type="button"
          onClick={() => setOpen(true)}
        >
          إعادة فتح النافذة
        </button>
        <output id="harness-open" data-open={open ? 'true' : 'false'}>
          {open ? 'open' : 'closed'}
        </output>
      </div>
      <output id="harness-status" data-ready="true" hidden>
        PopularityGiftsSheet owner harness ready
      </output>
      <PopularityGiftsSheet
        open={open}
        userId={CURRENT_USER_ID}
        recipientName="مالك تجريبي"
        currentUserId={CURRENT_USER_ID}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<GoldenLionOwnerHarness />);
