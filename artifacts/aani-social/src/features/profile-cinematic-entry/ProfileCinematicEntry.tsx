/**
 * Profile Cinematic Entry — وحدة الحركة المستقلة لصفحة الملف الشخصي.
 *
 * تصدّر شيئين فقط للصفحة:
 *   1) `useProfileCinematicEntry` — هل هذا الحساب مستحق للحركة؟ (Boolean من الخادم،
 *      مرة واحدة عند Mount، وأي فشل = false فلا حركة).
 *   2) `ProfileCinematicEntry` — طبقة رسم الحدود (الغلاف، الصورة، دوائر أبرز
 *      القصص) بـstroke-dashoffset، مثبَّتة فوق الصفحة بـposition: fixed فلا
 *      تدفع أي عنصر ولا تغيّر أي قياس، وتُزال بعد انتهاء الحركة.
 *
 * مراحل الحركة كلها في profileCinematicEntry.css وحدها: الصفحة لا تعرف من
 * التوقيت ولا المراحل شيئاً، فتعديل الحركة أو تعطيلها لا يمسّ واجهة الملف.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  CINEMATIC_ENTRY_TIMELINE,
  fetchCinematicEntryEligibility,
  latchEligibility,
  prefersReducedMotion,
  toEligibilityState,
} from './service';
import type {
  CinematicEntryClient,
  CinematicEntryEligibility,
  CinematicEntryGeometry,
  CinematicEntryRect,
} from './types';
import './profileCinematicEntry.css';

/** هل يُشغَّل الأنيميشن لهذا الحساب؟ يُثبَّت أول جواب مؤكَّد فلا يتكرر على تحديث البيانات. */
export function useProfileCinematicEntry(
  profileUserId: string,
  options?: { client?: CinematicEntryClient; reducedMotion?: boolean },
): { active: boolean; eligibility: CinematicEntryEligibility } {
  const [resolved, setResolved] = useState<{
    userId: string;
    eligibility: CinematicEntryEligibility;
  }>({ userId: '', eligibility: 'unknown' });
  const eligibility: CinematicEntryEligibility = resolved.userId === profileUserId
    ? resolved.eligibility
    : 'unknown';
  const client = options?.client;
  const reducedMotionOption = options?.reducedMotion;

  useEffect(() => {
    if (!profileUserId || eligibility !== 'unknown') return;
    // احترام تقليل الحركة: لا استحقاق ولا رسم حدود ولا إخفاء لأي عنصر.
    if (reducedMotionOption ?? prefersReducedMotion()) {
      setResolved({ userId: profileUserId, eligibility: 'denied' });
      return;
    }
    let active = true;
    void fetchCinematicEntryEligibility(profileUserId, client).then(granted => {
      if (!active) return;
      setResolved(current => {
        const currentEligibility: CinematicEntryEligibility = current.userId === profileUserId
          ? current.eligibility
          : 'unknown';
        return {
          userId: profileUserId,
          eligibility: latchEligibility(currentEligibility, toEligibilityState(granted, false)),
        };
      });
    });
    return () => {
      active = false;
    };
  }, [profileUserId, eligibility, client, reducedMotionOption]);

  return { active: eligibility === 'granted', eligibility };
}

/**
 * شريط التنقل السفلي (ShellBottomNav) يعيش في Shell خارج صفحة الملف، فلا يصل
 * إليه جذر الصفحة. يُوسم هنا بسمة واحدة تُدخله في المرحلة الخامسة (fade-in
 * بسيط وسريع) ثم تُرفع بعد انتهاء الحركة، فلا يبقى للشريط أي أثر من الحركة
 * ولا تتأثر به بقية الصفحات.
 */
const BOTTOM_NAV_SELECTOR = 'nav.mobile-nav';
const BOTTOM_NAV_ATTR = 'data-profile-cinematic-nav';
/** هامش بعد نهاية المرحلة الخامسة قبل رفع وسم الشريط (إطار عرض واحد). */
const BOTTOM_NAV_SETTLE_MS = 120;

export function markProfileBottomNav(active: boolean): void {
  if (typeof document === 'undefined') return;
  const nav = document.querySelector<HTMLElement>(BOTTOM_NAV_SELECTOR);
  if (!nav) return;
  if (active) nav.setAttribute(BOTTOM_NAV_ATTR, 'active');
  else nav.removeAttribute(BOTTOM_NAV_ATTR);
}

/** مستطيل نسبةً إلى أصل الطبقة (لا إلى النافذة) حتى لا يُخلط نظاما إحداثيات. */
function toRelativeRect(rect: DOMRect, origin: CinematicEntryRect): CinematicEntryRect | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    top: rect.top - origin.top,
    left: rect.left - origin.left,
    width: rect.width,
    height: rect.height,
  };
}

const ZERO_ORIGIN: CinematicEntryRect = { top: 0, left: 0, width: 0, height: 0 };

/**
 * هندسة العناصر المرسومة نسبةً إلى أصل طبقة الرسم (origin = مستطيل الطبقة).
 *
 * القياس كله بـgetBoundingClientRect (نظام النافذة)، ثم تُطرح إحداثيات الطبقة
 * نفسها، فتصبح النتيجة في نظام SVG الداخلي للطبقة مهما كان الـcontaining block
 * الذي وجدته الطبقة (transform على سلف، visual viewport على iOS، تمرير...).
 */
