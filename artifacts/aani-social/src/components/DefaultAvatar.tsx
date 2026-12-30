import { useId } from 'react';

type DefaultAvatarProps = {
  /** يُقبل للتوافق مع الواجهات القديمة — الأيقونة الموحدة واحدة للجميع */
  gender?: 'male' | 'female' | null;
  className?: string;
};

/**
 * الصورة الشخصية الافتراضية الموحدة (SVG واحد للتطبيق كله).
 * كل نسخة تمتلك معرفات clipPath مستقلة (useId) لتجنب تعارض المعرفات
 * عند ظهور عشرات النسخ في صفحة واحدة.
 */
import { useTranslation } from '@/i18n';

export function StandardUserAvatar({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  const instanceId = useId().replace(/:/g, '');
  const outerClipId = `${instanceId}-da-outer-clip`;
  const headClipId = `${instanceId}-da-head-clip`;
  const torsoClipId = `${instanceId}-da-torso-clip`;

  return (
    <svg
      viewBox="0 0 100 100"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={t('ui.defaultAvatarAria')}
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <clipPath id={outerClipId}>
          <circle cx="50" cy="50" r="50" />
        </clipPath>
        <clipPath id={headClipId}>
          <circle cx="50" cy="46" r="15.5" />
        </clipPath>
        <clipPath id={torsoClipId}>
          <path d="M 23.5 105 C 23.5 72, 34 65, 50 65 C 66 65, 76.5 72, 76.5 105 Z" />
        </clipPath>
      </defs>
      {/* Outer gray circle (no black border) */}
      <circle cx="50" cy="50" r="50" fill="#c1c1c5" />
      <g clipPath={`url(#${outerClipId})`}>
        {/* Shoulders / Torso arch extended to bottom edge */}
        <path d="M 23.5 105 C 23.5 72, 34 65, 50 65 C 66 65, 76.5 72, 76.5 105 Z" fill="#f2f2f4" />
        <path d="M 20 105 C 20 69, 32 63, 50 63 C 36 68, 30 76, 30 105 Z" fill="#9ea0a6" clipPath={`url(#${torsoClipId})`} />
        <path d="M 23.5 105 C 23.5 72, 34 65, 50 65 C 66 65, 76.5 72, 76.5 105" fill="none" stroke="#000000" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        {/* Head circle */}
        <circle cx="50" cy="46" r="15.5" fill="#f2f2f4" />
        <circle cx="44" cy="46" r="15.5" fill="#9ea0a6" clipPath={`url(#${headClipId})`} />
        <circle cx="54.5" cy="46" r="14.5" fill="#f2f2f4" clipPath={`url(#${headClipId})`} />
        <circle cx="50" cy="46" r="15.5" fill="none" stroke="#000000" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** أسماء متوافقة مع الواجهات القديمة — كلها ترسم الأيقونة الموحدة */
export const MaleDefaultAvatar = StandardUserAvatar;
export const FemaleDefaultAvatar = StandardUserAvatar;

export default function DefaultAvatar({ className = '' }: DefaultAvatarProps) {
  return <StandardUserAvatar className={className} />;
}
