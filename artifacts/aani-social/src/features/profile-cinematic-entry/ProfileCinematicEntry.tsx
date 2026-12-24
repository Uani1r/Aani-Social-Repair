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
import { useEffect, useState } from 'react';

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

function toRect(rect: DOMRect): CinematicEntryRect {
  return {
    top: Math.round(rect.top),
    left: Math.round(rect.left),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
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

/** هندسة العناصر المرسومة، بإحداثيات النافذة (الطبقة مثبَّتة بـfixed). */
export function measureCinematicGeometry(): CinematicEntryGeometry {
  if (typeof document === 'undefined') {
    return { cover: null, avatar: null, highlights: [] };
  }
  const coverElement = document.querySelector<HTMLElement>('[data-rose-stage] > div:first-of-type');
  const avatarElement = document.querySelector<HTMLElement>('.profile-story-ring');
  const highlights: CinematicEntryRect[] = [];
  const addButton = document.getElementById('openModalBtn');
  const row = addButton?.parentElement ?? null;
  if (row) {
    Array.from(row.children).forEach(child => {
      if (!(child instanceof HTMLElement)) return;
      const circle = child.firstElementChild;
      if (!circle) return;
      const rect = circle.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) highlights.push(toRect(rect));
    });
  }
  return {
    cover: coverElement ? toRect(coverElement.getBoundingClientRect()) : null,
    avatar: avatarElement ? toRect(avatarElement.getBoundingClientRect()) : null,
    highlights,
  };
}

/**
 * طبقة رسم الحدود. لا عنصر مرئي دائم: تعيش حتى نهاية الحركة ثم تُزال بالكامل،
 * و`pointer-events: none` فلا تحجب نقرة ولا تمريراً، و`position: fixed` فلا
 * تدخل في تدفق الصفحة ولا تغيّر أي قياس.
 */
export default function ProfileCinematicEntry({ active }: { active: boolean }) {
  const [visible, setVisible] = useState(false);
  const [geometry, setGeometry] = useState<CinematicEntryGeometry | null>(null);
  const [scrollOffset, setScrollOffset] = useState(0);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      setGeometry(null);
      markProfileBottomNav(false);
      return;
    }
    const measured = measureCinematicGeometry();
    setGeometry(measured);
    setVisible(true);
    setScrollOffset(typeof window === 'undefined' ? 0 : window.scrollY);
    markProfileBottomNav(true);

    const onScroll = () => setScrollOffset(window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    const timer = window.setTimeout(() => {
      setVisible(false);
      setGeometry(null);
      // بعد اكتمال المرحلة الخامسة: يُرفع وسم الشريط فيعود الشريط لعنصره
      // الطبيعي بلا أي أثر من الحركة.
      markProfileBottomNav(false);
    }, CINEMATIC_ENTRY_TIMELINE.total + BOTTOM_NAV_SETTLE_MS);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(timer);
      markProfileBottomNav(false);
    };
  }, [active]);

  if (!visible || !geometry || typeof window === 'undefined') return null;
  const cover = geometry.cover;
  const avatar = geometry.avatar;

  return (
    <div
      className="pce-layer"
      data-pce-overlay="true"
      aria-hidden="true"
      style={{ transform: `translate3d(0, ${-scrollOffset}px, 0)` }}
    >
      <svg
        className="pce-layer__svg"
        width={window.innerWidth}
        height={window.innerHeight}
        viewBox={`0 0 ${window.innerWidth} ${window.innerHeight}`}
        fill="none"
      >
        {cover ? (
          <rect
            className="pce-draw pce-draw--cover"
            x={cover.left + 0.5}
            y={cover.top + 0.5}
            width={Math.max(0, cover.width - 1)}
            height={Math.max(0, cover.height - 1)}
            pathLength={1}
          />
        ) : null}
        {avatar ? (
          <circle
            className="pce-draw pce-draw--avatar"
            cx={avatar.left + avatar.width / 2}
            cy={avatar.top + avatar.height / 2}
            r={Math.max(0, Math.min(avatar.width, avatar.height) / 2 - 2)}
            pathLength={1}
          />
        ) : null}
        {geometry.highlights.map((highlight, index) => (
          <circle
            key={`${highlight.left}:${highlight.top}:${index}`}
            className="pce-draw pce-draw--highlight"
            cx={highlight.left + highlight.width / 2}
            cy={highlight.top + highlight.height / 2}
            r={Math.max(0, Math.min(highlight.width, highlight.height) / 2 - 1)}
            pathLength={1}
          />
        ))}
      </svg>
    </div>
  );
}
