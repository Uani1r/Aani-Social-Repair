/**
 * شعار آني الرسمي — يُرسم من هندسة المصدر الوحيد public/branding/aani-logo.svg
 * (aaniBrandGeometry.ts مولَّد منه آلياً، فلا مسارات مكتوبة يدوياً هنا).
 *
 * الخلفية السوداء #000000 والرمز الأبيض #FFFFFF فقط، بلا تدرجات ولا ظلال.
 * مستطيل القطع الأسود الداخلي جزء من الرسم الرسمي (يقصّ الطرف العلوي للعمود
 * الأوسط السفلي ليكون مسطحاً)، فيُبقى كما هو في المصدر.
 */
import {
  AANI_LOGO_BACKGROUND,
  AANI_LOGO_CAP_PATH,
  AANI_LOGO_CUT_RECT,
  AANI_LOGO_MARK,
  AANI_LOGO_STROKE_PATH,
  AANI_LOGO_STROKE_WIDTH,
  AANI_LOGO_VIEWBOX,
} from './aaniBrandGeometry';

type AaniBrandLogoProps = {
  /** هل تُرسم الخلفية السوداء (#000000) خلف الرمز؟ */
  background?: boolean;
  className?: string;
  /** إطار قصّ اختياري في إحداثيات المصدر (512×512)؛ الافتراضي الإطار الكامل. */
  viewBox?: string;
};

import { useTranslation } from '@/i18n';

export default function AaniBrandLogo({ background = false, className, viewBox }: AaniBrandLogoProps) {
  const { t } = useTranslation();
  return (
    <svg
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox ?? AANI_LOGO_VIEWBOX}
      role="img"
      aria-label={t('ui.brandAria')}
    >
      {background && <rect width="512" height="512" fill={AANI_LOGO_BACKGROUND} />}
      <path
        d={AANI_LOGO_STROKE_PATH}
        fill="none"
        stroke={AANI_LOGO_MARK}
        strokeWidth={AANI_LOGO_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x={AANI_LOGO_CUT_RECT.x}
        y={AANI_LOGO_CUT_RECT.y}
        width={AANI_LOGO_CUT_RECT.width}
        height={AANI_LOGO_CUT_RECT.height}
        fill={AANI_LOGO_BACKGROUND}
      />
      <path d={AANI_LOGO_CAP_PATH} fill={AANI_LOGO_MARK} />
    </svg>
  );
}
