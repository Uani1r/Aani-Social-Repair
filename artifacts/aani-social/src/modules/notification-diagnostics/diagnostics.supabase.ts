import { supabase, supabaseConfigured } from '@/lib/supabase';
import { DIAGNOSTICS_RPC, DIAGNOSTICS_TABLES } from './diagnostics.config';
import { maskIdentifier, safeErrorMessage, truncateText } from './diagnostics.security';
import type {
  CronSnapshot,
  DeviceSnapshot,
  DeviceTokenRow,
  DiagnosticReport,
  OutboxSnapshot,
  OutboxTaskSummary,
  ReportStorage,
} from './diagnostics.types';

/**
 * قراءة النظام من جهة Supabase — بلا أي كتابة على جداول الإشعارات الأساسية.
 *
 * device_tokens: يُقرأ بجلسة المستخدم نفسه وسياسة RLS (صفوفه فقط) وبلا عمود
 * token إطلاقاً. notification_outbox وnotification_outbox_deliveries بلا أي
 * سياسة للمستخدم: تُقرأ عبر دالة الأداة الخادمية وحدها، وحين لا تكون منشورة
 * تُعلن الحالة UNSUPPORTED بصراحة، ولا يُفترض وجودها.
 */

export type AdminCheck = {
  admin: boolean;
  via: 'diagnostics' | 'founder' | null;
  detail: string;
};

/** صلاحية المسؤول تُحسم من الخادم فقط، وأي فشل يعني «غير مصرّح». */
export async function verifyDiagnosticAdmin(): Promise<AdminCheck> {
  if (!supabaseConfigured) {
    return { admin: false, via: null, detail: 'قاعدة البيانات غير مهيأة: تعذر التحقق من الصلاحية.' };
  }
  try {
    const own = await supabase.rpc(DIAGNOSTICS_RPC.adminOwn);
    if (!own.error) {
      const admin = own.data === true;
      return {
        admin,
        via: 'diagnostics',
        detail: admin ? 'الحساب في قائمة مسؤولي الأداة (تحقق خادمي).' : 'الحساب ليس في قائمة مسؤولي الأداة.',
      };
    }
    // تكامل اختياري مع فحص المؤسس القائم — قراءة فقط، ولا يُنشئ اعتماداً.
    const founder = await supabase.rpc(DIAGNOSTICS_RPC.founderFallback);
    if (!founder.error) {
      const admin = founder.data === true;
      return {
        admin,
        via: 'founder',
        detail: admin ? 'الحساب مؤسس (تحقق خادمي قائم).' : 'الحساب ليس مؤسساً ولا في قائمة مسؤولي الأداة.',
      };
    }
    return {
      admin: false,
      via: null,
      detail: `تعذر التحقق من الصلاحية: ${safeErrorMessage(own.error)}`,
    };
  } catch (error) {
    return { admin: false, via: null, detail: `تعذر التحقق من الصلاحية: ${safeErrorMessage(error)}` };
  }
}

/** هل الخطأ يعني «الجدول/الدالة غير موجودة» (أي الـSQL غير مطبّق)؟ */
export function isMissingObjectError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  if (['42P01', '42883', 'PGRST202', 'PGRST205', 'PGRST106'].includes(code)) return true;
  const text = `${typeof candidate.message === 'string' ? candidate.message : ''} ${typeof candidate.details === 'string' ? candidate.details : ''}`;
  return /does not exist|not find the (table|function)|schema cache/i.test(text);
}

