/**
 * الحالة الفارغة الموحدة لكل التطبيق: كلمة «لا يوجد» فقط في المنتصف.
 */
import { useTranslation } from '@/i18n';

export default function EmptyState({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t('ui.noContent')}
      dir="rtl"
      className={`flex flex-col items-center justify-center py-10 text-center ${className}`}
    >
      <span className="text-sm font-medium text-zinc-500">{t('ui.noContent')}</span>
    </div>
  );
}
