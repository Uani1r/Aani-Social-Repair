/*
 * بوابة صندوق كتابة المحادثة: تُخفي الحقول وأزرار الإرسال وتُظهر
 * «هذا الحساب معطّل» حين يُؤكّد الخادم أن شريك المحادثة معطّل، أو
 * «هذا الحساب غير متوفر» للمحظور، أو زر «إلغاء الحظر» للحاظر.
 *
 * المصدر الوحيد للحكم هو الخادم:
 *   - aani_conversation_partner_suspended (تعطيل الشريك)
 *   - aani_conversation_partner_hidden (إخفاء الشريك إدارياً)
 *   - aani_get_block_state (blocked / blocked_by / none)
 * وإن فشل الطلب يبقى الصندوق ظاهراً (fail-open) لأن الإرسال محجوب خادمياً.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';

import { supabase, supabaseConfigured } from '@/lib/supabase';
import {
  SUSPENDED_PARTNER_NOTICE,
  hidesComposer,
  normalizePartnerSuspension,
  resolveComposerAvailability,
  type PartnerSuspensionState,
} from '@/lib/messagesPartnerSuspension';
import type { BlockRelationship } from '@/lib/blockState';
import { subscribeBlockChanged } from '@/lib/blockState';

/** لافتة الشريك المخفي إدارياً (النص المطلوب في المحادثة السابقة). */
const HIDDEN_PARTNER_NOTICE = 'هذا الحساب غير متاح';

type Props = {
  partnerId: string | null;
  viewerId?: string | null;
  onUnblocked?: () => void;
  onBlockStateChange?: (state: BlockRelationship) => void;
  children: ReactNode;
};

export default function ConversationComposerGate({
  partnerId,
  viewerId,
  onUnblocked,
  onBlockStateChange,
  children,
}: Props) {
  const [state, setState] = useState<PartnerSuspensionState>('unknown');
  const [blockState, setBlockState] = useState<BlockRelationship>('none');
  const [hiddenPartner, setHiddenPartner] = useState(false);
  const [unblocking, setUnblocking] = useState(false);
  // إعادة تحقق دورية عند العودة إلى الشاشة: قد يتغيّر إخفاء الشريك أو تعطيله
  // والمحادثة ما زالت مفتوحة، فيُعاد السؤال الخادم لا يُعتمد حكم قديم.
  const [recheckTick, setRecheckTick] = useState(0);
  const lastPartnerRef = useRef<string | null>(null);

  useEffect(() => {
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        setRecheckTick(current => current + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const partnerChanged = lastPartnerRef.current !== partnerId;
    lastPartnerRef.current = partnerId;

    // انتقال إلى محادثة أخرى: لا حكم قديم يُطبَّق على الشريك الجديد.
    if (partnerChanged) {
      setState('unknown');
      setBlockState('none');
      setHiddenPartner(false);
      onBlockStateChange?.('none');
    }
    if (!partnerId || !supabaseConfigured) return;

    void supabase
      .rpc('aani_conversation_partner_suspended', { p_partner_id: partnerId })
      .then(({ data, error }) => {
        if (cancelled) return;
        setState(error ? 'unknown' : normalizePartnerSuspension(data));
      });

    void supabase
      .rpc('aani_conversation_partner_hidden', { p_partner_id: partnerId })
      .then(({ data, error }) => {
        if (cancelled) return;
        // فشل الطلب لا يُنتج حكماً: يبقى الصندوق كما هو والإرسال محجوب خادمياً.
        setHiddenPartner(!error && data === true);
      });

    void supabase
      .rpc('aani_get_block_state', { p_other_user_id: partnerId })
      .then(({ data, error }) => {
        if (cancelled || error) return;
        const next: BlockRelationship = data === 'blocked' || data === 'blocked_by' ? data : 'none';
        setBlockState(next);
        onBlockStateChange?.(next);
      });

    return () => {
      cancelled = true;
    };
  }, [partnerId, recheckTick, onBlockStateChange]);

  // الحظر/رفع الحظر من أي شاشة أخرى يحدّث حالة المحرر فوراً بلا إعادة تركيب.
  useEffect(() => subscribeBlockChanged(detail => {
    if (!partnerId) return;
    if (detail.actorId && viewerId && detail.actorId !== viewerId) return;
    if (detail.targetId !== partnerId) return;
    const next: BlockRelationship = detail.blocked ? 'blocked' : 'none';
    setBlockState(current => (current === next ? current : next));
    onBlockStateChange?.(next);
  }), [partnerId, viewerId, onBlockStateChange]);

  const unblock = async () => {
    if (!partnerId || unblocking) return;
    setUnblocking(true);
    try {
      const { error } = await supabase.rpc('aani_unblock_user', { p_blocked_user_id: partnerId });
      if (error) throw error;
      setBlockState('none');
      onBlockStateChange?.('none');
      toast.success('تم إلغاء الحظر.');
      onUnblocked?.();
    } catch (error) {
      console.error('[messages] تعذر إلغاء الحظر:', error);
      toast.error(error instanceof Error ? error.message : 'تعذر إلغاء الحظر. حاول مرة أخرى.');
    } finally {
      setUnblocking(false);
    }
  };

  // الشريك المخفي إدارياً: «هذا الحساب غير متاح» وبلا صندوق كتابة أو إرسال.
  if (hiddenPartner) {
    return (
      <div
        className="messages-request-banner"
        role="status"
        aria-live="polite"
        dir="rtl"
        data-testid="messages-partner-hidden"
        data-partner-state="hidden"
      >
        <p>{HIDDEN_PARTNER_NOTICE}</p>
      </div>
    );
  }

  if (blockState === 'blocked_by') {
    return (
      <div
        className="messages-blocked-bar"
        role="status"
        aria-live="polite"
        dir="rtl"
        data-testid="messages-blocked-unavailable"
        data-partner-state="blocked_by"
      >
        <p>هذا الحساب غير متوفر</p>
      </div>
    );
  }

  if (blockState === 'blocked') {
    return (
      <button
        type="button"
        className="messages-composer messages-unblock-button"
        dir="rtl"
        data-testid="messages-unblock-button"
        data-partner-state="blocked"
        onClick={() => void unblock()}
        disabled={unblocking}
      >
        {unblocking ? 'جارٍ...' : 'إلغاء الحظر'}
      </button>
    );
  }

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