/** صفوف أجهزة المستخدم الحالي — بلا عمود الرمز. */
export function readDeviceSnapshot(userId: string): Promise<DeviceSnapshot> {
  return (async (): Promise<DeviceSnapshot> => {
    const empty: DeviceSnapshot = {
      supported: false,
      detail: '',
      rows: [],
      activeCount: 0,
      duplicateInstallations: 0,
      currentInstallationRegistered: false,
    };
    if (!supabaseConfigured) return { ...empty, detail: 'قاعدة البيانات غير مهيأة.' };
    if (!userId) return { ...empty, detail: 'لا جلسة نشطة.' };
    try {
      const { data, error } = await supabase
        .from('device_tokens')
        .select('id,platform,provider,installation_id,device_name,last_seen_at,revoked_at,created_at')
        .eq('user_id', userId)
        .order('last_seen_at', { ascending: false })
        .limit(50);
      if (error) return { ...empty, detail: `تعذر قراءة device_tokens: ${safeErrorMessage(error)}` };
      const rawRows = Array.isArray(data) ? data : [];
      const rows: DeviceTokenRow[] = rawRows.map((raw: Record<string, unknown>) => ({
        id: typeof raw.id === 'string' ? raw.id : '',
        platform: typeof raw.platform === 'string' ? raw.platform : '',
        provider: typeof raw.provider === 'string' ? raw.provider : '',
        installationIdPrefix: maskIdentifier(raw.installation_id),
        deviceName: typeof raw.device_name === 'string' ? truncateText(raw.device_name, 60) : '',
        lastSeenAt: typeof raw.last_seen_at === 'string' ? raw.last_seen_at : null,
        revokedAt: typeof raw.revoked_at === 'string' ? raw.revoked_at : null,
        createdAt: typeof raw.created_at === 'string' ? raw.created_at : null,
      }));
      const active = rows.filter(row => !row.revokedAt);
      const seen = new Set<string>();
      let duplicates = 0;
      for (const row of active) {
        if (!row.installationIdPrefix) continue;
        if (seen.has(row.installationIdPrefix)) duplicates += 1;
        else seen.add(row.installationIdPrefix);
      }
      return {
        supported: true,
        detail: `قراءة ${rows.length} صفاً (${active.length} نشطاً) بصلاحية المستخدم نفسه.`,
        rows,
        activeCount: active.length,
        duplicateInstallations: duplicates,
        currentInstallationRegistered: false,
      };
    } catch (error) {
      return { ...empty, detail: `تعذر قراءة device_tokens: ${safeErrorMessage(error)}` };
    }
  })();
}

function toOutboxTask(raw: Record<string, unknown>): OutboxTaskSummary {
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    eventType: typeof raw.event_type === 'string' ? raw.event_type : '',
    status: typeof raw.status === 'string' ? raw.status : '',
    attempts: typeof raw.attempts === 'number' ? raw.attempts : 0,
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : null,
    availableAt: typeof raw.available_at === 'string' ? raw.available_at : null,
    sentAt: typeof raw.sent_at === 'string' ? raw.sent_at : null,
    lastError: typeof raw.last_error === 'string' ? truncateText(raw.last_error, 200) : '',
    deliveryCount: typeof raw.delivery_count === 'number' ? raw.delivery_count : 0,
    sentDeliveries: typeof raw.sent_deliveries === 'number' ? raw.sent_deliveries : 0,
  };
}

export function readCronSnapshot(): Promise<CronSnapshot> {
  return (async (): Promise<CronSnapshot> => {
    if (!supabaseConfigured) return { available: false, detail: 'قاعدة البيانات غير مهيأة.', lastRun: null };
    try {
      const { data, error } = await supabase.rpc(DIAGNOSTICS_RPC.cron);
      if (error) {
        return {
          available: false,
          detail: isMissingObjectError(error)
            ? 'دالة فحص الجدولة غير منشورة (ملف SQL الأداة لم يُطبَّق).'
            : `تعذر قراءة الجدولة: ${safeErrorMessage(error)}`,
          lastRun: null,
        };
      }
      const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      if (!row) return { available: false, detail: 'لا بيانات جدولة.', lastRun: null };
      const available = row.available === true;
      return {
        available,
        detail: typeof row.detail === 'string' ? truncateText(row.detail, 200) : 'لا تفصيل.',
        lastRun: typeof row.last_run === 'string' ? row.last_run : null,
      };
    } catch (error) {
      return { available: false, detail: `تعذر قراءة الجدولة: ${safeErrorMessage(error)}`, lastRun: null };
    }
  })();
}

