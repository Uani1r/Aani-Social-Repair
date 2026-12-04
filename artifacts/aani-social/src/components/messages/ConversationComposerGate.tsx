/*
 * بوابة صندوق كتابة المحادثة: تُخفي الحقول وأزرار الإرسال وتُظهر
 * «هذا الحساب معطّل» حين يُؤكّد الخادم أن شريك المحادثة معطّل.
 *
 * المصدر الوحيد للحكم هو `aani_conversation_partner_suspended` (Boolean
 * مقيد بمحادثة قائمة، مستخدم مصادق فقط). الواجهة لا تخفي من الدور ولا من
 * حالة محلية؛ وإن فشل الطلب أو غابت الدالة يبقى الصندوق ظاهراً (fail-open
 * في الواجهة) لأن الإرسال محجوب خادمياً أصلاً (42501).
 */
import { useEffect, useState, type ReactNode } from 'react';

import { supabase, supabaseConfigured } from '@/lib/supabase';
import {
  SUSPENDED_PARTNER_NOTICE,
  hidesComposer,
  normalizePartnerSuspension,
  resolveComposerAvailability,
  type PartnerSuspensionState,
} from '@/lib/messagesPartnerSuspension';

type Props = {
  partnerId: string | null;
  children: ReactNode;
};

export default function ConversationComposerGate({ partnerId, children }: Props) {
  const [state, setState] = useState<PartnerSuspensionState>('unknown');

  useEffect(() => {
    let cancelled = false;

    // انتقال إلى محادثة أخرى: لا حكم قديم يُطبَّق على الشريك الجديد.
    setState('unknown');
    if (!partnerId || !supabaseConfigured) return;

    void supabase
      .rpc('aani_conversation_partner_suspended', { p_partner_id: partnerId })
      .then(({ data, error }) => {
        if (cancelled) return;
        setState(error ? 'unknown' : normalizePartnerSuspension(data));
      });

    return () => {
      cancelled = true;
    };
  }, [partnerId]);

  if (resolveComposerAvailability(state) === 'partner_suspended' || hidesComposer(state)) {
    return (
      <div
        className="messages-request-banner"
        role="status"
        aria-live="polite"
        dir="rtl"
        data-testid="messages-partner-suspended"
        data-partner-state={state}
      >
        <p>{SUSPENDED_PARTNER_NOTICE}</p>
      </div>
    );
  }

  return <>{children}</>;
}
