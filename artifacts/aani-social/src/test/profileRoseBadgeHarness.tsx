/**
 * صفحة تشغيل وسام الوردة: تُركّب المكوّن الحقيقي (سطر الاسم + طبقة الرأس)
 * بحالة تعديل محلية، بلا Supabase ولا شبكة ولا صورة بعيدة.
 *
 * الغرض: قياس إيماءات المؤشر على المكوّن نفسه كما هي في صفحة الملف، فتُرسل
 * الأحداث (pointerdown/move/up/cancel) إليه ويُقرأ ما يعرضه من موضع وحجم.
 *
 * `?placement=center` يبدأ بموضع محفوظ في وسط مساحة الرأس (فلا يعتمد القياس
 * على تدفّق سطر الاسم)، وبلا الوسم تبدأ الوردة افتراضية بجانب الاسم.
 */
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ProfileRoseBadgeInline,
  ProfileRoseBadgeLayer,
  useRoseBadgeEditor,
} from '@/components/ProfileRoseBadge';
import type { RoseBadgePlacement } from '@/lib/roseBadge';
import '@/pages/ProfilePage.css';

/** مساحة رأس ثابتة: الإحداثيات النسبية تُقاس عليها بلا تدفّق. */
const STAGE_WIDTH = 360;
const STAGE_HEIGHT = 200;

const centered =
  new URLSearchParams(window.location.search).get('placement') === 'center';

function showHarnessError(message: string): void {
  const root = document.getElementById('root');
  if (!root) return;
  root.innerHTML = '';
  const panel = document.createElement('pre');
  panel.dataset.testid = 'harness-error';
  panel.style.color = '#f87171';
  panel.textContent = message;
  root.appendChild(panel);
}

function Harness() {
  const [placement, setPlacement] = useState<RoseBadgePlacement | null>(
    centered ? { x: 50, y: 50, scale: 1 } : null,
  );
  const [saves, setSaves] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const editor = useRoseBadgeEditor({
    canEdit: true,
    placement,
    onSave: async next => {
      setPlacement(next);
      setSaves(count => count + 1);
      return true;
    },
  });

  const showInline = placement === null && !editor.editing;
  const showLayer = placement !== null || editor.editing;

  return (
    <div dir="rtl" style={{ padding: 16, width: STAGE_WIDTH + 32 }}>
      <div data-testid="harness-ready" style={{ fontSize: 12 }}>
        rose badge harness
      </div>
      <div
        ref={stageRef}
        className="aani-profile-hero relative"
        data-testid="rose-stage"
        style={{ width: STAGE_WIDTH, height: STAGE_HEIGHT, background: '#18181b' }}
      >
        <div style={{ position: 'absolute', inset: '0 0 auto 0', height: 120, background: '#27272a' }} />
        <div
          style={{
            position: 'absolute',
            top: 130,
            right: 16,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <h1
            style={{ fontSize: 20, fontWeight: 900, color: '#fff', margin: 0 }}
            data-testid="rose-name"
            data-rose-anchor="name"
          >
            Aani
          </h1>
          {showInline ? <ProfileRoseBadgeInline editor={editor} stageRef={stageRef} /> : null}
        </div>
        {showLayer ? <ProfileRoseBadgeLayer editor={editor} stageRef={stageRef} /> : null}
      </div>
      <p data-testid="rose-editing" style={{ fontSize: 12 }}>
        {editor.editing ? 'yes' : 'no'}
      </p>
      <p data-testid="rose-draft" style={{ fontSize: 12 }}>
        {editor.draft ? `${editor.draft.x.toFixed(2)}:${editor.draft.y.toFixed(2)}:${editor.draft.scale.toFixed(3)}` : 'none'}
      </p>
      <p data-testid="rose-placement" style={{ fontSize: 12 }}>
        {placement ? `${placement.x.toFixed(2)}:${placement.y.toFixed(2)}:${placement.scale.toFixed(3)}` : 'none'}
      </p>
      <p data-testid="rose-saved-rotation" style={{ fontSize: 12 }}>
        {String(placement?.rotation ?? 0)}
      </p>
      <p data-testid="rose-saves" style={{ fontSize: 12 }}>
        {String(saves)}
      </p>
    </div>
  );
}

window.addEventListener('error', event => {
  showHarnessError(`${event.message} (${event.filename}:${event.lineno})`);
});
window.addEventListener('unhandledrejection', event => {
  const reason = event.reason instanceof Error
    ? `${event.reason.stack ?? event.reason.message}`
    : String(event.reason);
  showHarnessError(`unhandled rejection: ${reason}`);
});

const container = document.getElementById('root');
if (!container) showHarnessError('missing #root');
else {
  try {
    createRoot(container).render(<Harness />);
  } catch (error) {
    showHarnessError(error instanceof Error ? `${error.stack ?? error.message}` : String(error));
  }
}
