/**
 * Toast أبيض أسفل الشاشة — مطابق للمرجع.
 *
 * يعرض رسالة الاستلام بعد نجاح الخادم وحده، ويختفي تلقائياً. المؤقّت هنا لإخفاء
 * البطاقة لا لمحاكاة إرسال أو قرار.
 */

import { useEffect } from 'react';

const TOAST_VISIBLE_MS = 4500;

export default function SuspensionToast({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(onDismiss, TOAST_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);

  return (
    <div
      className={`aani-susp__toast${message ? ' is-visible' : ''}`}
      role="status"
      aria-live="polite"
      data-testid="suspension-toast"
      data-visible={message ? 'true' : 'false'}
    >
      {message ?? ''}
    </div>
  );
}
