import {
  AD_FAILURE_DIAGNOSTICS_ENABLED,
  formatAdFailureDiagnostic,
  type AdFailureDiagnostic,
} from '@/lib/ads/adFailureDiagnostics';

import { useTranslation } from '@/i18n';

export type AdFailureNoteProps = {
  diagnostic?: AdFailureDiagnostic | null;
};

/**
 * تشخيص مؤقت صغير لأخطاء Google AdMob — يظهر في Debug وحده.
 * لا يحمل سمة بطاقة إعلان ولا يكسر فحوص غياب البطاقة بعد الفشل.
 */
export default function AdFailureNote({ diagnostic }: AdFailureNoteProps) {
  const { t } = useTranslation();
  if (!AD_FAILURE_DIAGNOSTICS_ENABLED || !diagnostic) return null;
  return (
    <div
      data-ad-diagnostic="failure"
      role="status"
      className="mt-2 w-full rounded-lg border border-amber-400/40 bg-amber-950/40 px-3 py-2 text-[10px] leading-snug text-amber-100"
    >
      <p className="font-bold">{t('ui.failureDiagnosticDebug')}</p>
      <p className="mt-0.5 whitespace-pre-wrap break-words">
        {formatAdFailureDiagnostic(diagnostic)}
      </p>
    </div>
  );
}
