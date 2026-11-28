/**
 * شاشة المستخدم المعطّل + زر «تقديم طعن».
 *
 * تُعرض عند وجود تعطيل فعّال (يُحلّ خادمياً). لا تحذف بيانات المستخدم ولا
 * محادثاته؛ تعرض السبب والمدة والمسؤول، وتتيح تقديم طعن (سبب/ملاحظات)،
 * وتُظهر حالة الطعن. المرفقات مستقبلاً (حقل attachments في قاعدة البيانات).
 */

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { AdminMySuspension } from '../types';
import { submitAppeal } from '../services/rpc';

const inputCls =
  'w-full rounded-lg border border-[#2F3336] bg-[#191919] px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#1D9BF0]';

const APPEAL_STATUS_LABEL: Record<string, string> = {
  new: 'جديد',
  under_review: 'قيد المراجعة',
  accepted: 'مقبول',
  rejected: 'مرفوض',
};

export default function SuspensionScreen({
  data,
  onSubmitted,
  onSignOut,
}: {
  data: AdminMySuspension;
  onSubmitted: () => void;
  onSignOut: () => void;
}) {
  const suspension = data.suspension;
  const appeal = data.appeal;
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const pending = appeal && (appeal.status === 'new' || appeal.status === 'under_review');

  const submit = async () => {
    if (!suspension) return;
    setBusy(true);
    setError(null);
    const r = await submitAppeal({ suspensionId: suspension.id, reason, notes: notes || null });
    setBusy(false);
    if (r.ok) {
      toast.success('تم تقديم الطعن');
      setDone(true);
      onSubmitted();
    } else {
      setError(r.error);
      toast.error(r.error);
    }
  };

  return (
    <div dir="rtl" className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 p-6">
      <div className="rounded-2xl border border-red-500/30 bg-red-500/5 p-5">
        <h1 className="mb-2 text-lg font-bold text-red-300">تم تعطيل حسابك</h1>
        <p className="text-sm text-zinc-300">{suspension?.reason || 'لا يوجد سبب مسجّل.'}</p>
        <dl className="mt-3 space-y-1 text-xs text-zinc-400">
          <div className="flex justify-between gap-2">
            <dt>تاريخ البدء</dt>
            <dd dir="ltr">{suspension ? new Date(suspension.start_at).toLocaleString('ar') : '—'}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>نوع التعطيل</dt>
            <dd>{suspension?.end_at ? `مؤقت حتى ${new Date(suspension.end_at).toLocaleString('ar')}` : 'دائم'}</dd>
          </div>
          {suspension?.admin_username && (
            <div className="flex justify-between gap-2">
              <dt>الجهة المسؤولة</dt>
              <dd dir="ltr">{suspension.admin_username}</dd>
            </div>
          )}
        </dl>
        <p className="mt-3 text-xs text-zinc-500">لم تُحذف بياناتك أو محادثاتك. يمكنك تقديم طعن للمراجعة.</p>
      </div>

      {pending ? (
        <div className="rounded-2xl border border-[#2F3336] bg-[#111] p-5 text-sm text-zinc-300">
          حالة الطعن: <span className="font-semibold text-white">{APPEAL_STATUS_LABEL[appeal!.status] ?? appeal!.status}</span>
          <p className="mt-1 text-xs text-zinc-500">تم تقديم طلبك وهو قيد المراجعة.</p>
        </div>
      ) : appeal && (appeal.status === 'accepted' || appeal.status === 'rejected') ? (
        <div className="rounded-2xl border border-[#2F3336] bg-[#111] p-5 text-sm text-zinc-300">
          نتيجة الطعن: <span className="font-semibold text-white">{APPEAL_STATUS_LABEL[appeal.status]}</span>
          {appeal.review_note && <p className="mt-1 text-xs text-zinc-500">{appeal.review_note}</p>}
        </div>
      ) : done ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5 text-sm text-emerald-300">
          تم إرسال طعنك بنجاح. سيُراجع فريق الإدارة طلبك.
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl border border-[#2F3336] bg-[#111] p-5">
          <h2 className="text-sm font-bold text-white">تقديم طعن</h2>
          <label className="block space-y-1.5 text-sm">
            <span className="text-zinc-300">سبب الطعن</span>
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="اشرح سبب طلبك إعادة النظر" />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-zinc-300">ملاحظات (اختياري)</span>
            <textarea className={inputCls} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="تفاصيل إضافية (المرفقات مستقبلاً)" />
          </label>
          {error && <p className="text-sm text-red-400">فشل: {error}</p>}
          <Button disabled={busy || !reason.trim()} onClick={() => void submit()}>
            {busy ? 'جارٍ الإرسال…' : 'تقديم طعن'}
          </Button>
        </div>
      )}

      <button type="button" onClick={onSignOut} className="mx-auto text-sm text-zinc-500 underline">
        تسجيل الخروج
      </button>
    </div>
  );
}