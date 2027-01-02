import { useEffect, useState } from 'react';

export function useDeferredVisibility(
  ref: React.RefObject<HTMLElement | null>,
  deferUntilVisible: boolean,
  src?: string | null | undefined,
): boolean {
  const [tracked, setTracked] = useState<{
    src: string | null | undefined;
    defer: boolean;
  }>({
    src,
    defer: deferUntilVisible,
  });

  const [visible, setVisible] = useState(!deferUntilVisible);

  // إعادة ضبط متزامنة عند تغير المصدر أو وضع التأجيل.
  // React يعيد render قبل إكمال عرض المصدر الجديد.
  if (tracked.src !== src || tracked.defer !== deferUntilVisible) {
    setTracked({ src, defer: deferUntilVisible });
    setVisible(!deferUntilVisible);
  }

  // مهم جداً: هذا Hook يجب استدعاؤه في كل render دون أي return قبله.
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

    const observer = new IntersectionObserver(
      entries => {
        if (!active) return;
        if (!entries.some(entry => entry.isIntersecting)) return;

        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: '400px 0px' },
    );

    observer.observe(element);

    return () => {
      active = false;
      observer.disconnect();
    };
  }, [deferUntilVisible, src, ref]);

  return (
    !deferUntilVisible ||
    (
      tracked.src === src &&
      tracked.defer === deferUntilVisible &&
      visible
    )
  );
}

export default useDeferredVisibility;
