// صفحة مشتريات آني عبر Qi: شاشة شراء العملات والإضافات وسجل الفواتير.
import { Link } from 'wouter';

import QiPurchasesScreen from '@/features/qi-payments/components/QiPurchasesScreen';
import { useTranslation } from '@/i18n';

export default function QiPurchasesPage() {
  const { t } = useTranslation();
  return (
    <div style={{ minHeight: '100dvh', backgroundColor: '#1a2b27', direction: 'rtl' }}>
      <div style={{ maxWidth: '560px', margin: '0 auto', padding: '12px 14px 0' }}>
        <Link
          href="/profile"
          style={{ color: '#d8dfdb', fontSize: '13px', fontWeight: 700, textDecoration: 'none' }}
        >
          {t('ui.backToProfile')}
        </Link>
      </div>
      <QiPurchasesScreen />
    </div>
  );
}