/** إحصاء مهام الإرسال لمستخدم — عبر دالة الأداة الخادمية فقط. */
export function readOutboxSnapshot(userId: string): Promise<OutboxSnapshot> {
  return (async (): Promise<OutboxSnapshot> => {
    const cron = await readCronSnapshot();
    const empty: OutboxSnapshot = {
      supported: false,
      detail: 'قراءة notification_outbox تحتاج دالة أداة خادمية: الجدول بلا أي سياسة RLS للمستخدم.',
      counts: {},
      recent: [],
      cron,
    };
    if (!supabaseConfigured) return { ...empty, detail: 'قاعدة البيانات غير مهيأة.' };
    if (!userId) return { ...empty, detail: 'لا جلسة نشطة.' };
    try {
      const { data, error } = await supabase.rpc(DIAGNOSTICS_RPC.outbox, { p_user_id: userId });
      if (error) {
        return {
          ...empty,
          detail: isMissingObjectError(error)
            ? 'دالة قراءة Outbox غير منشورة (ملف SQL الأداة لم يُطبَّق): الحالات غير مقروءة من هنا.'
            : `تعذر قراءة notification_outbox: ${safeErrorMessage(error)}`,
        };
      }
      const payload = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      if (!payload) return { ...empty, detail: 'أعاد الخادم نتيجة فارغة لقراءة Outbox.' };
      const rawCounts = payload.counts;
      const counts: Record<string, number> = {};
      if (rawCounts && typeof rawCounts === 'object') {
        for (const [key, value] of Object.entries(rawCounts as Record<string, unknown>)) {
          if (typeof value === 'number') counts[key] = value;
        }
      }
      const rawRecent = Array.isArray(payload.recent) ? payload.recent : [];
      const recent = rawRecent
        .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
        .map(toOutboxTask);
      return {
        supported: true,
        detail: `قراءة ${recent.length} مهمة حديثة عبر دالة الأداة الخادمية.`,
        counts,
        recent,
        cron,
      };
    } catch (error) {
      return { ...empty, detail: `تعذر قراءة notification_outbox: ${safeErrorMessage(error)}` };
    }
  })();
}

/** هل الخطأ رفض صلاحية (RLS/منح) لا «الكائن غير موجود»؟ */
export function isPermissionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  if (code === '42501' || code === '403' || code === 'PGRST301') return true;
  const text = `${typeof candidate.message === 'string' ? candidate.message : ''} ${typeof candidate.details === 'string' ? candidate.details : ''}`;
  return /row-level security|permission denied|violates row-level|not authorized/i.test(text);
}

/**
 * صف تشغيل واحد كما يُخزَّن مركزياً — بلا أي سرّ.
 * `user_id` إلزامي: سياسات RLS في ملف الأداة تقارن `auth.uid() = user_id`،
 * وبدونه يُرفض الإدراج (أو يُرفض قراءته لاحقاً).
 */
export function buildRunInsertRow(report: DiagnosticReport, userId: string): Record<string, unknown> {
  return {
    id: report.id,
    user_id: userId,
    diagnostic_id: report.diagnosticId,
    verdict: report.verdict,
    duration_ms: report.durationMs,
    platform: report.platform.platform,
    report,
  };
}

/**
 * حفظ التقرير مركزياً — اختياري بالكامل.
 *
 * لا يوجد الجدول → الحفظ المحلي وحده. رفض الصلاحية يُذكر صراحة ولا يُخفى،
 * وغياب الجلسة يمنع الإدراج مسبقاً لأن RLS تتطلب user_id مطابقاً.
 */
export function persistReport(report: DiagnosticReport): Promise<{ stored: ReportStorage; detail: string }> {
  return (async (): Promise<{ stored: ReportStorage; detail: string }> => {
    if (!supabaseConfigured) return { stored: 'none', detail: 'قاعدة البيانات غير مهيأة: تقرير محلي فقط.' };

    let userId = '';
    try {
      const session = await supabase.auth.getUser();
      userId = session.data.user?.id ?? '';
      if (session.error) {
        return { stored: 'none', detail: `تعذر التحقق من الجلسة قبل الحفظ: ${safeErrorMessage(session.error)}` };
      }
    } catch (error) {
      return { stored: 'none', detail: `تعذر التحقق من الجلسة قبل الحفظ: ${safeErrorMessage(error)}` };
    }
    if (!userId) {
      return { stored: 'none', detail: 'لا جلسة موثقة: لا حفظ مركزي (سياسات RLS تتطلب معرّف المستخدم).' };
    }

    try {
      const { error } = await supabase.from(DIAGNOSTICS_TABLES.runs).insert(buildRunInsertRow(report, userId));
      if (error) {
        if (isMissingObjectError(error)) {
          return { stored: 'none', detail: 'جدول التقارير المركزي غير منشور (ملف SQL الأداة لم يُطبَّق): حفظ محلي فقط.' };
        }
        if (isPermissionError(error)) {
          return { stored: 'none', detail: `رفضت سياسة RLS حفظ التقرير لهذا الحساب: ${safeErrorMessage(error)}` };
        }
        return { stored: 'none', detail: `تعذر حفظ التقرير مركزياً: ${safeErrorMessage(error)}` };
      }
      return { stored: 'local', detail: 'حُفظ التقرير مركزياً ومحلياً.' };
    } catch (error) {
      return { stored: 'none', detail: `تعذر حفظ التقرير مركزياً: ${safeErrorMessage(error)}` };
    }
  })();
}
