/**
 * صفحة اختبار نافذة الهدايا (اختبار المتصفح فقط، ليست جزءاً من التطبيق).
 *
 * تركّب PopularityGiftsSheet الحقيقية مع كتالوج الهدايا الست (ومنها «باقة ورد»
 * في الخانة السادسة) ومحفظة اختبارية، عبر appRuntimeClient الوهمي في الذاكرة.
 * زر الإغلاق يغيّر open إلى false كما في التطبيق (تختفي النافذة بعد 400ms)
 * وزر إعادة الفتح يعيدها لاختبار إعادة التشغيل والتنظيف.
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import PopularityGiftsSheet from '@/components/PopularityGiftsSheet';
import '@/index.css';

const CURRENT_USER_ID = 'a0000000-0000-4000-8000-00000000000a';
const RECIPIENT_ID = 'b0000000-0000-4000-8000-000000000001';

function FlowerBouquetHarness() {
  const [open, setOpen] = useState(true);
  const [openCount, setOpenCount] = useState(1);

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
          onClick={() => {
            setOpen(true);
            setOpenCount(count => count + 1);
          }}
        >
          إعادة فتح النافذة
        </button>
        <output id="harness-open" data-open={open ? 'true' : 'false'} data-open-count={openCount}>
          {open ? 'open' : 'closed'}
        </output>
      </div>
      <output id="harness-status" data-ready="true" hidden>
        PopularityGiftsSheet harness ready
      </output>
      <PopularityGiftsSheet
        open={open}
        userId={RECIPIENT_ID}
        recipientName="مستلم تجريبي"
        currentUserId={CURRENT_USER_ID}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<FlowerBouquetHarness />);
