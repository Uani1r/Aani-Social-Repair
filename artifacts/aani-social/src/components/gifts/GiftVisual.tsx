import BlueGemGiftAnimation from '@/components/gifts/BlueGemGiftAnimation';
import FlowerBouquetGiftAnimation from '@/components/gifts/FlowerBouquetGiftAnimation';
import TripleStarsGiftAnimation from '@/components/gifts/TripleStarsGiftAnimation';
import DoubleHeartsGiftAnimation from '@/components/gifts/DoubleHeartsGiftAnimation';
import GoldenCrownGiftAnimation from '@/components/gifts/GoldenCrownGiftAnimation';
import GoldenLionGiftAnimation from '@/components/gifts/GoldenLionGiftAnimation';
import { SignedImage } from '@/components/SignedMedia';
import { cn } from '@/lib/utils';

/**
 * تحديد رسم الهدية في مكان مركزي واحد لقائمة الهدايا وسجل الهدايا.
 *
 * - «باقة ورد» → FlowerBouquetGiftAnimation (Canvas التفاعلي).
 * - «الأسد الذهبي» → GoldenLionGiftAnimation (SVG الأصلي المتحرك).
 * - «التاج الذهبي» (المخزَّن باسم «تاج ذهبي») → GoldenCrownGiftAnimation (SVG المتحرك).
 * - بقية الهدايا → image_url عبر SignedImage الحالية.
 * - بلا صورة → الرمز الاحتياطي الحالي فقط.
 *
 * التطابق بالاسم المخزَّن في الهدية (لا بترتيب الكتالوج). الحاوية هنا للتخطيط
 * والتمركز فقط: شفافة، بلا خلفية أو حدود أو ظلال أو زوايا مستديرة.
 */
export const FLOWER_BOUQUET_GIFT_NAME = 'باقة ورد';
export const GOLDEN_LION_GIFT_NAME = 'الأسد الذهبي';
export const BLUE_GEM_GIFT_NAME = 'جوهرة';
export const GOLDEN_CROWN_GIFT_NAME = 'تاج ذهبي';
export const TRIPLE_STARS_GIFT_NAME = 'تاج';

export const isFlowerBouquetGiftName = (name?: string | null): boolean =>
  (name ?? '').trim() === FLOWER_BOUQUET_GIFT_NAME;

export const isGoldenLionGiftName = (name?: string | null): boolean =>
  (name ?? '').trim() === GOLDEN_LION_GIFT_NAME;

export const isGoldenCrownGiftName = (name?: string | null): boolean =>
  (name ?? '').trim() === GOLDEN_CROWN_GIFT_NAME;

export const isBlueGemGiftName = (name?: string | null): boolean =>
  (name ?? '').trim() === BLUE_GEM_GIFT_NAME;

export const isTripleStarsGiftName = (name?: string | null): boolean =>
  (name ?? '').trim() === TRIPLE_STARS_GIFT_NAME;

export const ROSE_GIFT_NAME = 'وردة';
export const HEART_GIFT_NAME = 'قلب';

export const isRoseGiftName = (name?: string | null): boolean =>
  (name ?? '').trim() === ROSE_GIFT_NAME;

export const isHeartGiftName = (name?: string | null): boolean =>
  (name ?? '').trim() === HEART_GIFT_NAME;

export const getGiftDisplayName = (name?: string | null): string =>
  isTripleStarsGiftName(name) ? 'النجوم' : (name ?? '');

export const isAnimatedGiftName = (name?: string | null): boolean =>
  isFlowerBouquetGiftName(name) || isGoldenLionGiftName(name) || isGoldenCrownGiftName(name);

export const isLargeCatalogGiftName = (name?: string | null): boolean =>
  isFlowerBouquetGiftName(name) || isGoldenCrownGiftName(name) || isBlueGemGiftName(name) || isGoldenLionGiftName(name);

