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
  const { busy, result, run } = useAction();
  const [userId, setUserId] = useState('');
  return (
    <Card2 title="إدارة الحسابات والمستخدمين" permission="admin.users.manage">
      <p className="mb-3 text-sm text-zinc-400">عرض الحسابات وإدارتها. الحذف والتعطيل في القسم التالي.</p>
      <div className="space-y-3">
        <Field label="معرّف المستخدم (UUID)">
          <input className={inputCls} value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" dir="ltr" />
        </Field>
        <ResultLine result={result} />
        <p className="text-xs text-zinc-500">قائمة المستخدمين الكاملة تحتاج RPC قراءة مخصّصة — غير مفعّلة هنا.</p>
        <Button variant="outline" disabled={busy} onClick={() => void run(() => rpc.readAudit(5))}>فحص الصلاحية (قراءة تجريبية)</Button>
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
  const [confirm, setConfirm] = useState('');
  const canSuspend = panel.hasPermission('admin.users.suspend');
  const canDelete = panel.hasPermission('admin.users.delete');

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

        <div className="space-y-3 border-t border-[#2F3336] pt-4">
          <Field label="حذف نهائي — اكتب DELETE للتأكيد">
            <input className={inputCls} dir="ltr" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" />
          </Field>
          <p className="text-xs text-zinc-500">الحذف النهائي محمي: لا يمكن حذف الحسابات الإدارية الأساسية ولا الحذف الذاتي.</p>
          <Button variant="destructive" disabled={busy || !canDelete} onClick={() => void run(() => rpc.deleteUser({ userId, confirm }))}>
            حذف نهائي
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
          <Field label="مدة الترويج (ساعات — 0 = بلا انتهاء)">
            <input className={inputCls} dir="ltr" type="number" min={0} value={hours} onChange={(e) => setHours(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void run(() => rpc.recommendPost({ postId, reason, priority: Number(priority), durationHours: Number(hours) > 0 ? Number(hours) : null }))}>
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
  const [legalRef, setLegalRef] = useState('');
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState('24');
  const [grantId, setGrantId] = useState('');
  const [messages, setMessages] = useState<import('../types').AdminMessageReviewMessage[] | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  return (
    <Card2 title="مراجعة الرسائل المصرح بها" permission="admin.messages.review">
      <div className="space-y-3">
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-300">
          إجراء حساس: لا يُفتح أي محتوى دون مرجع بلاغ/طلب قانوني. يُسجَّل من اطّلع ومتى والسبب والرسائل المشمولة، ولا يُسجَّل نص الرسائل. لا يُعدّ هذا ضمان امتثال قانوني دون مراجعة مختصة.
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="معرّف الطرف الأول">
            <input className={inputCls} dir="ltr" value={userA} onChange={(e) => setUserA(e.target.value)} placeholder="user_a uuid" />
          </Field>
          <Field label="معرّف الطرف الثاني">
            <input className={inputCls} dir="ltr" value={userB} onChange={(e) => setUserB(e.target.value)} placeholder="user_b uuid" />
          </Field>
        </div>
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
              const r = await rpc.messageReviewOpen({ userA, userB, messageRef: null, legalRef, reason, durationHours: Number(hours) });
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
                    const r = await rpc.messageReviewFetch({ grantId });
                    if (r.ok) setMessages(r.data);
                    else { setMessages(null); setFetchError(r.error); }
                  })()
                }
              >
                جلب الرسائل (داخل المنحة فقط)
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => void run(() => rpc.messageReviewClose({ grantId }))}>
                إغلاق الوصول
              </Button>
            </div>
            {fetchError && <p className="text-sm text-red-400">فشل: {fetchError}</p>}
            {messages && (
              <div className="max-h-72 space-y-1 overflow-y-auto rounded-xl border border-[#2F3336] bg-[#191919] p-2 text-right text-xs">
                {messages.length === 0 ? (
                  <p className="text-zinc-500">لا رسائل.</p>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className="border-b border-[#2F3336] py-1 last:border-0">
                      <span className="text-zinc-500" dir="ltr">{new Date(m.created_at).toLocaleString('ar')} · {m.sender_id.slice(0, 8)}</span>
                      <p className="text-white">{m.content}</p>
                    </div>
                  ))
                )}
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
const DELEGABLE: Array<{ key: AdminPermissionKey; label: string }> = [
  { key: 'admin.users.manage', label: 'إدارة المستخدمين' },
  { key: 'admin.users.suspend', label: 'التعطيل والطعون' },
  { key: 'admin.users.delete', label: 'الحذف النهائي' },
  { key: 'admin.content.moderate', label: 'الإشراف على المحتوى' },
  { key: 'admin.posts.recommend', label: 'توصية المنشورات' },
  { key: 'admin.reports.review', label: 'البلاغات' },
  { key: 'admin.messages.review', label: 'مراجعة الرسائل' },
  { key: 'admin.system.diagnostics', label: 'فحص النظام' },
  { key: 'admin.audit.read', label: 'قراءة التدقيق' },
];

export function RolesSection(_props: SectionProps) {
  const { busy, result, run } = useAction();
  const [userId, setUserId] = useState('');
  const [perm, setPerm] = useState<AdminPermissionKey>('admin.users.manage');
  const [reason, setReason] = useState('');
  const [expires, setExpires] = useState('');
  return (
    <Card2 title="إدارة الأدوار والصلاحيات" permission="admin.roles.delegate">
      <div className="space-y-3">
        <div className="rounded-xl border border-[#2F3336] bg-[#191919] p-3 text-xs text-zinc-400">
          التفويض مضبوط: لا صلاحيات مالية، لا إدارة أدوار، لا منح لغير الحسابات الإدارية، لا منح الذات، ولا تجاوز حدّ المفوّض.
        </div>
        <Field label="معرّف المستخدم المستفيد">
          <input className={inputCls} dir="ltr" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="uuid" />
        </Field>
        <Field label="الصلاحية">
          <select className={inputCls} value={perm} onChange={(e) => setPerm(e.target.value as AdminPermissionKey)}>
            {DELEGABLE.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </Field>
        <Field label="سبب التفويض">
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب التفويض" />
        </Field>
        <Field label="تاريخ الانتهاء (اختياري)">
          <input className={inputCls} type="datetime-local" dir="ltr" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void run(() => rpc.grantPermission({ userId, permission: perm, reason, expiresAt: expires ? new Date(expires).toISOString() : null }))}>
            منح صلاحية
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void run(() => rpc.revokePermission({ userId, permission: perm, reason: reason || 'سحب تفويض' }))}>
            سحب صلاحية
          </Button>
        </div>
        <ResultLine result={result} />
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