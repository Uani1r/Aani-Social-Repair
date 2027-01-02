import { useEffect, useState } from 'react';

/**
 * تأجيل اختياري لبدء عمل (مثل التوقيع) حتى يدخل العنصر مجال العرض.
 * - rootMargin: '400px 0px'.
 * - fallback فوري عند غياب IntersectionObserver.
 * - النتيجة مرتبطة بالمصدر (src) نفسه: при تغيّر src تصبح النتيجة false
 *   فوراً في render (قبل أي أثر جانبي)، فلا يبدأ توقيع المصدر الجديد مبكراً.
 * - تنظيف observer при unmount أو تغيّر المصدر.
 * - نتيجة observer قديم لا تغيّر حالة مصدر جديد.
 */
export function useDeferredVisibility(
  ref: React.RefObject<HTMLElement | null>,
  deferUntilVisible: boolean,
  src?: string | null | undefined,
): boolean {
  // تتبع المصدر وحالة التأجيل (deferUntilVisible) معاً، كي تُعاد الضبط
  // فوراً في render عند تغيّر أي منهما — وليس في useEffect.
  const [tracked, setTracked] = useState<{ src: string | null | undefined; defer: boolean }>({
    src,
    defer: deferUntilVisible,
  });
  const [visible, setVisible] = useState(!deferUntilVisible);

  if (tracked.src !== src || tracked.defer !== deferUntilVisible) {
    setTracked({ src, defer: deferUntilVisible });
    setVisible(!deferUntilVisible);
  }

  // عندما لا يُطلب تأجيل، النتيجة true دائماً.
  if (!deferUntilVisible) {
    if (!visible) setVisible(true);
    return true;
  }

  useEffect(() => {
    if (!deferUntilVisible) {
      setVisible(true);
      return;
    }
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (!active) return;
      if (!entries.some(entry => entry.isIntersecting)) return;
      setVisible(true);
      observer.disconnect();
    }, { rootMargin: '400px 0px' });
    observer.observe(element);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [deferUntilVisible, src, ref]);

  return visible;
}

export default useDeferredVisibility;