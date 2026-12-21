/**
 * صفحة اختبار شاشة الترحيب (اختبار المتصفح فقط، ليست جزءاً من التطبيق الإنتاجي).
 *
 * تركّب المكوّن الحقيقي AaniWelcomeAnimation مع تحكّم مستقل بقيمة ready:
 *   - `?ready=false` يبدأ بغير جاهز.
 *   - أزرار تحكّم: إعادة التركيب (تركيب جديد بمؤقّتات جديدة)، ready=true،
 *     ready=false، إزالة (unmount).
 *   - عند onFinished يُسجَّل العدد ويُزال المكوّن من الشجرة — كما يفعل App تماماً.
 *
 * الغرض: اختبار سحب الجاهزية أثناء التلاشي وإعادتها وتعدّد المرات وتزامن
 * المؤقّتات مع CSS زمنياً بشكل حتمي (مع Playwright clock).
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import AaniWordmark from '@/components/AaniWordmark';
import AaniWelcomeAnimation from '@/components/branding/AaniWelcomeAnimation';
import '@/index.css';

function WelcomeHarness() {
  const params = new URLSearchParams(window.location.search);
  const [ready, setReady] = useState(params.get('ready') !== 'false');
  const [visible, setVisible] = useState(true);
  const [mountToken, setMountToken] = useState(0);
  const [finishCount, setFinishCount] = useState(0);

  const remount = () => {
    // تركيب جديد = تشغيل بارد جديد: عدّاد onFinished يبدأ من صفر ومؤقّتات جديدة.
    setFinishCount(0);
    setMountToken(token => token + 1);
    setVisible(true);
  };

  return (
    <div id="welcome-harness">
      {/* نسخة شعار الهيدر (الرمز نفسه بمكوّنه الحقيقي) لتُختبر مع شعار شاشة
          الترحيب في الوقت نفسه: معرّفا mask فريدان ولا ربط بالنسخة الخطأ. */}
      <header className="unified-top-header">
        <span className="unified-profile-section">
          <AaniWordmark className="unified-wordmark-logo" />
        </span>
      </header>
      <button id="welcome-remount" type="button" onClick={remount}>إعادة التركيب</button>
      <button id="welcome-ready-true" type="button" onClick={() => setReady(true)}>جاهز</button>
      <button id="welcome-ready-false" type="button" onClick={() => setReady(false)}>غير جاهز</button>
      <button id="welcome-unmount" type="button" onClick={() => setVisible(false)}>إزالة</button>
      <output id="welcome-finish-count" data-count={String(finishCount)}>{finishCount}</output>
      <output id="welcome-mounted" data-mounted={visible ? 'true' : 'false'}>
        {visible ? 'mounted' : 'unmounted'}
      </output>
      <output id="welcome-ready-state" data-ready={ready ? 'true' : 'false'}>
        {ready ? 'ready' : 'not-ready'}
      </output>
      {visible ? (
        <AaniWelcomeAnimation
          key={mountToken}
          ready={ready}
          onFinished={() => {
            setFinishCount(count => count + 1);
            setVisible(false);
          }}
        />
      ) : null}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<WelcomeHarness />);
