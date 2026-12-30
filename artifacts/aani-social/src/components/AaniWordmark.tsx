/**
 * شعار Ani الكامل (A ثم n ثم i) — للهيدر الرئيسي وشاشة الترحيب وحدهما.
 *
 * الرمز A من aaniBrandGeometry.ts المولَّد من public/branding/aani-logo.svg
 * (نفس مساره ونفس مستطيل القطع الأسود، يُقصّ عبر mask فتكون الخلفية شفافة).
 * حرفا n وi من aaniWordmarkGeometry.ts: مسارا SVG مخصّصان بسماكة الرمز نفسها
 * (32) وطرفين مستديرين، لا خط ولا نص. اللون #FFFFFF فقط.
 *
 * معرّف الـmask مُشتقّ من useId: فريد لكل نسخة من المكوّن، فيمكن عرض نسخة
 * الهيدر ونسخة شاشة الترحيب معاً بلا معرّف مكرر ولا ربط mask بالنسخة الخطأ.
 */
import { useId } from 'react';

import {
  AANI_LOGO_CAP_PATH,
  AANI_LOGO_CUT_RECT,
  AANI_LOGO_MARK,
  AANI_LOGO_STROKE_PATH,
  AANI_LOGO_STROKE_WIDTH,
} from '@/components/aaniBrandGeometry';
import {
  AANI_WORDMARK_A_REVERSE_PATH,
  AANI_WORDMARK_I_DOT,
  AANI_WORDMARK_I_STEM_PATH,
  AANI_WORDMARK_N_PATH,
  AANI_WORDMARK_VIEWBOX,
} from './branding/aaniWordmarkGeometry';

type AaniWordmarkProps = {
  className?: string;
  /** اسم الوصول (نص وصفي فقط — الرسم كله مسارات SVG). */
  title?: string;
  /** للحركة: رسم A معكوساً يبدأ من (256,272) بدل ظهوره كاملاً. */
  animation?: 'welcome';
  /** زخرفي (داخل شاشة الترحيب): يُخفى عن قارئات الشاشة فلا يُعلن مرتين. */
  decorative?: boolean;
};

const VIEWBOX_PARTS = AANI_WORDMARK_VIEWBOX.split(' ').map(Number);
const VIEWBOX_X = VIEWBOX_PARTS[0] ?? 0;
const VIEWBOX_Y = VIEWBOX_PARTS[1] ?? 0;
const VIEWBOX_WIDTH = VIEWBOX_PARTS[2] ?? 0;
const VIEWBOX_HEIGHT = VIEWBOX_PARTS[3] ?? 0;

import { useTranslation } from '@/i18n';

export default function AaniWordmark({
  className,
  title,
  animation,
  decorative = false,
}: AaniWordmarkProps) {
  const { t } = useTranslation();
  const resolvedTitle = title ?? t('ui.brandAria');
  // معرّف فريد لكل نسخة (ssr/hydration ثابت)، بلا رموز قد تربك url(#…) في SVG.
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const maskId = `aani-${animation === 'welcome' ? 'welcome' : 'wordmark'}-cut-${instanceId}`;
  return (
    <svg
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={AANI_WORDMARK_VIEWBOX}
      role={decorative ? 'presentation' : 'img'}
      aria-label={decorative ? undefined : resolvedTitle}
      aria-hidden={decorative ? true : undefined}
      data-aani-wordmark={animation === 'welcome' ? 'welcome' : 'header'}
    >
      <defs>
        {/* قصّ الطرف العلوي للعمود الأوسط السفلي من A (المستطيل الأسود في المصدر)
            يصير فراغاً شفافاً، فلا تظهر كتلة سوداء على خلفية الهيدر. */}
        <mask
          id={maskId}
          maskUnits="userSpaceOnUse"
          x={VIEWBOX_X}
          y={VIEWBOX_Y}
          width={VIEWBOX_WIDTH}
          height={VIEWBOX_HEIGHT}
        >
          <rect x={VIEWBOX_X} y={VIEWBOX_Y} width={VIEWBOX_WIDTH} height={VIEWBOX_HEIGHT} fill={AANI_LOGO_MARK} />
          <rect
            x={AANI_LOGO_CUT_RECT.x}
            y={AANI_LOGO_CUT_RECT.y}
            width={AANI_LOGO_CUT_RECT.width}
            height={AANI_LOGO_CUT_RECT.height}
            fill="#000000"
          />
        </mask>
      </defs>

      {/* A: الخط المرجعي من المصدر + القبعة، والقصّ من الـmask. */}
      <g mask={`url(#${maskId})`}>
        {animation === 'welcome' ? (
          <path
            className="aani-welcome-a"
            d={AANI_WORDMARK_A_REVERSE_PATH}
            pathLength={1}
            fill="none"
            stroke={AANI_LOGO_MARK}
            strokeWidth={AANI_LOGO_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <path
            d={AANI_LOGO_STROKE_PATH}
            fill="none"
            stroke={AANI_LOGO_MARK}
            strokeWidth={AANI_LOGO_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </g>
      <path
        className={animation === 'welcome' ? 'aani-welcome-cap' : undefined}
        d={AANI_LOGO_CAP_PATH}
        fill={AANI_LOGO_MARK}
      />

      {/* n ثم i: مساران مخصّصان بنفس سماكة A وطرفيه المستديرين. */}
      <path
        className={animation === 'welcome' ? 'aani-welcome-n' : undefined}
        d={AANI_WORDMARK_N_PATH}
        pathLength={animation === 'welcome' ? 1 : undefined}
        fill="none"
        stroke={AANI_LOGO_MARK}
        strokeWidth={AANI_LOGO_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        className={animation === 'welcome' ? 'aani-welcome-i-stem' : undefined}
        d={AANI_WORDMARK_I_STEM_PATH}
        pathLength={animation === 'welcome' ? 1 : undefined}
        fill="none"
        stroke={AANI_LOGO_MARK}
        strokeWidth={AANI_LOGO_STROKE_WIDTH}
        strokeLinecap="round"
      />
      <circle
        className={animation === 'welcome' ? 'aani-welcome-i-dot' : undefined}
        cx={AANI_WORDMARK_I_DOT.cx}
        cy={AANI_WORDMARK_I_DOT.cy}
        r={AANI_WORDMARK_I_DOT.r}
        fill={AANI_LOGO_MARK}
      />
    </svg>
  );
}
