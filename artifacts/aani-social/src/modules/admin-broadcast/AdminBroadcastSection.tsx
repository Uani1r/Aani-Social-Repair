import { useRef, useState } from 'react';

import { getAdminPanelSupabaseClient } from '@/features/admin-panel/services/client';
import AdminBroadcastBubble from './AdminBroadcastBubble';
import {
  ADMIN_BROADCAST_MAX_BYTES,
  ADMIN_BROADCAST_MAX_LENGTH,
  adminBroadcastByteCount,
  adminBroadcastCharacterCount,
  createAdminBroadcastSendGuard,
  parseAdminBroadcastRpcResult,
  validateAdminBroadcastMessage,
} from './adminBroadcast';
import './admin-broadcast.css';

export default function AdminBroadcastSection() {
  const [message, setMessage] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const guardRef = useRef(createAdminBroadcastSendGuard());
  const count = adminBroadcastCharacterCount(message);
  const byteCount = adminBroadcastByteCount(message);

  const preview = () => {
    const validation = validateAdminBroadcastMessage(message);
    if (!validation.ok) {
      setError(validation.error);
      setSuccess(null);
      return;
    }
    setError(null);
    setSuccess(null);
    setShowPreview(true);
  };

  const clear = () => {
    if (sending) return;
    setMessage('');
    setShowPreview(false);
    setError(null);
    setSuccess(null);
  };

  const send = async () => {
    if (guardRef.current.isInFlight()) return;
    const validation = validateAdminBroadcastMessage(message);
    if (!validation.ok) {
      setError(validation.error);
      setSuccess(null);
      return;
    }
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      const supabase = getAdminPanelSupabaseClient();
      const outcome = await guardRef.current.run(async () => {
        const { data, error: rpcError } = await supabase.rpc('aani_admin_broadcast_notification', {
          p_message: validation.message,
        });
        if (rpcError) {
          return { ok: false as const, error: rpcError.message || 'تعذر إرسال الإشعار.' };
        }
        const parsed = parseAdminBroadcastRpcResult(data);
        if (!parsed) {
          return { ok: false as const, error: 'تعذر تأكيد نجاح الإرسال من الخادم.' };
        }
        return { ok: true as const, data: parsed };
      });
      if (!outcome.ran) return;
      if (outcome.value.ok) {
        setMessage('');
        setShowPreview(false);
        setSuccess(`تم إرسال الإشعار إلى ${outcome.value.data.recipients} حساب.`);
      } else {
        setError(outcome.value.error);
      }
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'تعذر إرسال الإشعار.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="aani-admin-broadcast-section" dir="rtl">
      <h2 className="aani-admin-broadcast-section__title">إرسال إشعار لجميع المستخدمين</h2>
      <p className="aani-admin-broadcast-section__description">
        يظهر النص كفقاعة بيضاء أسفل شريط القصص في الرئيسية، ويُسجَّل في إشعارات كل حساب،
        ويُرسل إلى أجهزة المستخدمين المسجلة عبر قائمة الإرسال الحالية.
      </p>

      <label className="aani-admin-broadcast-section__field">
        <span>نص الإشعار</span>
        <textarea
          className="aani-admin-broadcast-section__textarea"
          value={message}
          rows={5}
          placeholder="اكتب رسالة الإشعار لجميع المستخدمين…"
          aria-label="نص الإشعار"
          disabled={sending}
          onChange={event => {
            setMessage(event.target.value);
            setError(null);
            setSuccess(null);
          }}
        />
      </label>
      <div className="aani-admin-broadcast-section__counter" aria-live="polite">
        {new Intl.NumberFormat('ar').format(count)} / {new Intl.NumberFormat('ar').format(ADMIN_BROADCAST_MAX_LENGTH)} حرف
        {' · '}
        {new Intl.NumberFormat('ar').format(byteCount)} / {new Intl.NumberFormat('ar').format(ADMIN_BROADCAST_MAX_BYTES)} بايت
      </div>

      <div className="aani-admin-broadcast-section__actions">
        <button
          type="button"
          className="aani-admin-broadcast-button"
          disabled={sending}
          onClick={preview}
        >
          معاينة
        </button>
        <button
          type="button"
          className="aani-admin-broadcast-button aani-admin-broadcast-button--primary"
          disabled={sending}
          onClick={() => void send()}
        >
          {sending ? 'جارٍ الإرسال…' : 'إرسال للجميع'}
        </button>
        <button
          type="button"
          className="aani-admin-broadcast-button"
          disabled={sending}
          onClick={clear}
        >
          إلغاء
        </button>
      </div>

      {error ? <p className="aani-admin-broadcast-section__error" role="alert">{error}</p> : null}
      {success ? <p className="aani-admin-broadcast-section__success" role="status">{success}</p> : null}

      {showPreview && message.trim().length > 0 ? (
        <div className="aani-admin-broadcast-section__preview" aria-label="معاينة الإشعار">
          <AdminBroadcastBubble message={message} />
        </div>
      ) : null}
    </div>
  );
}
