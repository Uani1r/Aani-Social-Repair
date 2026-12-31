/**
 * القسم 16 — محادثات الدعم.
 *
 * يعرض المحادثات الجديدة/المفتوحة/التي تنتظر رد الدعم، ويفتح سجل المحادثة
 * ومرفقاتها (روابط موقّعة قصيرة)، ويتيح الرد وتحديث الحالة. كل عملية محمية
 * خادمياً بصلاحية admin.support_chats.manage، ولا تُعرض أسماء موظفي الدعم.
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
  ConsoleModal,
  DetailGroup,
  DetailRow,
  EmptyState,
  LoadingLine,
  Notice,
  ResultLine,
  StatusPill,
} from './ui';

const STATUS_LABELS: Record<string, string> = {
  open: 'مفتوحة',
  pending: 'بانتظار الدعم',
  closed: 'مغلقة',
};

function requesterLabel(requester: SupportAdminThreadSummary['requester']): string {
  if (!requester) return 'غير متاح';
  if (requester.kind === 'guest') return 'زائر';
  const name = requester.fullName || requester.username || 'حساب';
  return requester.username ? `${name} — @${requester.username}` : name;
}

function AttachmentView({ attachment }: { attachment: SupportAttachment }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const open = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await supportAdminAttachmentUrl(attachment.id);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setUrl(result.data.url);
    window.open(result.data.url, '_blank', 'noopener,noreferrer');
  }, [attachment.id]);

  const isImage = isImageMime(attachment.mimeType);
  return (
    <div style={{ marginTop: 8 }}>
      <ConsoleButton onClick={() => void open()} disabled={loading}>
        {loading ? 'جارٍ تجهيز الرابط…' : isImage ? 'عرض الصورة' : `تنزيل ${attachment.fileName}`}
      </ConsoleButton>
      <span style={{ marginInlineStart: 8, fontSize: 12 }}>
        {attachment.fileName} — {supportFileSizeLabel(attachment.fileSize)}
      </span>
      {error ? <Notice tone="strong">{error}</Notice> : null}
      {url && isImage ? (
        <div style={{ marginTop: 8 }}>
          <img src={url} alt={attachment.fileName} style={{ maxWidth: '100%', borderRadius: 10 }} />
        </div>
      ) : null}
    </div>
  );
}

export default function SupportChatsSection({ panel }: { panel: UseAdminPanelResult }) {
  const canManage = panel.hasPermission('admin.support_chats.manage');
  const permission = ADMIN_PERMISSION_BY_KEY.get('admin.support_chats.manage');

  const [statusFilter, setStatusFilter] = useState<string>('');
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
    const result = await listSupportThreads(statusFilter || null, PAGE_SIZE, (page - 1) * PAGE_SIZE);
    if (result.ok) setData(result.data);
    else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [canManage, page, statusFilter]);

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
      return;
    }
    void loadDetails(selectedId);
  }, [selectedId, loadDetails]);

  // تحديث فوري عند وصول محادثة/رسالة جديدة (قناة خاصة محمية بالصلاحية).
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
        void load();
        if (selectedId) void loadDetails(selectedId);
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
  }, [canManage, load, loadDetails, selectedId]);

  const submitReply = async () => {
    const body = replyText.trim();
    if (!selectedId || !body || replying) return;
    if (!replyKeyRef.current) replyKeyRef.current = newIdempotencyKey();
    setReplying(true);
    setReplyError(null);
    const result = await replyToSupportThread(selectedId, body, replyKeyRef.current);
    setReplying(false);
    if (!result.ok) {
      setReplyError(result.error);
      return;
    }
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
          لا تملك صلاحية إدارة محادثات الدعم ({permission?.label ?? 'إدارة محادثات الدعم'}). الحماية
          خادمية: كل دالة ترفض بلا الصلاحية.
        </Notice>
      </div>
    );
  }

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;

  return (
    <div className="aani-console-section">
      <div className="aani-console-inline">
        <select
          value={statusFilter}
          onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}
          aria-label="تصفية حالة المحادثة"
          style={{ padding: '8px 10px', borderRadius: 10 }}
        >
          <option value="">كل المحادثات النشطة</option>
          <option value="open">مفتوحة</option>
          <option value="pending">بانتظار الدعم</option>
          <option value="closed">مغلقة</option>
        </select>
        <ConsoleButton onClick={() => void load()} disabled={loading}>
          <RefreshCw size={16} aria-hidden="true" /> تحديث
        </ConsoleButton>
      </div>

      {loading ? <LoadingLine text="جارٍ تحميل محادثات الدعم..." /> : null}
      {error ? <Notice tone="strong">تعذّر تحميل محادثات الدعم: {error}</Notice> : null}
      {!loading && !error && rows.length === 0 ? <EmptyState>لا محادثات دعم مطابقة الآن.</EmptyState> : null}

      <ul className="aani-console-rowlist">
        {rows.map((row) => (
          <li key={row.id}>
            <button type="button" className="aani-console-row" onClick={() => setSelectedId(row.id)}>
              <div className="aani-console-row__main">
                <span className="aani-console-row__title">{row.lastMessage || 'محادثة دعم'}</span>
                <span className="aani-console-row__meta">
                  <span>{requesterLabel(row.requester)}</span>
                  <span> · {formatAdminDate(row.lastActivityAt)}</span>
                  {row.waitingForSupport ? <span> · بانتظار الدعم</span> : null}
                </span>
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

      <ResultLine>{new Intl.NumberFormat('ar').format(total)} محادثة دعم</ResultLine>

      <ConsoleModal
        open={selectedId !== null}
        title="محادثة الدعم"
        onClose={() => setSelectedId(null)}
      >
        {detailsLoading ? <LoadingLine text="جارٍ تحميل المحادثة..." /> : null}
        {detailsError ? <Notice tone="strong">{detailsError}</Notice> : null}
        {replyError ? <Notice tone="strong">{replyError}</Notice> : null}
        {details ? (
          <>
            <DetailGroup title="بيانات المحادثة">
              <DetailRow label="مقدّم الطلب" value={requesterLabel(details.requester)} />
              <DetailRow label="الحالة" value={STATUS_LABELS[details.status] ?? details.status} />
              <DetailRow label="تاريخ الإنشاء" value={formatAdminDate(details.createdAt)} />
              <DetailRow label="آخر نشاط" value={formatAdminDate(details.lastActivityAt)} />
              <DetailRow label="ينتهي في" value={formatAdminDate(details.expiresAt)} />
            </DetailGroup>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
              <ConsoleButton onClick={() => void changeStatus('open')}>فتح</ConsoleButton>
              <ConsoleButton onClick={() => void changeStatus('pending')}>بانتظار الدعم</ConsoleButton>
              <ConsoleButton onClick={() => void changeStatus('closed')}>إغلاق</ConsoleButton>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, margin: '12px 0' }}>
              {details.messages.map((message) => (
                <div
                  key={message.id}
                  style={{
                    alignSelf: message.senderType === 'user' ? 'flex-start' : 'flex-end',
                    maxWidth: '85%',
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: '1px solid #e2e6e1',
                    background: message.senderType === 'user' ? '#f6f7f5' : message.senderType === 'support' ? '#eef3ef' : '#ffffff',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 4 }}>
                    {message.senderType === 'user' ? 'المستخدم' : message.senderType === 'support' ? 'الدعم' : 'النظام'}
                    {' · '}
                    {formatAdminDate(message.createdAt)}
                  </div>
                  <div>{message.body}</div>
                  {message.attachment ? <AttachmentView attachment={message.attachment} /> : null}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <textarea
                value={replyText}
                onChange={(event) => { setReplyText(event.target.value); replyKeyRef.current = null; }}
                rows={3}
                placeholder="اكتب رد الدعم…"
                aria-label="نص رد الدعم"
                style={{ width: '100%', padding: 10, borderRadius: 10, border: '1px solid #d8dfdb', direction: 'rtl' }}
              />
              <ConsoleButton onClick={() => void submitReply()} disabled={replying || !replyText.trim()}>
                {replying ? 'جارٍ الإرسال…' : 'إرسال الرد'}
              </ConsoleButton>
            </div>
            <Notice>رسائل الدعم تظهر للمستخدم كرسائل من الدعم فقط دون أسماء الموظفين.</Notice>
          </>
        ) : null}
      </ConsoleModal>
    </div>
  );
}
