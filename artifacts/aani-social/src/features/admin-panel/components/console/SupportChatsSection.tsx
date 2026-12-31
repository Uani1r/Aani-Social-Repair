/**
 * القسم 16 — طلبات الدعم.
 *
 * يعرض طلبات الدعم الواردة فقط، ويفتح المحادثة مباشرة داخل اللوحة مع
 * الرسائل والمرفقات (روابط موقّعة قصيرة) وحقل الرد. كل عملية محمية خادمياً
 * بصلاحية admin.support_chats.manage، ولا تُعرض أسماء موظفي الدعم.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { UseAdminPanelResult } from '../../hooks/useAdminPanel';
import { ADMIN_PERMISSION_BY_KEY } from '../../permissions/catalog';
import { formatAdminDate } from '../../console/format';
import { getAdminPanelSupabaseClient } from '../../services/client';
import {
  listSupportThreads,
  replyToSupportThread,
  setSupportThreadStatus,
  supportAdminAttachmentUrl,
  supportThreadDetails,
  type SupportAdminThreadPage,
} from '../../services/supportChats';
import type {
  SupportAdminThreadDetails,
  SupportAdminThreadSummary,
  SupportAttachment,
} from '@/features/support/types';
import { newIdempotencyKey, isImageMime, supportFileSizeLabel } from '@/features/support/validation';
import {
  ConsoleButton,
  EmptyState,
  LoadingLine,
  Notice,
  StatusPill,
} from './ui';

const STATUS_LABELS: Record<string, string> = {
  open: 'مفتوحة',
  pending: 'بانتظار الدعم',
  closed: 'مغلقة',
};

function requesterLabel(requester: SupportAdminThreadSummary['requester']): string {
  if (!requester || requester.kind === 'guest') return 'زائر';
  return requester.username || requester.fullName || 'حساب';
}

function AttachmentView({ attachment }: { attachment: SupportAttachment }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadUrl = useCallback(async (openAfter: boolean) => {
    setLoading(true);
    setError(null);
    const result = await supportAdminAttachmentUrl(attachment.id);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setUrl(result.data.url);
    if (openAfter) window.open(result.data.url, '_blank', 'noopener,noreferrer');
  }, [attachment.id]);

  useEffect(() => {
    void loadUrl(false);
  }, [loadUrl]);

  const isImage = isImageMime(attachment.mimeType);
  return (
    <div className="aani-console-support-attachment" data-testid="support-admin-attachment">
      {url && isImage ? (
        <img
          src={url}
          alt={attachment.fileName}
          className="aani-console-support-attachment__image"
          data-testid="support-admin-attachment-image"
        />
      ) : (
        <ConsoleButton
          onClick={() => {
            if (url) window.open(url, '_blank', 'noopener,noreferrer');
            else void loadUrl(true);
          }}
          disabled={loading}
        >
          {loading ? 'جارٍ تجهيز الرابط…' : isImage ? 'عرض الصورة' : `تنزيل ${attachment.fileName}`}
        </ConsoleButton>
      )}
      <span className="aani-console-support-attachment__meta">
        {attachment.fileName} — {supportFileSizeLabel(attachment.fileSize)}
      </span>
      {error ? <Notice tone="strong">{error}</Notice> : null}
    </div>
  );
}

export default function SupportChatsSection({ panel }: { panel: UseAdminPanelResult }) {
  const canManage = panel.hasPermission('admin.support_chats.manage');
  const permission = ADMIN_PERMISSION_BY_KEY.get('admin.support_chats.manage');

  const [page, setPage] = useState(1);
  const [data, setData] = useState<SupportAdminThreadPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [details, setDetails] = useState<SupportAdminThreadDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const replyKeyRef = useRef<string | null>(null);
  const replyingRef = useRef(false);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const PAGE_SIZE = 50;

  const load = useCallback(async () => {
    if (!canManage) {
      setLoading(false);
      setData(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await listSupportThreads(null, PAGE_SIZE, (page - 1) * PAGE_SIZE);
    if (result.ok) setData(result.data);
    else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [canManage, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadDetails = useCallback(async (threadId: string) => {
    setDetailsLoading(true);
    setDetailsError(null);
    const result = await supportThreadDetails(threadId);
    setDetailsLoading(false);
    if (result.ok) setDetails(result.data);
    else {
      setDetails(null);
      setDetailsError(result.error);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetails(null);
      setDetailsError(null);
      setReplyText('');
      setReplyError(null);
      replyKeyRef.current = null;
      replyingRef.current = false;
      return;
    }
    void loadDetails(selectedId);
  }, [selectedId, loadDetails]);

  const loadRef = useRef(load);
  loadRef.current = load;
  const loadDetailsRef = useRef(loadDetails);
  loadDetailsRef.current = loadDetails;

  // تحديث فوري عند وصول طلب أو رسالة جديدة (قناة خاصة محمية بالصلاحية).
  useEffect(() => {
    if (!canManage) return undefined;
    const supabase = getAdminPanelSupabaseClient();
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const token = data.session?.access_token ?? null;
      const realtime = (supabase as unknown as { realtime?: { setAuth?: (value: string | null) => Promise<void> | void } }).realtime;
      if (realtime?.setAuth && token) void realtime.setAuth(token);
      channel = supabase.channel('support:admin', {
        config: { private: true, broadcast: { ack: true, self: false } },
      });
      channel.on('broadcast', { event: 'support-thread-updated' }, () => {
        if (!active) return;
        void loadRef.current();
        const id = selectedIdRef.current;
        if (id) void loadDetailsRef.current(id);
      });
      channel.subscribe();
    }).catch(() => undefined);
    return () => {
      active = false;
      if (channel) {
        try {
          void channel.unsubscribe();
        } catch {
          // تجاهل
        }
      }
    };
  }, [canManage]);

  const submitReply = async () => {
    const body = replyText.trim();
    if (!selectedId || !body || replying || replyingRef.current) return;
    if (!replyKeyRef.current) replyKeyRef.current = newIdempotencyKey();
    const key = replyKeyRef.current;
    replyingRef.current = true;
    setReplying(true);
    setReplyError(null);
    let ok = false;
    try {
      const result = await replyToSupportThread(selectedId, body, key);
      if (!result.ok) {
        setReplyError(result.error);
      } else {
        ok = true;
      }
    } catch (submitError) {
      setReplyError(submitError instanceof Error ? submitError.message : 'تعذّر إرسال الرد.');
    } finally {
      replyingRef.current = false;
      setReplying(false);
    }
    if (!ok) return;
    setReplyText('');
    replyKeyRef.current = null;
    await loadDetails(selectedId);
    await load();
  };

  const changeStatus = async (next: 'open' | 'pending' | 'closed') => {
    if (!selectedId) return;
    setDetailsError(null);
    const result = await setSupportThreadStatus(selectedId, next);
    if (!result.ok) {
      setDetailsError(result.error);
      return;
    }
    await loadDetails(selectedId);
    await load();
  };

  if (!canManage) {
    return (
      <div className="aani-console-section">
        <Notice tone="strong">
          لا تملك صلاحية إدارة طلبات الدعم ({permission?.label ?? 'إدارة طلبات الدعم'}).
        </Notice>
      </div>
    );
  }

  if (selectedId) {
    const orderedMessages = details
      ? [...details.messages].sort((a, b) => (
          (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)
          || a.id.localeCompare(b.id)
        ))
      : [];
    return (
      <div className="aani-console-section" data-testid="support-admin-conversation">
        <div className="aani-console-support-head">
          <ConsoleButton testId="support-admin-back" onClick={() => setSelectedId(null)}>
            العودة إلى طلبات الدعم
          </ConsoleButton>
          {details ? (
            <>
              <strong>{requesterLabel(details.requester)}</strong>
              <StatusPill>{STATUS_LABELS[details.status] ?? details.status}</StatusPill>
            </>
          ) : null}
          <div className="aani-console-inline">
            <ConsoleButton onClick={() => void changeStatus('open')}>فتح</ConsoleButton>
            <ConsoleButton onClick={() => void changeStatus('pending')}>بانتظار الدعم</ConsoleButton>
            <ConsoleButton onClick={() => void changeStatus('closed')}>إغلاق</ConsoleButton>
          </div>
        </div>

        {detailsLoading ? <LoadingLine text="جارٍ تحميل المحادثة..." /> : null}
        {detailsError ? <Notice tone="strong">{detailsError}</Notice> : null}
        {replyError ? <Notice tone="strong">{replyError}</Notice> : null}

        {details ? (
          <>
            <div className="aani-console-support-messages" data-testid="support-admin-messages">
              {orderedMessages.length === 0 ? <EmptyState>لا رسائل بعد.</EmptyState> : null}
              {orderedMessages.map((message) => (
                <div
                  key={message.id}
                  className={`aani-console-support-message aani-console-support-message--${message.senderType}`}
                  data-testid="support-admin-message"
                  data-sender={message.senderType}
                >
                  <div className="aani-console-support-message__meta">
                    {message.senderType === 'user' ? 'المستخدم' : message.senderType === 'support' ? 'الدعم' : 'النظام'}
                    {' · '}
                    {formatAdminDate(message.createdAt)}
                  </div>
                  <div>{message.body}</div>
                  {message.attachment ? <AttachmentView attachment={message.attachment} /> : null}
                </div>
              ))}
            </div>

            <div className="aani-console-support-composer">
              <textarea
                className="aani-console-support-textarea"
                value={replyText}
                onChange={(event) => {
                  setReplyText(event.target.value);
                  if (!replyingRef.current) replyKeyRef.current = null;
                }}
                rows={3}
                placeholder="اكتب رد الدعم…"
                aria-label="نص رد الدعم"
                disabled={replying}
              />
              <ConsoleButton
                testId="support-admin-send"
                onClick={() => void submitReply()}
                disabled={replying || !replyText.trim()}
              >
                {replying ? 'جارٍ الإرسال…' : 'إرسال الرد'}
              </ConsoleButton>
            </div>
          </>
        ) : null}
      </div>
    );
  }

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;

  return (
    <div className="aani-console-section" data-testid="support-admin-list">
      <div className="aani-console-inline">
        <ConsoleButton onClick={() => void load()} disabled={loading}>
          <RefreshCw size={16} aria-hidden="true" /> تحديث
        </ConsoleButton>
      </div>

      {loading ? <LoadingLine text="جارٍ تحميل طلبات الدعم..." /> : null}
      {error ? <Notice tone="strong">تعذّر تحميل طلبات الدعم: {error}</Notice> : null}
      {!loading && !error && rows.length === 0 ? <EmptyState>لا توجد طلبات دعم.</EmptyState> : null}

      <ul className="aani-console-rowlist">
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              className="aani-console-row"
              data-testid="support-admin-thread-row"
              onClick={() => setSelectedId(row.id)}
            >
              <div className="aani-console-row__main">
                <span className="aani-console-row__name">{requesterLabel(row.requester)}</span>
                <span className="aani-console-row__text">{row.lastMessage || 'بدون رسالة'}</span>
                <span className="aani-console-row__meta">{formatAdminDate(row.lastActivityAt)}</span>
              </div>
              <StatusPill>{STATUS_LABELS[row.status] ?? row.status}</StatusPill>
            </button>
          </li>
        ))}
      </ul>

      {total > PAGE_SIZE ? (
        <div className="aani-console-inline">
          <ConsoleButton onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || loading}>السابق</ConsoleButton>
          <ConsoleButton onClick={() => setPage((current) => current + 1)} disabled={page * PAGE_SIZE >= total || loading}>التالي</ConsoleButton>
        </div>
      ) : null}
    </div>
  );
}
