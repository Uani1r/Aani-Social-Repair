/**
 * أقسام لوحة الإدارة التسعة.
 *
 * كل قسم يعرض الصلاحية الفعلية المطلوبة، وكل إجراء متصل بخدمة RPC خادمية
 * آمنة (fail-closed). لا نجاح وهمي: نتيجة كل عملية تُعرض كما أعادها الخادم.
 * الأقسام غير المكتملة تُعرض كـ«غير مفعّلة» ولا تدّعي نجاحاً.
 */

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { AdminPermissionKey, AdminRpcResult } from '../types';
import type { UseAdminPanelResult } from '../hooks/useAdminPanel';
import * as rpc from '../services/rpc';

type SectionProps = { panel: UseAdminPanelResult };

const inputCls =
  'w-full rounded-lg border border-[#2F3336] bg-[#191919] px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#1D9BF0]';
const labelCls = 'block space-y-1.5 text-sm';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className={labelCls}>
      <span className="text-zinc-300">{label}</span>
      {children}
    </label>
  );
}

function Card2({ title, permission, children }: { title: string; permission: AdminPermissionKey; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#2F3336] bg-[#111] p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-base font-bold text-white">{title}</h3>
        <Badge variant="secondary" className="shrink-0">{permission}</Badge>
      </div>
      {children}
    </section>
  );
}

function Disabled({ label }: { label: string }) {
  return (
    <div className="rounded-xl border border-dashed border-[#2F3336] p-3 text-sm text-zinc-400">
      {label} — غير مفعّلة في هذا الإصدار (لا توجد خدمة خادمية مكتملة بعد).
    </div>
  );
}