/** رموز الهدايا الاحتياطية عند عدم توفر صورة من كتالوج قاعدة البيانات. */
export const giftEmoji = (name?: string | null): string => {
  const value = name ?? '';
  if (/باقة ورد/.test(value)) return '💐';
  if (/وردة/.test(value)) return '🌹';
  if (/قلب/.test(value)) return '❤️';
  if (/تاج/.test(value)) return '👑';
  if (/ماسة/.test(value)) return '💎';
  if (/أفعى/.test(value)) return '🐍';
  if (/صقر/.test(value)) return '🦅';
  return '🎁';
};

export type GiftVisualProps = {
  name?: string | null;
  imageUrl?: string | null;
  /**
   * catalog: داخل بطاقة الهدية (يملأ حاوية البطاقة).
   * history: داخل صف السجل مباشرة بلا مربع أو خلفية أو إطار.
   */
  variant?: 'catalog' | 'history';
  /** إيقاف الرسم عندما لا تكون النافذة نشطة (باقة ورد). */
  active?: boolean;
  /** تغيير القيمة يعيد تشغيل الظهور (باقة ورد عند الاختيار). */
  replayKey?: string | number;
};

export default function GiftVisual({
  name,
  imageUrl,
  variant = 'catalog',
  active = true,
  replayKey,
}: GiftVisualProps) {
  const history = variant === 'history';
  // حاوية تخطيط شفافة فقط — لا خلفية ولا حدود ولا ظل ولا زوايا مستديرة.
  const frameClass = history
    ? 'flex h-14 w-14 shrink-0 items-center justify-center bg-transparent'
    : 'flex h-full w-full items-center justify-center bg-transparent';

  if (isFlowerBouquetGiftName(name)) {
    return (
      <span className={frameClass} data-gift-visual="flower-bouquet">
        <FlowerBouquetGiftAnimation
          className="block h-full w-full"
          active={active}
          replayKey={replayKey}
        />
      </span>
    );
  }

  if (isGoldenLionGiftName(name)) {
    return (
      <span className={frameClass} data-gift-visual="golden-lion">
        <GoldenLionGiftAnimation className="h-full w-full" />
      </span>
    );
  }

  if (isGoldenCrownGiftName(name)) {
    return (
      <span className={frameClass} data-gift-visual="golden-crown">
        <GoldenCrownGiftAnimation className="h-full w-full" />
      </span>
    );
  }

  if (isBlueGemGiftName(name)) {
    return (
      <span className={frameClass} data-gift-visual="blue-gem">
        <BlueGemGiftAnimation className={history ? 'h-full w-full object-contain' : 'h-[72px] w-[72px] object-contain'} />
      </span>
    );
  }

  if (isHeartGiftName(name)) {
    return (
      <span className={frameClass} data-gift-visual="double-hearts">
        <DoubleHeartsGiftAnimation className={history ? 'h-full w-full object-contain' : 'block h-[70px] w-[78px] object-contain'} />
      </span>
    );
  }

  if (isTripleStarsGiftName(name)) {
    return (
      <span className={frameClass} data-gift-visual="triple-stars">
        <TripleStarsGiftAnimation className={history ? 'h-full w-full' : 'block h-[74px] w-[74px] object-contain'} />
      </span>
    );
  }

  if (imageUrl) {
    return (
      <span className={frameClass} data-gift-visual="image">
        <SignedImage
          src={imageUrl}
          className={history ? 'h-full w-full object-contain' : 'h-full w-full object-cover'}
          alt=""
        />
      </span>
    );
  }

  return (
    <span
      className={cn(
        frameClass,
        isRoseGiftName(name) && !history
          ? 'text-[56px] leading-none inline-block'
          : history
            ? 'text-2xl leading-none'
            : 'text-lg leading-none',
      )}
      data-gift-visual="fallback"
      aria-hidden="true"
    >
      {giftEmoji(name)}
    </span>
  );
}
