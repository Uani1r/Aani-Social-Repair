import { useEffect, useRef, useState } from 'react';

/**
 * تأجيل اختياري لبدء عمل (مثل التوقيع) حتى يدخل العنصر مجال العرض.
 * - rootMargin: '400px 0px' (كما هو مطلوب).
 * - fallback فوري عند غياب IntersectionObserver.
 * - إعادة ضبط عند تغيّر `src` (مصدر).
 * - تنظيف observer при unmount.
 */
export function useDeferredVisibility(
  ref: React.RefObject<HTMLElement | null>,
  deferUntilVisible: boolean,
  src?: string | null | undefined,
): boolean {
  const [visible, setVisible] = useState(!deferUntilVisible);

  useEffect(() => {
    if (!deferUntilVisible) {
      setVisible(true);
      return;
    }
    setVisible(false);
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      if (active) setVisible(true);
      observer.disconnect();
    }, { rootMargin: '400px 0px' });
    observer.observe(element);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [deferUntilVisible, src, ref]);

  if (!deferUntilVisible) return true;
  return visible;
}

export default useDeferredVisibility;