export function measureCinematicGeometry(
  origin: CinematicEntryRect = ZERO_ORIGIN,
): CinematicEntryGeometry {
  if (typeof document === 'undefined') {
    return { cover: null, avatar: null, highlights: [] };
  }
  // الغلاف: عنصر صورة الغلاف الفعلي (135px) هو المرجع، والحاوية بديل فقط إن
  // لم توجد صورة غلاف.
  const coverContainer = document.querySelector<HTMLElement>('[data-rose-stage] > div:first-of-type');
  const coverElement = coverContainer?.querySelector<HTMLElement>('img') ?? coverContainer;
  // الصورة الشخصية: الإطار الدائري الخارجي الفعلي (92×92) لا الصورة الداخلية.
  const avatarElement = document.querySelector<HTMLElement>('.profile-story-ring');
  const highlights: CinematicEntryRect[] = [];
  const addButton = document.getElementById('openModalBtn');
  const row = addButton?.parentElement ?? null;
  if (row) {
    Array.from(row.children).forEach(child => {
      if (!(child instanceof HTMLElement)) return;
      const circle = child.firstElementChild;
      if (!circle) return;
      const rect = toRelativeRect(circle.getBoundingClientRect(), origin);
      if (rect) highlights.push(rect);
    });
  }
  return {
    cover: coverElement ? toRelativeRect(coverElement.getBoundingClientRect(), origin) : null,
    avatar: avatarElement ? toRelativeRect(avatarElement.getBoundingClientRect(), origin) : null,
    highlights,
  };
}

function rectsEqual(a: CinematicEntryRect | null, b: CinematicEntryRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return Math.abs(a.top - b.top) < 0.01
    && Math.abs(a.left - b.left) < 0.01
    && Math.abs(a.width - b.width) < 0.01
    && Math.abs(a.height - b.height) < 0.01;
}

function geometryEqual(a: CinematicEntryGeometry, b: CinematicEntryGeometry): boolean {
  if (!rectsEqual(a.cover, b.cover) || !rectsEqual(a.avatar, b.avatar)) return false;
  if (a.highlights.length !== b.highlights.length) return false;
  return a.highlights.every((rect, index) => rectsEqual(rect, b.highlights[index]));
}

/**
 * طبقة رسم الحدود. لا عنصر مرئي دائم: تعيش حتى نهاية الحركة ثم تُزال بالكامل،
 * و`pointer-events: none` فلا تحجب نقرة ولا تمريراً، و`position: fixed` فلا
 * تدخل في تدفق الصفحة ولا تغيّر أي قياس.
 *
 * الإحداثيات تُقاس نسبةً إلى مستطيل الطبقة نفسه (لا إلى النافذة) وتُعاد مزامنتها
 * عند التمرير وتغيّر الحجم، بلا أي transform تعويضي على الطبقة: المسار المرسوم
 * يبقى فوق حدود الغلاف والصورة بالبكسل.
 */
export default function ProfileCinematicEntry({ active }: { active: boolean }) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [geometry, setGeometry] = useState<CinematicEntryGeometry | null>(null);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      setGeometry(null);
      markProfileBottomNav(false);
      return;
    }
    setGeometry(null);
    setVisible(true);
    markProfileBottomNav(true);

    const timer = window.setTimeout(() => {
      setVisible(false);
      setGeometry(null);
      // بعد اكتمال المرحلة الخامسة: يُرفع وسم الشريط فيعود الشريط لعنصره
      // الطبيعي بلا أي أثر من الحركة.
      markProfileBottomNav(false);
    }, CINEMATIC_ENTRY_TIMELINE.total + BOTTOM_NAV_SETTLE_MS);
    return () => {
      window.clearTimeout(timer);
      markProfileBottomNav(false);
    };
  }, [active]);

  useLayoutEffect(() => {
    if (!visible) return;
    let frame = 0;
    const sync = () => {
      const layer = layerRef.current;
      if (!layer) return;
      const layerRect = layer.getBoundingClientRect();
      const next = measureCinematicGeometry({
        top: layerRect.top,
        left: layerRect.left,
        width: layerRect.width,
        height: layerRect.height,
      });
      setGeometry(current => (current && geometryEqual(current, next) ? current : next));
    };
    sync();
    // أثناء التمرير: تُقاس الحدود الحية من جديد فتبقى مطابقة دون أي تعويض
    // بـwindow.scrollY (لا إزاحة مزدوجة ولا انزياح مع التمرير).
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        sync();
      });
    };
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [visible]);

  if (!visible || typeof window === 'undefined') return null;
  const cover = geometry?.cover ?? null;
  const avatar = geometry?.avatar ?? null;
  const highlights = geometry?.highlights ?? [];

  return (
    <div ref={layerRef} className="pce-layer" data-pce-overlay="true" aria-hidden="true">
      {geometry ? (
        <svg className="pce-layer__svg" fill="none">
          {cover ? (
            <rect
              className="pce-draw pce-draw--cover"
              x={cover.left}
              y={cover.top}
              width={cover.width}
              height={cover.height}
              pathLength={1}
            />
          ) : null}
          {avatar ? (
            <circle
              className="pce-draw pce-draw--avatar"
              cx={avatar.left + avatar.width / 2}
              cy={avatar.top + avatar.height / 2}
              r={Math.min(avatar.width, avatar.height) / 2}
              pathLength={1}
            />
          ) : null}
          {highlights.map((highlight, index) => (
            <circle
              key={`highlight:${index}`}
              className="pce-draw pce-draw--highlight"
              cx={highlight.left + highlight.width / 2}
              cy={highlight.top + highlight.height / 2}
              r={Math.min(highlight.width, highlight.height) / 2}
              pathLength={1}
            />
          ))}
        </svg>
      ) : null}
    </div>
  );
}
