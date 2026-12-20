/**
 * شعار آني — المصدر الوحيد: public/branding/aani-logo.svg
 *
 * الرسم هنا هو نفسه حرفياً (المساران الأبيضان) مع خلفية سوداء اختيارية.
 * يُستخدم في كل واجهات التطبيق (الهيدر، شاشات التحميل، الخطأ) فلا يُرسم الشعار
 * في أكثر من ملف ولا يعتمد أي ملف رسم قديم.
 */
type BrandMarkPathsProps = {
  /** هل تُرسم الخلفية السوداء (#000000) خلف الشعار؟ */
  background?: boolean;
  className?: string;
};

/** مسارا الشعار الرسمي — منقولان حرفياً من public/branding/aani-logo.svg. */
export const AANI_LOGO_PATHS = [
  'M 454 188 C 459 178, 471 178, 476 188 L 761 800 C 766 810, 759 818, 748 818 H 633 C 624 818, 616 813, 613 804 L 465 480 L 317 804 C 314 813, 306 818, 297 818 H 182 C 171 818, 164 810, 169 800 L 454 188 Z',
  'M 556 184 C 584 214, 615 244, 652 272 C 674 289, 672 321, 646 333 L 636 338 L 827 803 C 830 810, 825 818, 817 818 H 794 C 789 818, 786 815, 784 810 L 533 266 C 526 250, 526 232, 533 216 L 543 188 C 546 181, 552 180, 556 184 Z',
] as const;

export default function AaniBrandLogo({ background = false, className }: BrandMarkPathsProps) {
  return (
    <svg
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1000 1000"
      aria-hidden="true"
    >
      {background && <rect width="1000" height="1000" fill="#000000" />}
      <path d={AANI_LOGO_PATHS[0]} fill="#FFFFFF" />
      <path d={AANI_LOGO_PATHS[1]} fill="#FFFFFF" />
    </svg>
  );
}
