/**
 * القسم 2 — الطعن.
 *
 * شاشة مستقلة: عدد الطعون المفتوحة من الخادم، بحث خادمي، قائمة بصفحات، ومحادثة
 * طعن واحدة بترتيب زمني. نص الطعن الأصلي من جدول الطعون، ورسائل المسؤول من
 * جدول المحادثة الجديد؛ الرد يُحفظ فعلاً ويُقرأ من الخادم بعد الحفظ (لا نجاح
 * محلي). القرار (قبول/رفض) يُستدعى من `aani_admin_review_appeal` القائمة،
 * والقبول يعيد التفعيل خادمياً ويُتحقّق من الحالة بعد القرار.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, FileText, ImageIcon, RefreshCw, Send } from 'lucide-react';
import type { AdminAppealAttachment } from '../../types';
import type { AdminAppealConversation, AdminAppealThread, AdminAppealThreadPage } from '../../console/types';
import {
  appealAttachmentActionLabel,
  appealAttachmentFileName,
  isImageAppealAttachmentFile,
} from '../../console/appealAttachmentDisplay';
import {
  CONSOLE_PAGE_SIZE,
  appealStatusLabel,
  describeSuspensionEnd,
  displayName,
  displayUsername,
  formatAdminDate,
  pageOffset,
} from '../../console/format';
import { consoleAppealConversation, consoleAppealReply, consoleAppealThreads } from '../../services/console';
import { fetchAppealAttachments, reviewAppeal } from '../../services/rpc';
import { appealAttachmentSignedUrl } from '../../services/appealAttachments';
import AppealImageViewer from './AppealImageViewer';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import {
  ConsoleAvatar,
  ConsoleButton,
  ConsoleInput,
  ConsoleModal,
  ConsoleTextarea,
  EmptyState,
  LoadingLine,
  Notice,
  Pagination,
  ResultLine,
  SearchField,
  StatusPill,
  useServerAction,
} from './ui';

const OPEN_STATUSES = new Set(['new', 'under_review']);

export default function AppealsSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminAppealThreadPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [openThread, setOpenThread] = useState<AdminAppealThread | null>(null);
  const [conversation, setConversation] = useState<AdminAppealConversation | null>(null);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [conversationError, setConversationError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [decisionNote, setDecisionNote] = useState('');
  // مرفقات الطعن (قد تكون أكثر من واحد): تُقرأ عبر RPC للمسؤول المخوّل، وتُعرض
  // برابط موقّع قصير الصلاحية — لا رابط عام ولا مجلد مستخدم آخر.
  const [attachments, setAttachments] = useState<AdminAppealAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  // مسار المرفق الذي يُجهَّز رابطه الآن (زرّه وحده معطّل، فلا نقر مزدوج).
  const [attachmentBusyPath, setAttachmentBusyPath] = useState<string | null>(null);
  // الصورة المفتوحة داخل التطبيق: رابط موقّع قصير لا يبقى بعد الإغلاق.
  const [imageViewer, setImageViewer] = useState<{ path: string; url: string } | null>(null);

  const action = useServerAction();

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await consoleAppealThreads(query, CONSOLE_PAGE_SIZE, pageOffset(page));
    if (result.ok) {
      setData(result.data as AdminAppealThreadPage);
    } else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadConversation = useCallback(async (appealId: string) => {
    setConversationLoading(true);
    setConversationError(null);
    const result = await consoleAppealConversation(appealId);
    if (result.ok) {
      setConversation(result.data);
    } else {
      setConversation(null);
      setConversationError(result.error);
    }
    setConversationLoading(false);
  }, []);

  const loadAttachments = useCallback(async (appealId: string) => {
    setAttachmentError(null);
    const result = await fetchAppealAttachments(appealId);
    if (result.ok) {
      setAttachments(result.data);
    } else {
      setAttachments([]);
      setAttachmentError(result.error);
    }
  }, []);

  /**
   * يفتح مرفق الطعن عبر رابط موقّع قصير الصلاحية (appealAttachmentSignedUrl):
   *   * صورة ⇒ نافذة عرض كبيرة **داخل التطبيق** (لا تبويب جديد ولا رابط ظاهر).
   *   * مستند (PDF/DOC/DOCX) ⇒ تبويب عرض بالرابط الموقّع نفسه، بلا عرضه في الصفحة.
   * ومسار المرفق وحده يُمرَّر للدالة؛ لا يُبنى رابط عام ولا يُغيَّر أي مسار.
   */
  const openAttachment = useCallback(async (attachment: AdminAppealAttachment) => {
    setAttachmentError(null);
    setAttachmentBusyPath(attachment.path);
    const result = await appealAttachmentSignedUrl(attachment.path);
    setAttachmentBusyPath(null);
    if (!result.ok) {
      setAttachmentError(result.error);
      return;
    }
    if (isImageAppealAttachmentFile(attachment)) {
      setImageViewer({ path: attachment.path, url: result.url });
      return;
    }
    // مستند: يُفتح في تبويب عرض بتوقيع قصير، ولا يُعرض الرابط نصاً في الصفحة.
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }, []);

  // يُعاد ضبط نتيجة الإجراء عند تغيير الطعن المفتوح، ويُقرأ المحادثة والمرفق
  // مرة واحدة لكل طعن (reset ثابت الهوية فلا يُعيد هذا الأثر نفسه).
  useEffect(() => {
    action.reset();
    if (!openThread) {
      setConversation(null);
      setConversationError(null);
      setAttachments([]);
      setAttachmentError(null);
      setAttachmentBusyPath(null);
      setImageViewer(null);
      setReply('');
      setDecisionNote('');
      return;
    }
    // طعن آخر: لا تبقى صورة الطعن السابق مفتوحة ولا حالة تجهيز قديمة.
    setAttachmentBusyPath(null);
    setImageViewer(null);
    void loadConversation(openThread.id);
    void loadAttachments(openThread.id);
  }, [action.reset, loadAttachments, loadConversation, openThread]);

  const openAppealCount = useMemo(
    () => (data?.rows ?? []).filter((row) => OPEN_STATUSES.has(row.status)).length,
    [data],
  );

  const sendReply = useCallback(async () => {
    if (!openThread) return;
    const body = reply.trim();
    if (!body) return;
    const ok = await action.run(
      () => consoleAppealReply(openThread.id, body),
      'تم حفظ الرد في محادثة الطعن وسُجّل في التدقيق.',
    );
    if (ok) {
      setReply('');
      await loadConversation(openThread.id);
      await load();
    }
  }, [action, load, loadConversation, openThread, reply]);

  const decide = useCallback(
    async (decision: 'accepted' | 'rejected') => {
      if (!openThread) return;
      const ok = await action.run(
        () =>
          reviewAppeal({
            appealId: openThread.id,
            decision,
            note: decisionNote.trim() || null,
          }),
        decision === 'accepted'
          ? 'تم قبول الطعن وإلغاء التعطيل (قرار خادمي مسجّل).'
          : 'تم رفض الطعن (قرار خادمي مسجّل).',
      );
      if (ok) {
        // القراءة بعد القرار تُثبت ما حُفظ فعلاً (الحالة والتعطيل) لا ما توقّعه العميل.
        await loadConversation(openThread.id);
        await load();
      }
    },
    [action, decisionNote, load, loadConversation, openThread],
  );

  const rows = data?.rows ?? [];
  const appealStatus = conversation?.appeal.status ?? openThread?.status ?? null;
  const isOpen = appealStatus ? OPEN_STATUSES.has(appealStatus) : false;

  return (
    <div className="aani-console-section">
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث باسم المستخدم أو الاسم الكامل"
        ariaLabel="بحث الطعون"
      />

      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          {data
            ? `${new Intl.NumberFormat('ar').format(data.total)} طعن — المفتوح في هذه الصفحة ${new Intl.NumberFormat('ar').format(openAppealCount)}`
            : 'جارٍ عدّ الطعون…'}
        </span>
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>

      {error ? <Notice tone="strong">تعذّر تحميل الطعون: {error}</Notice> : null}
      {loading && !data ? <LoadingLine text="جارٍ تحميل الطعون…" /> : null}

      {!loading && rows.length === 0 && !error ? (
        <EmptyState>لا طعون مطابقة. القرار والرسائل تُقرأ من قاعدة البيانات وحدها.</EmptyState>
      ) : null}

      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className="aani-console-row"
                data-testid="appeal-thread-row"
                data-name-row="true"
                onClick={() => setOpenThread(row)}
              >
                <ConsoleAvatar url={row.avatar_url} />
                <div className="aani-console-row__main">
                  <span className="aani-console-row__name">
                    <span
                      className={`${row.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                      data-name-row="true"
                    >
                      <FitSingleLineName
                        text={displayName(row.full_name, row.username)}
                        className={`min-w-0 max-w-full${row.is_verified === true ? ' user-identity-name' : ''}`}
                        contentClassName="aani-console-row__name-text text-right"
                        keepBadgeInline={row.is_verified === true}
                      >
                        {displayName(row.full_name, row.username)}
                      </FitSingleLineName>
                      {row.is_verified === true ? (
                        <span className="user-identity-badge">
                          <VerifiedBadge />
                        </span>
                      ) : null}
                    </span>
                    <FitSingleLineName
                      text={displayUsername(row.username)}
                      dir="ltr"
                      className="min-w-0 max-w-full"
                      contentClassName="aani-console-row__meta"
                    >
                      {displayUsername(row.username)}
                    </FitSingleLineName>
                  </span>
                  <span className="aani-console-row__meta">
                    سبب الحظر: {row.suspension_reason ?? 'غير مسجّل'} — {describeSuspensionEnd(row.suspension_end_at)}
                  </span>
                  <span className="aani-console-row__text">الطعن: {row.appeal_reason}</span>
                  {row.last_message ? (
                    <span className="aani-console-row__text">آخر رسالة: {row.last_message}</span>
                  ) : (
                    <span className="aani-console-row__meta">لا رسائل مسؤول بعد</span>
                  )}
                  <span className="aani-console-row__meta">
                    أُرسل في {formatAdminDate(row.created_at)} —{' '}
                    {new Intl.NumberFormat('ar').format(row.message_count)} رسالة
                  </span>
                </div>
                <StatusPill>{appealStatusLabel(row.status)}</StatusPill>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {(data?.total ?? 0) > CONSOLE_PAGE_SIZE ? (
        <Pagination page={page} total={data?.total ?? 0} loading={loading} onChange={setPage} />
      ) : null}

      <ConsoleModal
        open={openThread !== null}
        title={conversation ? (
          <FitSingleLineName
            text={displayName(conversation.user.fullName, conversation.user.username)}
            className="min-w-0 max-w-full"
            contentClassName="text-[16px] font-bold"
          >
            {displayName(conversation.user.fullName, conversation.user.username)}
          </FitSingleLineName>
        ) : 'محادثة الطعن'}
        onClose={() => setOpenThread(null)}
      >
        {conversationLoading ? <LoadingLine text="جارٍ قراءة المحادثة من الخادم…" /> : null}
        {conversationError ? (
          <Notice tone="strong">رفض الخادم فتح المحادثة: {conversationError}</Notice>
        ) : null}

        {conversation ? (
          <>
            <div className="aani-console-inline" data-name-row="true">
              <ConsoleAvatar url={conversation.user.avatarUrl} size={48} />
              <div className="aani-console-row__main">
                <FitSingleLineName
                  text={displayName(conversation.user.fullName, conversation.user.username)}
                  className="min-w-0 max-w-full"
                  contentClassName="aani-console-row__name-text"
                >
                  {displayName(conversation.user.fullName, conversation.user.username)}
                </FitSingleLineName>
                <span className="aani-console-row__meta">{displayUsername(conversation.user.username)}</span>
                <StatusPill>{appealStatusLabel(conversation.appeal.status)}</StatusPill>
              </div>
            </div>

            <div className="aani-console-chat">
              <div className="aani-console-bubble" data-testid="appeal-explanation">
                {conversation.appeal.reason}
                {conversation.appeal.notes ? `\n${conversation.appeal.notes}` : ''}
                <span className="aani-console-bubble__meta">
                  صاحب الطعن — {formatAdminDate(conversation.appeal.createdAt)}
                </span>
              </div>

              {/* مرفقات الطعن تحت شرح الطعن (السبب والملاحظات) مباشرة، لا أعلى
                  المحادثة: الصورة تُفتح داخل التطبيق بنافذة كبيرة، والمستند
                  بعرض تمرير بتوقيع قصير. لا رابط عام ولا مسار تخزين معروض. */}
              <div className="aani-console-attachments" data-testid="appeal-attachments">
                {attachments.length === 0 ? (
                  <span className="aani-console-attachments__empty">لا مرفق لهذا الطعن.</span>
                ) : (
                  attachments.map((attachment) => {
                    const label = appealAttachmentActionLabel(attachment);
                    const preparingAttachment = attachmentBusyPath === attachment.path;
                    return (
                      <ConsoleButton
                        key={attachment.path}
                        variant="ghost"
                        testId="appeal-attachment-open"
                        ariaLabel={`${label} — ${appealAttachmentFileName(attachment)}`}
                        disabled={preparingAttachment}
                        onClick={() => void openAttachment(attachment)}
                      >
                        {isImageAppealAttachmentFile(attachment) ? (
                          <ImageIcon size={16} aria-hidden="true" />
                        ) : (
                          <FileText size={16} aria-hidden="true" />
                        )}
                        {preparingAttachment ? 'جارٍ تجهيز العرض…' : label}
                      </ConsoleButton>
                    );
                  })
                )}
              </div>
              {attachmentError ? (
                <div data-testid="appeal-attachment-error">
                  <Notice tone="strong">تعذّر عرض المرفق: {attachmentError}</Notice>
                </div>
              ) : null}

              {conversation.messages.map((message) => (
                <div key={message.id} className="aani-console-bubble is-admin">
                  {message.body}
                  <span className="aani-console-bubble__meta">
                    {message.senderUsername ? `@${message.senderUsername}` : 'مسؤول'} —{' '}
                    {formatAdminDate(message.createdAt)}
                  </span>
                </div>
              ))}
            </div>

            {conversation.messages.length === 0 ? (
              <Notice>لا ردود من المسؤول بعد. الرد الأول يُحفظ في محادثة الطعن ويُسجّل في التدقيق.</Notice>
            ) : null}

            {isOpen ? (
              <div className="aani-console-composer">
                <ConsoleTextarea
                  value={reply}
                  onChange={setReply}
                  placeholder="رد المسؤول على الطعن"
                  ariaLabel="رد المسؤول"
                />
                <ConsoleButton
                  block
                  disabled={action.busy || reply.trim().length === 0}
                  onClick={() => void sendReply()}
                >
                  <Send size={16} aria-hidden="true" />
                  إرسال الرد وحفظه
                </ConsoleButton>
                <ConsoleInput
                  value={decisionNote}
                  onChange={setDecisionNote}
                  placeholder="ملاحظة القرار (إلزامية للرفض)"
                  ariaLabel="ملاحظة القرار"
                />
                <Notice>ملاحظة القرار إلزامية عند رفض الطعن، وتُعرض للمستخدم كسبب القرار.</Notice>
              </div>
            ) : (
              <Notice>
                الطعن محسوم ({appealStatusLabel(conversation.appeal.status)}): لا يُقبل قرار جديد. القرار
                محفوظ في قاعدة البيانات مع وقته وهوية المسؤول.
              </Notice>
            )}

            {action.message ? <ResultLine>{action.message}</ResultLine> : null}

            {/* أزرار القرار في نهاية محتوى مراجعة الطعن: واضحة وثابتة أدنى
                المحادثة، لا أعلى النافذة. الرفض يبقى مشروطاً بملاحظة مكتوبة،
                والقرار يُتحقق من نجاحه من الخادم ثم يُعاد الجلب. */}
            {isOpen ? (
              <div className="aani-console-decision" data-testid="appeal-decision-actions">
                <ConsoleButton
                  block
                  testId="appeal-accept"
                  disabled={action.busy}
                  onClick={() => void decide('accepted')}
                >
                  قبول وفك الحظر
                </ConsoleButton>
                <ConsoleButton
                  block
                  variant="secondary"
                  testId="appeal-reject"
                  disabled={action.busy || decisionNote.trim().length === 0}
                  onClick={() => void decide('rejected')}
                >
                  رفض الطعن
                </ConsoleButton>
              </div>
            ) : null}

            <Notice>
              الطعن يخص تعطيلاً واحداً. القبول يعيد التفعيل من الخادم، والرفض يُبقي التعطيل. كل قرار
              يُسجّل في سجل التدقيق مع هوية المسؤول ووقت القرار.
            </Notice>
          </>
        ) : null}
      </ConsoleModal>

      {/* عرض صورة المرفق: نافذة داخل التطبيق (بوابة إلى body) فوق نافذة
          الطعن، بلا تبويب جديد. تُغلق بزرها أو Escape أو النقر خارج الصورة. */}
      <AppealImageViewer
        open={imageViewer !== null}
        src={imageViewer?.url ?? null}
        onClose={() => setImageViewer(null)}
      />
    </div>
  );
}
