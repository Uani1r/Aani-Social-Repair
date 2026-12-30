import { useTranslation } from '@/i18n';
import { defaultSoundTitle, openSoundDetail, useExistingSound, type SoundTrimRange } from '@/lib/sounds';

export type PostAudioBadgeProps = {
  soundId?: string | null;
  title?: string | null;
  creatorName?: string | null;
  sourceVideoUrl?: string | null;
  previewUrl?: string | null;
  soundTrim?: SoundTrimRange | null;
  className?: string;
};

/**
 * شريط الصوت الموحد للمنشورات والريلز: Micro Badge ارتفاعه 20px تقريباً.
 * يبقى عنصراً عادياً في التدفق العمودي (خارج التثبيت والطبقات)، والجهة اليمنى
 * اسم الصوت وحده بلا موجة متحركة، والجهة اليسرى زر «♪ استخدام» فقط.
 * لا يُفرض عرض كامل كي لا يتجاوز العرض مع الهوامش الأفقية (mx-4) فتُقصّ جهة الزر.
 */
export default function PostAudioBadge({
  soundId,
  title,
  creatorName,
  sourceVideoUrl,
  previewUrl,
  soundTrim,
  className = '',
}: PostAudioBadgeProps) {
  const { t } = useTranslation();
  const safeSoundId = (soundId || '').trim();
  const safeTitle = (title || '').trim();
  const safeCreator = (creatorName || '').trim() || null;
  const label = safeTitle || (safeSoundId ? defaultSoundTitle(safeCreator) : (sourceVideoUrl ? t('posts.originalSound') : ''));
  if (!label && !safeSoundId) return null;

  const openDetail = () => {
    if (!safeSoundId) return;
    openSoundDetail({
      soundId: safeSoundId,
      title: label || defaultSoundTitle(safeCreator),
      creatorName: safeCreator,
      sourceVideoUrl: sourceVideoUrl || undefined,
    });
  };

  const useSound = () => {
    if (!safeSoundId) return;
    useExistingSound({
      soundId: safeSoundId,
      title: label || defaultSoundTitle(safeCreator),
      creatorName: safeCreator,
      sourceVideoUrl: sourceVideoUrl || null,
      previewUrl: previewUrl || null,
      soundTrim: soundTrim ?? null,
      source: 'post',
    });
  };

  return (
    <div
      dir="rtl"
      data-testid="post-audio-badge"
      data-audio-badge-layout="flow"
      aria-label={t('posts.audioBadgeAria')}
      className={`flex h-5 min-h-5 max-w-full min-w-0 items-center justify-between gap-1.5 ${className}`}
    >
      {safeSoundId ? (
        <button
          type="button"
          onClick={openDetail}
          title={label}
          className="min-w-0 flex-1 truncate text-right text-[11px] font-semibold leading-none text-white/90"
        >
          {label}
        </button>
      ) : (
        <span title={label} className="min-w-0 flex-1 truncate text-right text-[11px] font-semibold leading-none text-white/90">
          {label}
        </span>
      )}
      {safeSoundId ? (
        <button
          type="button"
          onClick={useSound}
          aria-label={t('posts.useSoundAria', { label })}
          data-testid="post-audio-use"
          className="inline-flex h-[18px] shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[#f1a17f] px-1.5 text-[10px] font-bold leading-none text-black transition hover:brightness-110"
        >
          {t('posts.useSound')}
        </button>
      ) : null}
    </div>
  );
}
