import { useEffect, useState, type ReactElement } from 'react';

import { isAdPrivacyOptionsRequired, showAdPrivacyOptions } from '@/lib/adRewards';
import { useTranslation } from '@/i18n';

/**
 * مدخل خيارات الخصوصية للإعلانات (UMP).
 *
 * - مستقل تماماً عن واجهة الشعبية والهدايا: لا يلمس أي منطق آخر.
 * - لا يظهر إلا عندما تعلن UMP أن خيارات الخصوصية مطلوبة
 *   (`privacyOptionsRequirementStatus === "required"`).
 * - لا يظهر على الويب أو بلا جسر AdMob أصلي.
 * - غير مُثبَّت في أي شاشة بعد: تركيبه يحتاج تعديل ملف واجهة مشترك
 *   (مثل SettingsModal) بموافقة منفصلة.
 */
export function AdPrivacyOptionsButton(): ReactElement | null {
  const { t } = useTranslation();
  const [required, setRequired] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void isAdPrivacyOptionsRequired().then((needed) => {
      if (active) setRequired(needed);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!required) return null;

  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await showAdPrivacyOptions();
        } finally {
          setBusy(false);
        }
      }}
      className="w-full rounded-lg border border-[#3A3A3E] bg-[#1A1A1E] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {t('ui.privacyOptions')}
    </button>
  );
}

export default AdPrivacyOptionsButton;