function ResultLine({ result }: { result: AdminRpcResult<unknown> | null }) {
  if (!result) return null;
  return result.ok ? (
    <p className="text-sm text-emerald-400">تم التنفيذ بنجاح.</p>
  ) : (
    <p className="text-sm text-red-400">فشل: {result.error}</p>
  );
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AdminRpcResult<unknown> | null>(null);
  const run = useCallback(async (fn: () => Promise<AdminRpcResult<unknown>>) => {
    setBusy(true);
    setResult(null);
    try {
      const r = await fn();
      setResult(r);
      if (r.ok) toast.success('تم التنفيذ');
      else toast.error(r.error);
    } catch (e) {
      const r: AdminRpcResult<unknown> = { ok: false, error: e instanceof Error ? e.message : String(e) };
      setResult(r);
      toast.error(r.error);
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, result, run };
}

// ————————————————————————————————————————————————
// 1) إدارة الحسابات والمستخدمين
// ————————————————————————————————————————————————
export function AccountsSection(_props: SectionProps) {
  return (
    <Card2 title="إدارة الحسابات والمستخدمين" permission="admin.users.manage">
      <p className="mb-3 text-sm text-zinc-400">عرض الحسابات وإدارتها. الحذف والتعطيل في القسم التالي.</p>
      <div className="space-y-3">
        <Disabled label="قائمة المستخدمين (تحتاج RPC قراءة آمنًا مقيّدًا بصفحات؛ لا توجد خدمة قراءة معتمدة بعد)" />
        <p className="text-xs text-zinc-500">لا تُعرض بيانات مصادقة أو بريد أو بيانات خاصة. لا يُستخدم سجل التدقيق بديلاً عن قائمة المستخدمين.</p>
      </div>
    </Card2>
  );
}

// ————————————————————————————————————————————————
// 2) التعطيل والحذف والطعون
// ————————————————————————————————————————————————
export function SuspensionSection({ panel }: SectionProps) {
  const { busy, result, run } = useAction();
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');
  const [endAt, setEndAt] = useState('');
  const [suspensionId, setSuspensionId] = useState('');
  const [suspensions, setSuspensions] = useState<import('../types').AdminSuspension[] | null>(null);
  const [appeals, setAppeals] = useState<import('../types').AdminAppeal[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const canSuspend = panel.hasPermission('admin.users.suspend');

  const loadLists = useCallback(async () => {
    setListError(null);
    const [s, a] = await Promise.all([rpc.listSuspensions(), rpc.listAppeals()]);
    if (s.ok) setSuspensions(s.data); else setListError(s.error);
    if (a.ok) setAppeals(a.data); else setListError((prev) => prev ?? a.error);
  }, []);

  const decide = useCallback(
    (appealId: string, decision: 'accepted' | 'rejected' | 'under_review') => {
      void run(() => rpc.reviewAppeal({ appealId, decision, note: decisionNote || null }));
    },
    [decisionNote, run],
  );

  return (
    <Card2 title="التعطيل والحذف والطعون" permission="admin.users.suspend">
      <div className="space-y-4">
        <div className="space-y-3">
          <Field label="تعطيل حساب — معرّف المستخدم">
            <input className={inputCls} dir="ltr" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="uuid" />
          </Field>
          <Field label="السبب">
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب التعطيل" />
          </Field>
          <Field label="تاريخ الانتهاء (اختياري — فارغ = دائم)">
            <input className={inputCls} type="datetime-local" dir="ltr" value={endAt} onChange={(e) => setEndAt(e.target.value)} />
          </Field>
          <Button disabled={busy || !canSuspend} onClick={() => void run(() => rpc.suspendUser({ userId, reason, endAt: endAt ? new Date(endAt).toISOString() : null }))}>
            تعطيل الحساب
          </Button>
        </div>

        <div className="space-y-3 border-t border-[#2F3336] pt-4">
          <Field label="إعادة تفعيل — معرّف التعطيل">
            <input className={inputCls} dir="ltr" value={suspensionId} onChange={(e) => setSuspensionId(e.target.value)} placeholder="suspension uuid" />
          </Field>
          <Button variant="outline" disabled={busy || !canSuspend} onClick={() => void run(() => rpc.reinstateUser({ suspensionId, reason: 'إعادة تفعيل إداري' }))}>
            إعادة تفعيل
          </Button>
        </div>

        <div className="space-y-2 border-t border-[#2F3336] pt-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-white">قائمة التعطيلات</h4>
            <Button variant="outline" disabled={busy} onClick={() => void loadLists()}>تحديث القوائم</Button>
          </div>
          {listError && <p className="text-sm text-red-400">فشل: {listError}</p>}
          {suspensions && (
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-[#2F3336] bg-[#191919] p-2 text-xs">
              {suspensions.length === 0 ? <p className="text-zinc-500">لا تعطيلات.</p> : suspensions.map((s) => (
                <div key={s.id} className="flex justify-between gap-2 border-b border-[#2F3336] py-1 last:border-0">
                  <span dir="ltr" className="text-zinc-500">{s.user_id.slice(0, 8)}</span>
                  <span className="text-white">{s.end_at ? `مؤقت حتى ${new Date(s.end_at).toLocaleString('ar')}` : 'دائم'}</span>
                  <span className="text-zinc-400">{s.state}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-[#2F3336] pt-4">
          <h4 className="text-sm font-bold text-white">الطعون</h4>
          <Field label="ملاحظة القرار (اختياري)">
            <input className={inputCls} value={decisionNote} onChange={(e) => setDecisionNote(e.target.value)} placeholder="سبب/ملاحظة القرار" />
          </Field>
          {appeals && (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {appeals.length === 0 ? <p className="text-xs text-zinc-500">لا طعون.</p> : appeals.map((a) => (
                <div key={a.id} className="rounded-xl border border-[#2F3336] bg-[#191919] p-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span dir="ltr" className="text-zinc-500">{a.id.slice(0, 8)}</span>
                    <span className="text-white">{a.status}</span>
                  </div>
                  <p className="mt-1 text-zinc-300">{a.reason}</p>
                  {a.notes && <p className="text-zinc-500">{a.notes}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button variant="outline" disabled={busy || !canSuspend} onClick={() => decide(a.id, 'accepted')}>قبول</Button>
                    <Button variant="outline" disabled={busy || !canSuspend} onClick={() => decide(a.id, 'rejected')}>رفض</Button>
                    <Button variant="outline" disabled={busy || !canSuspend} onClick={() => decide(a.id, 'under_review')}>قيد المراجعة</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-[#2F3336] pt-4">
          <p className="text-xs text-zinc-500">الحذف النهائي غير مفعّل: لا توجد سياسة احتفاظ/حذف معتمدة. لا يُحذف أي حساب أو بياناته.</p>
          <Button variant="destructive" disabled>
            حذف نهائي (معطّل)
          </Button>
        </div>

        <ResultLine result={result} />
      </div>
    </Card2>
  );
}

// ————————————————————————————————————————————————
// 3) إدارة المنشورات والقصص والتعليقات
// ————————————————————————————————————————————————
export function ContentSection(_props: SectionProps) {
  return (
    <Card2 title="إدارة المنشورات والقصص والتعليقات" permission="admin.content.moderate">
      <div className="space-y-3">
        <p className="text-sm text-zinc-400">حذف/إخفاء المحتوى المخالف من المنشورات والقصص والتعليقات.</p>
        <Disabled label="أداة الإشراف على المحتوى (RPC مخصّص)" />
      </div>
    </Card2>
  );
}

// ————————————————————————————————————————————————
// 4) توصية المنشورات وترويجها
// ————————————————————————————————————————————————
export function RecommendSection(_props: SectionProps) {
  const { busy, result, run } = useAction();
  const [postId, setPostId] = useState('');
  const [reason, setReason] = useState('');
  const [priority, setPriority] = useState('50');
  const [hours, setHours] = useState('24');
  return (
    <Card2 title="توصية المنشورات وترويجها" permission="admin.posts.recommend">
      <div className="space-y-3">
        <Field label="معرّف المنشور">
          <input className={inputCls} dir="ltr" value={postId} onChange={(e) => setPostId(e.target.value)} placeholder="post uuid" />
        </Field>
        <Field label="السبب">
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب التوصية" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="الأولوية (0..100)">
            <input className={inputCls} dir="ltr" type="number" min={0} max={100} value={priority} onChange={(e) => setPriority(e.target.value)} />
          </Field>
          <Field label="مدة الترويج (ساعات — إلزامية وموجبة)">
            <input className={inputCls} dir="ltr" type="number" min={1} value={hours} onChange={(e) => setHours(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !(Number(hours) > 0)} onClick={() => void run(() => rpc.recommendPost({ postId, reason, priority: Number(priority), durationHours: Number(hours) }))}>
            توصية / ترويج
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void run(() => rpc.unrecommendPost({ postId, reason: 'إلغاء التوصية' }))}>
            إلغاء التوصية
          </Button>
        </div>
        <ResultLine result={result} />
        <p className="text-xs text-zinc-500">الترويج إشارة ترتيب محددة المدة فقط — لا زيادة مصطنعة في المشاهدات/الإعجابات.</p>
      </div>
    </Card2>
  );
}

// ————————————————————————————————————————————————
// 5) البلاغات والمراجعة القانونية
// ————————————————————————————————————————————————
export function ReportsSection(_props: SectionProps) {
  return (
    <Card2 title="البلاغات والمراجعة القانونية" permission="admin.reports.review">
      <div className="space-y-3">
        <p className="text-sm text-zinc-400">مراجعة البلاغات الرسمية وربطها بالمراجعة القانونية.</p>
        <Disabled label="لوحة البلاغات (RPC مخصّص)" />
      </div>
    </Card2>
  );
}

// ————————————————————————————————————————————————
// 6) مراجعة الرسائل المصرح بها (حساسة)
// ————————————————————————————————————————————————
export function MessageReviewSection(_props: SectionProps) {
  const { busy, result, run } = useAction();
  const [userA, setUserA] = useState('');
  const [userB, setUserB] = useState('');
  const [messageRef, setMessageRef] = useState('');
  const [legalRef, setLegalRef] = useState('');
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState('24');
  const [grantId, setGrantId] = useState('');
  const [message, setMessage] = useState<import('../types').AdminMessageReviewMessage | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  return (
    <Card2 title="مراجعة الرسائل المصرح بها" permission="admin.messages.review">
      <div className="space-y-3">
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-300">
          إجراء حساس: لا يُفتح أي محتوى دون رسالة مرجعية حقيقية ومرجع بلاغ/طلب قانوني. النطاق = الرسالة المرجعية فقط. يُسجَّل من اطّلع ومتى والسبب، ولا يُسجَّل نص الرسائل. لا يُعدّ هذا ضمان امتثال قانوني دون مراجعة مختصة.
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="معرّف الطرف الأول">
            <input className={inputCls} dir="ltr" value={userA} onChange={(e) => setUserA(e.target.value)} placeholder="user_a uuid" />
          </Field>
          <Field label="معرّف الطرف الثاني">
            <input className={inputCls} dir="ltr" value={userB} onChange={(e) => setUserB(e.target.value)} placeholder="user_b uuid" />
          </Field>
        </div>
        <Field label="معرّف الرسالة المرجعية (إلزامي)">
          <input className={inputCls} dir="ltr" value={messageRef} onChange={(e) => setMessageRef(e.target.value)} placeholder="message uuid" />
        </Field>
        <Field label="مرجع البلاغ / الطلب القانوني (إلزامي)">
          <input className={inputCls} value={legalRef} onChange={(e) => setLegalRef(e.target.value)} placeholder="رقم البلاغ أو مرجع الطلب" />
        </Field>
        <Field label="سبب المراجعة">
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب الموثّق" />
        </Field>
        <Field label="مدة الوصول (ساعات، 1..72)">
          <input className={inputCls} dir="ltr" type="number" min={1} max={72} value={hours} onChange={(e) => setHours(e.target.value)} />
        </Field>
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const r = await rpc.messageReviewOpen({ userA, userB, messageRef, legalRef, reason, durationHours: Number(hours) });
              if (r.ok && r.data && typeof r.data === 'object' && 'grant_id' in r.data) {
                setGrantId(String((r.data as { grant_id: string }).grant_id));
              }
              return r;
            })
          }
        >
          فتح وصول مراجعة (محدّد المدة)
        </Button>
        <ResultLine result={result} />

        {grantId && (
          <div className="space-y-2 border-t border-[#2F3336] pt-3">
            <p className="text-xs text-zinc-500" dir="ltr">grant: {grantId}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void (async () => {
                    setFetchError(null);
                    setMessage(null);
                    const r = await rpc.messageReviewFetch({ grantId });
                    if (r.ok) {
                      if (r.data.ok) setMessage(r.data.message);
                      else setFetchError(r.data.reason);
                    } else {
                      setFetchError(r.error);
                    }
                  })()
                }
              >
                جلب الرسالة (داخل المنحة فقط)
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => void run(() => rpc.messageReviewClose({ grantId }))}>
                إغلاق الوصول
              </Button>
            </div>
            {fetchError && <p className="text-sm text-red-400">مرفوض: {fetchError}</p>}
            {message && (
              <div className="rounded-xl border border-[#2F3336] bg-[#191919] p-2 text-right text-xs">
                <span className="text-zinc-500" dir="ltr">{new Date(message.created_at).toLocaleString('ar')} · {message.sender_id.slice(0, 8)}</span>
                <p className="text-white">{message.content}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </Card2>
  );
}

// ————————————————————————————————————————————————
// 7) إدارة الأدوار والصلاحيات (تفويض)
// ————————————————————————————————————————————————
export function RolesSection(_props: SectionProps) {
  return (
    <Card2 title="إدارة الأدوار والصلاحيات" permission="admin.roles.delegate">
      <div className="space-y-3">
        <p className="text-sm text-zinc-400">
          لا يوجد نموذج تفويض حقيقي متوافق مع مصفوفة الحسابات المعتمدة (الحسابان الإداريان يملكان كل الصلاحيات الإدارية افتراضياً، ولا يُسمح بدور رابع أو صلاحيات مالية).
        </p>
        <Disabled label="التفويض (معطّل — لا تغيير فعلي للصلاحيات)" />
        <p className="text-xs text-zinc-500">لا يمكن منح صلاحيات مالية، ولا منح الذات، ولا تجاوز حدّ المفوّض، ولا تغيير الحسابات المحمية.</p>
      </div>
    </Card2>
  );
}

// ————————————————————————————————————————————————
// 8) أدوات فحص النظام والإشعارات
// ————————————————————————————————————————————————
export function DiagnosticsSection({ panel }: SectionProps) {
  const canDiag = panel.hasPermission('admin.system.diagnostics');
  return (
    <Card2 title="أدوات فحص النظام والإشعارات" permission="admin.system.diagnostics">
      <div className="space-y-3">
        <p className="text-sm text-zinc-400">
          أداة فحص مستقلة لنظام الإشعارات (اشتراكات، Push Tokens، Web Push، PWA، Outbox، أخطاء الإرسال). ملفاتها مستقلة ويمكن حذفها لاحقاً دون التأثير على التطبيق.
        </p>
        {canDiag ? (
          <a href="/admin/notification-diagnostics" className="inline-flex min-h-9 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
            فتح أداة فحص الإشعارات
          </a>
        ) : (
          <Disabled label="فحص الإشعارات" />
        )}
        <p className="text-xs text-zinc-500">لا تُعرض مفاتيح سرية. لا يُدّعى نجاح إرسال لمجرد إدخال مهمة إلى قائمة الانتظار.</p>
      </div>
    </Card2>
  );
}

// ————————————————————————————————————————————————
// 9) سجلات التدقيق
// ————————————————————————————————————————————————
export function AuditSection({ panel }: SectionProps) {
  const [entries, setEntries] = useState<import('../types').AdminAuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    const r = await rpc.readAudit(100);
    if (r.ok) setEntries(r.data);
    else { setEntries(null); setError(r.error); }
    setBusy(false);
  }, []);
  const canRead = panel.hasPermission('admin.audit.read');
  return (
    <Card2 title="سجلات التدقيق" permission="admin.audit.read">
      <div className="space-y-3">
        <Button variant="outline" disabled={busy || !canRead} onClick={() => void load()}>تحميل السجل</Button>
        {error && <p className="text-sm text-red-400">فشل: {error}</p>}
        {entries && (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="text-zinc-500">
                <tr><th className="p-2">الوقت</th><th className="p-2">الإجراء</th><th className="p-2">الهدف</th><th className="p-2">النتيجة</th><th className="p-2">السبب</th></tr>
              </thead>
              <tbody>
                {entries.length === 0 ? (
                  <tr><td colSpan={5} className="p-2 text-zinc-500">لا سجلات.</td></tr>
                ) : entries.map((e) => (
                  <tr key={e.id} className="border-t border-[#2F3336]">
                    <td className="p-2" dir="ltr">{new Date(e.created_at).toLocaleString('ar')}</td>
                    <td className="p-2">{e.action}{e.sensitive ? ' 🔒' : ''}</td>
                    <td className="p-2">{e.target_type}</td>
                    <td className="p-2">{e.result}</td>
                    <td className="p-2 text-zinc-400">{e.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-zinc-500">السجل للقراءة فقط — لا يمكن تعديله أو حذفه من الواجهة. مراجعة الرسائل أعلى حساسية.</p>
      </div>
    </Card2>
  );
}