/**
 * أيقونة العملة الذهبية — المصدر الواحد لرمز العملة في واجهة وسم الشعبية.
 *
 * قرص ذهبي دائري بحافة ذهبية داكنة ولمعان أعلى اليسار وعلامة الدولار في
 * المركز، بدل إيموجي العملة الفضية 🪙. تُستخدم في رصيد المحفظة وبجوار سعر
 * كل هدية وفي ملخص الهدية المختارة وزر إرسال الهدية — رمز واحد في كل موضع،
 * ولا تغيّر أي حساب للرصيد أو الخصم (الحساب على الخادم).
 */

type GoldCoinProps = {
  /** الحجم بالبكسل (مربع). الافتراضي 16. */
  size?: number;
  className?: string;
};

import { useTranslation } from '@/i18n';

export default function GoldCoin({ size = 16, className = '' }: GoldCoinProps) {
  const { t } = useTranslation();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={`inline-block shrink-0 align-middle ${className}`.trim()}
      role="img"
      aria-label={t('ui.goldCoinAria')}
      data-testid="gold-coin"
      data-font-scale="off"
      focusable="false"
    >
      {/* الحافة الذهبية الداكنة */}
      <circle cx="12" cy="12" r="10" fill="#B7791F" />
      {/* وجه العملة الذهبي */}
      <circle cx="12" cy="11.7" r="9" fill="#FFD24A" />
      {/* الحافة الداخلية */}
      <circle cx="12" cy="11.7" r="6.8" fill="#F5B81C" stroke="#FFF2B0" strokeWidth="0.9" />
      {/* اللمعان أعلى اليسار */}
      <ellipse cx="9" cy="7.6" rx="3.1" ry="1.5" fill="#FFF6C4" opacity="0.8" />
      {/* علامة الدولار في المركز */}
      <text
        x="12"
        y="15.7"
        textAnchor="middle"
        fontSize="11"
        fontWeight="900"
        fontFamily="system-ui, -apple-system, sans-serif"
        fill="#7A4A00"
      >
        $
      </text>
    </svg>
  );
}
