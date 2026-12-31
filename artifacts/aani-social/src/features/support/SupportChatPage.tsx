/**
 * شاشة محادثة الدعم المستقلة — تعمل للزائر (بلا حساب) وللمستخدم المسجّل.
 *
 * * المسار /support يُسجَّل قبل حواجز المصادقة في App.
 * * لا تعتمد على ملف شخصي ولا على localStorage؛ المحادثة من الخادم وحده.
 * * الترحيب والرسائل تأتي من الخادم (الترحيب مرة واحدة خادمياً).
 * * لا مؤشر كتابة وهمي ولا ردود آلية.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useLocation } from 'wouter';
import './SupportChatPage.css';
import { supportChatAdapter, type SupportChatAdapter, type SupportSubscriptionHandle } from './supportChatAdapter';
import {
  SUPPORT_ACCEPT_ATTRIBUTE,
  SUPPORT_MAX_FILE_BYTES,
  isImageMime,
  newIdempotencyKey,
  supportFileSizeLabel,
  validateSupportFile,
} from './validation';
import type {
  SupportAttachment,
  SupportMessage,
  SupportRealtimePayload,
  SupportThread,
} from './types';

export type SupportChatPageProps = {
  adapter?: SupportChatAdapter;
};

type PendingAttachment = {
  file: File;
  previewUrl: string | null;
  attachment: SupportAttachment | null;
};

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('ar', { hour: '2-digit', minute: '2-digit' }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

function splitSystemWelcome(body: string): { title: string; text: string } | null {
  const lines = body.split('\n');
  if (lines.length < 2) return null;
  const title = lines[0].trim();
  const text = lines.slice(1).join('\n').trim();
  if (!title || !text) return null;
  return { title, text };
}

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function ClipIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21.44 11.05l-8.49 8.49a5.5 5.5 0 0 1-7.78-7.78l8.49-8.49a3.7 3.7 0 0 1 5.23 5.23l-8.49 8.49a1.9 1.9 0 0 1-2.69-2.69l7.78-7.78" />
    </svg>
  );
}

function SendPlaneIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 2L11 13" />
      <path d="M22 2l-7 20-4-9-9-4 20-7Z" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6" />
    </svg>
  );
}

function MessageAttachment({
  attachment,
  isOwn,
  adapter,
  onOpenImage,
}: {
  attachment: SupportAttachment;
  isOwn: boolean;
  adapter: SupportChatAdapter;
  onOpenImage: (url: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const image = isImageMime(attachment.mimeType);

  useEffect(() => {
    let active = true;
    setFailed(false);
    void adapter.getAttachmentUrl(attachment.id).then((result) => {
      if (active) setUrl(result.url);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [adapter, attachment.id]);

  const openDocument = async () => {
    try {
      const result = url ? { url } : await adapter.getAttachmentUrl(attachment.id);
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch {
      setFailed(true);
    }
  };

  if (image && url && !failed) {
    return (
      <img
        className="aani-support-chat__attachment-image"
        src={url}
        alt={`مرفق ${attachment.fileName}`}
        onClick={() => onOpenImage(url)}
      />
    );
  }

  return (
    <button
      type="button"
      className="aani-support-chat__attachment"
      onClick={() => { if (image && url) onOpenImage(url); else void openDocument(); }}
      aria-label={`فتح المرفق ${attachment.fileName}`}
    >
      <FileIcon />
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <span className="aani-support-chat__attachment-name">{attachment.fileName}</span>
        <span className="aani-support-chat__attachment-size">
          {failed ? 'تعذّر تجهيز الرابط' : supportFileSizeLabel(attachment.fileSize)}
          {isOwn ? '' : ''}
        </span>
      </span>
    </button>
  );
}

function MessageBubble({
  message,
  adapter,
  onOpenImage,
}: {
  message: SupportMessage;
  adapter: SupportChatAdapter;
  onOpenImage: (url: string) => void;
}) {
  const isOwn = message.senderType === 'user';
  const welcome = message.senderType === 'system' ? splitSystemWelcome(message.body) : null;
  return (
    <div className={`aani-support-chat__row aani-support-chat__row--${message.senderType}`}>
      <div className="aani-support-chat__bubble">
        {welcome ? (
          <>
            <span className="aani-support-chat__welcome-title">{welcome.title}</span>
            {welcome.text}
          </>
        ) : message.body}
        {message.attachment ? (
          <MessageAttachment
            attachment={message.attachment}
            isOwn={isOwn}
            adapter={adapter}
            onOpenImage={onOpenImage}
          />
        ) : null}
        <div className="aani-support-chat__meta">
          <span>{formatTime(message.createdAt)}</span>
        </div>
      </div>
    </div>
  );
}

export default function SupportChatPage({ adapter = supportChatAdapter }: SupportChatPageProps) {
  const [, setLocation] = useLocation();
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [actorKind, setActorKind] = useState<'guest' | 'account'>('guest');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const [sendPulse, setSendPulse] = useState(false);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const subscriptionRef = useRef<SupportSubscriptionHandle | null>(null);
  const currentUserIdRef = useRef<string | null | undefined>(undefined);
  const idempotencyKeyRef = useRef<string | null>(null);
  const pendingAttachmentRef = useRef<PendingAttachment | null>(null);
  pendingAttachmentRef.current = pendingAttachment;

  const stopSubscription = useCallback(() => {
    subscriptionRef.current?.unsubscribe();
    subscriptionRef.current = null;
  }, []);

  const applySession = useCallback((session: { actor: { kind: 'guest' | 'account' }; thread: SupportThread; messages: SupportMessage[] }) => {
    stopSubscription();
    setActorKind(session.actor.kind);
    setThread(session.thread);
    setMessages(session.messages);
    subscriptionRef.current = adapter.subscribeToThread(session.thread, (raw) => {
      const payload = (raw || {}) as SupportRealtimePayload;
      if (payload.threadId && session.thread.id && payload.threadId !== session.thread.id) return;
      if (payload.messageId && payload.senderType) {
        const incoming: SupportMessage = {
          id: payload.messageId,
          senderType: payload.senderType,
          body: typeof payload.body === 'string' ? payload.body : '',
          createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : new Date().toISOString(),
          attachment: null,
        };
        setMessages((current) => (
          current.some((message) => message.id === incoming.id) ? current : [...current, incoming]
        ));
      }
      // إعادة القراءة من الخادم تجيب بيانات المرفقات وتضمن الترتيب الموثوق.
      void adapter.loadMessages().then((fresh) => {
        if (fresh.thread.id === session.thread.id) {
          setThread(fresh.thread);
          setMessages(fresh.messages);
        }
      }).catch(() => undefined);
    });
  }, [adapter, stopSubscription]);

  const openSession = useCallback(async (mode: 'load' | 'link') => {
    setLoading(true);
    setLoadError('');
    try {
      const session = mode === 'link'
        ? await adapter.linkGuestThreadToUser()
        : await adapter.loadOrCreateThread();
      applySession(session);
    } catch (error) {
      setThread(null);
      setMessages([]);
      setLoadError(error instanceof Error && error.message ? error.message : 'تعذّر فتح محادثة الدعم.');
    } finally {
      setLoading(false);
    }
  }, [adapter, applySession]);

  // الجلسة: أول تحميل + الاستماع لأحداث المصادقة (دخول/خروج/تبديل حساب).
  useEffect(() => {
    let cancelled = false;
    const handleIdentity = async (userId: string | null, options: { event?: string } = {}) => {
      if (cancelled) return;
      const previous = currentUserIdRef.current;
      if (previous !== undefined && previous === userId) return;
      currentUserIdRef.current = userId;
      stopSubscription();
      setThread(null);
      setMessages([]);
      setSendError('');
      setViewerUrl(null);
      if (userId === null && previous && previous !== null) {
        try {
          await adapter.closeGuestSession();
        } catch {
          // إبطال الرمز من الخادم؛ فشل الشبكة لا يمنع إعادة فتح جلسة زائر جديدة.
        }
      }
      if (cancelled) return;
      if (options.event === 'SIGNED_IN' && userId) {
        await openSession('link');
      } else {
        await openSession('load');
      }
    };

    void adapter.loadOrCreateThread().then((session) => {
      if (cancelled) return;
      const uid = session.actor.kind === 'account' ? session.actor.userId ?? null : null;
      currentUserIdRef.current = uid;
      applySession(session);
      setLoading(false);
    }).catch((error) => {
      if (cancelled) return;
      currentUserIdRef.current = null;
      setLoading(false);
      setLoadError(error instanceof Error && error.message ? error.message : 'تعذّر فتح محادثة الدعم.');
    });

    // الاستماع لأحداث المصادقة عبر supabase (دون تغيير useAppSession).
    let unsubscribeAuth: (() => void) | null = null;
    void import('@/lib/supabase').then(({ supabase }) => {
      if (cancelled) return;
      const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
        if (cancelled) return;
        const nextUserId = nextSession?.user?.id ?? null;
        const previous = currentUserIdRef.current;
        if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return;
        if (previous !== undefined && previous === nextUserId) return;
        if (event === 'SIGNED_OUT') {
          void handleIdentity(null, { event });
          return;
        }
        void handleIdentity(nextUserId, { event });
      });
      unsubscribeAuth = () => data.subscription.unsubscribe();
    }).catch(() => undefined);

    return () => {
      cancelled = true;
      unsubscribeAuth?.();
      stopSubscription();
    };
  }, [adapter, applySession, openSession, stopSubscription]);

  // إلغاء صلاحية رابط المعاينة المؤقت عند تغييره أو مغادرة الشاشة.
  useEffect(() => () => {
    const current = pendingAttachmentRef.current;
    if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
  }, []);

  // التمرير التلقائي لآخر رسالة.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  // تمدد حقل الكتابة تلقائياً حتى 120px.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input]);

  // مفتاح idempotency جديد عند تغيير نص الرسالة أو المرفق (وليس أثناء الإرسال).
  useEffect(() => {
    if (!sending) idempotencyKeyRef.current = null;
  }, [input, pendingAttachment, sending]);

  const chooseFile = () => fileInputRef.current?.click();

  const onFileSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const validation = validateSupportFile({ name: file.name, type: file.type, size: file.size });
    if (!validation.ok) {
      setSendError(validation.error);
      return;
    }
    if (file.size > SUPPORT_MAX_FILE_BYTES) {
      setSendError('حجم الملف يتجاوز الحد الأقصى 5MB.');
      return;
    }
    setSendError('');
    const old = pendingAttachmentRef.current;
    if (old?.previewUrl) URL.revokeObjectURL(old.previewUrl);
    const previewUrl = isImageMime(validation.mimeType) ? URL.createObjectURL(file) : null;
    setPendingAttachment({ file, previewUrl, attachment: null });
  };

  const removePendingAttachment = () => {
    const current = pendingAttachmentRef.current;
    if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
    setPendingAttachment(null);
  };

  const appendMessage = useCallback((message: SupportMessage) => {
    setMessages((current) => (
      current.some((item) => item.id === message.id) ? current : [...current, message]
    ));
  }, []);

  const send = useCallback(async () => {
    const text = input.trim();
    const pending = pendingAttachmentRef.current;
    if (sending || !thread) return;
    if (!text && !pending) return;
    if (!idempotencyKeyRef.current) idempotencyKeyRef.current = newIdempotencyKey();
    setSending(true);
    setSendError('');
    setSendPulse(true);
    window.setTimeout(() => setSendPulse(false), 520);

    try {
      let attachment = pending?.attachment ?? null;
      if (pending && !attachment) {
        attachment = await adapter.uploadAttachment(thread.id, pending.file);
        setPendingAttachment((current) => (current ? { ...current, attachment } : current));
      }
      const result = await adapter.sendMessage({
        threadId: thread.id,
        body: text,
        idempotencyKey: idempotencyKeyRef.current,
        attachmentId: attachment?.id ?? null,
      });
      if (!result.duplicate) {
        appendMessage({
          ...result.message,
          senderType: 'user',
          attachment: result.message.attachment ?? attachment,
        });
      } else {
        const fresh = await adapter.loadMessages().catch(() => null);
        if (fresh) {
          setThread(fresh.thread);
          setMessages(fresh.messages);
        }
      }
      setInput('');
      removePendingAttachment();
      idempotencyKeyRef.current = null;
    } catch (error) {
      // لا يُفقد نص الرسالة ولا المرفق عند الفشل؛ تُعرض حالة خطأ وزر إعادة محاولة.
      setSendError(error instanceof Error && error.message ? error.message : 'تعذّر إرسال الرسالة.');
    } finally {
      setSending(false);
    }
  }, [adapter, appendMessage, input, sending, thread]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  const goBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
    } else {
      setLocation('/');
    }
  };

  const orderedMessages = useMemo(() => (
    [...messages].sort((a, b) => (
      (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)
        || a.id.localeCompare(b.id)
    ))
  ), [messages]);

  return (
    <div className="aani-support-chat" data-testid="support-chat-page" data-actor={actorKind}>
      <div className="aani-support-chat__shell">
        <header className="aani-support-chat__header">
          <button
            type="button"
            className="aani-support-chat__header-button"
            aria-label="رجوع"
            data-testid="support-chat-back"
            onClick={goBack}
          >
            <BackIcon />
          </button>
          <span className="aani-support-chat__header-spacer" aria-hidden="true" />
        </header>

        <div className="aani-support-chat__body" ref={bodyRef} data-testid="support-chat-messages">
          {loading ? (
            <div className="aani-support-chat__state" role="status">جارٍ فتح محادثة الدعم…</div>
          ) : loadError ? (
            <div className="aani-support-chat__state" role="alert">
              <p>{loadError}</p>
              <button
                type="button"
                className="aani-support-chat__state-button"
                onClick={() => { void openSession('load'); }}
              >
                إعادة المحاولة
              </button>
            </div>
          ) : orderedMessages.length === 0 ? (
            <div className="aani-support-chat__state">لا رسائل بعد.</div>
          ) : (
            orderedMessages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                adapter={adapter}
                onOpenImage={setViewerUrl}
              />
            ))
          )}
        </div>

        <div className="aani-support-chat__composer">
          {pendingAttachment ? (
            <div className="aani-support-chat__preview" data-testid="support-chat-attachment-preview">
              {pendingAttachment.previewUrl ? (
                <img src={pendingAttachment.previewUrl} alt="" />
              ) : (
                <span style={{ width: 44, height: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, background: '#e2e6e1', color: '#2f463b' }}>
                  <FileIcon />
                </span>
              )}
              <span className="aani-support-chat__preview-info">
                <span className="aani-support-chat__preview-name">{pendingAttachment.file.name}</span>
                <span className="aani-support-chat__attachment-size">{supportFileSizeLabel(pendingAttachment.file.size)}</span>
              </span>
              <button
                type="button"
                className="aani-support-chat__preview-remove"
                onClick={removePendingAttachment}
                disabled={sending}
              >
                إزالة
              </button>
            </div>
          ) : null}

          {sendError ? (
            <div className="aani-support-chat__error" role="alert" data-testid="support-chat-send-error">
              <span>{sendError}</span>
              <button type="button" onClick={() => { void send(); }} disabled={sending}>
                إعادة المحاولة
              </button>
            </div>
          ) : null}

          {sending ? (
            <div className="aani-support-chat__attachment-size" style={{ marginBottom: 6 }} role="status">
              جارٍ الإرسال…
            </div>
          ) : null}

          <div className="aani-support-chat__bar" data-testid="support-chat-composer" style={{ direction: 'ltr' }}>
            <button
              type="button"
              className="aani-support-chat__attach-button"
              aria-label="إرفاق صورة أو مستند"
              data-testid="support-chat-attach"
              onClick={chooseFile}
              disabled={sending || !thread}
            >
              <ClipIcon />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept={SUPPORT_ACCEPT_ATTRIBUTE}
              onChange={onFileSelected}
              data-testid="support-chat-file-input"
              style={{ display: 'none' }}
            />
            <textarea
              ref={inputRef}
              className="aani-support-chat__input"
              dir="rtl"
              rows={1}
              value={input}
              placeholder="اكتب رسالتك…"
              aria-label="نص الرسالة"
              data-testid="support-chat-input"
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onKeyDown}
              disabled={sending || !thread}
            />
            <button
              type="button"
              className={`aani-support-chat__send-button${sendPulse ? ' is-sending' : ''}`}
              aria-label="إرسال"
              data-testid="support-chat-send"
              onClick={() => { void send(); }}
              disabled={sending || !thread || (!input.trim() && !pendingAttachment)}
            >
              <SendPlaneIcon />
            </button>
          </div>
        </div>
      </div>

      {viewerUrl ? (
        <div
          className="aani-support-chat__viewer"
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الصورة"
          onClick={() => setViewerUrl(null)}
          data-testid="support-chat-image-viewer"
        >
          <img src={viewerUrl} alt="معاينة المرفق" onClick={(event) => event.stopPropagation()} />
          <button
            type="button"
            className="aani-support-chat__viewer-close"
            aria-label="إغلاق المعاينة"
            onClick={() => setViewerUrl(null)}
          >
            ✕
          </button>
        </div>
      ) : null}
    </div>
  );
}
