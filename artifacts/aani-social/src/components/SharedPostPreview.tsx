import { useEffect, useState } from 'react';
import { Play, Repeat, SendHorizontal, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';
import { useLocation } from 'wouter';

import { supabase, supabaseConfigured } from '@/lib/supabase';
import { resolveMediaUrl } from '@/lib/mediaAccess';
import { postShareUrl } from '@/lib/interactions';
import { displayName, normalizePostMetadata, type PostMetadataTag, type Profile } from '@/lib/types';
import PostMetadataChips from '@/components/PostMetadataChips';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import PostImagePreview from '@/components/PostImagePreview';
import PostVideoPreview from '@/components/PostVideoPreview';
import { SignedImage } from '@/components/SignedMedia';
import { SkeletonBlock, SkeletonCircle, SkeletonLine } from '@/components/Skeletons';

type SharedPostInfo = {
  author: Profile | null;
  media: string;
  mediaUrls: string[];
  text: string;
  type: string;
  metadata: PostMetadataTag[];
};

// بيانات المعاينة تُحفظ مؤقتاً حتى لا تعود البطاقة لحالة التحميل عند إعادة
// فتح المحادثة، فتُعرض بأبعادها النهائية مباشرة من أول تركيب. مدة الصلاحية
// أقصر من هامش تجديد الروابط الموقّعة (5 دقائق) فلا يُعرض رابط منتهٍ من الكاش.
const sharedPostInfoCache = new Map<string, { info: SharedPostInfo; expiresAt: number }>();
const SHARED_POST_INFO_TTL_MS = 4 * 60 * 1000;

function readSharedPostInfoCache(postId: string): SharedPostInfo | null {
  const entry = sharedPostInfoCache.get(postId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sharedPostInfoCache.delete(postId);
    return null;
  }
  return entry.info;
}

function writeSharedPostInfoCache(postId: string, info: SharedPostInfo) {
  sharedPostInfoCache.set(postId, { info, expiresAt: Date.now() + SHARED_POST_INFO_TTL_MS });
}

export default function SharedPostPreview({
  content,
  postId,
  variant = 'message',
  onPreview,
}: {
  content?: string | null;
  postId?: string | null;
  variant?: 'message' | 'gallery' | 'preview';
  onPreview?: () => void;
}) {
  const match = (content || '').match(/^\[post:(\S+)\]([\s\S]*)$/);
  const resolvedId = postId || match?.[1] || '';
  const caption = (match?.[2] || '').trim();
  const cachedInfo = resolvedId ? readSharedPostInfoCache(resolvedId) : null;
  const [info, setInfo] = useState<SharedPostInfo | null>(cachedInfo);
  const [loading, setLoading] = useState(!cachedInfo);
  const [muted, setMuted] = useState(true);
  const [, navigateToPost] = useLocation();

  useEffect(() => {
    let active = true;

    if (!supabaseConfigured || !resolvedId) {
      setLoading(false);
      return () => { active = false; };
    }

    const cached = readSharedPostInfoCache(resolvedId);
    if (cached) {
      setInfo(cached);
      setLoading(false);
      return () => { active = false; };
    }

    setInfo(null);
    setLoading(true);

    void (async () => {
      try {
        const { data: p, error: postError } = await supabase
          .from('posts')
          .select('id, user_id, content, post_metadata, media_url, media_urls, type')
          .eq('id', resolvedId)
          .maybeSingle();

        if (!active) return;
        if (postError) throw postError;

        if (!p) {
          const notFound: SharedPostInfo = { author: null, media: '', mediaUrls: [], text: '', type: 'text', metadata: [] };
          writeSharedPostInfoCache(resolvedId, notFound);
          setInfo(notFound);
          return;
        }

        const { data: a, error: profileError } = await supabase
          .from('profiles')
          .select('id, username, full_name, display_name, avatar_url, gender, is_verified')
          .eq('id', p.user_id)
          .maybeSingle();

        if (!active) return;
        if (profileError) throw profileError;

        const raw = p as { media_urls?: string[] | null; media_url?: string | null; content?: string; type?: string; post_metadata?: unknown };
        const rawMediaUrls = (Array.isArray(raw.media_urls) ? raw.media_urls.filter((url): url is string => typeof url === 'string' && Boolean(url)) : []);
        if (!rawMediaUrls.length && raw.media_url) rawMediaUrls.push(raw.media_url);

        // التوقيع عند الجلب: كل ما يُعرض لاحقاً (فيديو/صورة/غلاف) رابط موقّع،
        // وفشل التوقيع يُسقط الوسيط بدل طلب الرابط العام.
        const mediaUrls = (await Promise.all(rawMediaUrls.map(url => resolveMediaUrl(url))))
          .filter((url): url is string => Boolean(url));

        if (!active) return;

        const nextInfo: SharedPostInfo = {
          author: (a || null) as Profile | null,
          media: mediaUrls[0] || '',
          mediaUrls,
          text: String(raw.content || ''),
          type: String(raw.type || 'text'),
          metadata: normalizePostMetadata(raw.post_metadata),
        };
        writeSharedPostInfoCache(resolvedId, nextInfo);
        setInfo(nextInfo);
      } catch {
        if (active) setInfo({ author: null, media: '', mediaUrls: [], text: '', type: 'text', metadata: [] });
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [resolvedId]);

  if (!resolvedId) return null;

  const shareLink = async () => {
    const url = postShareUrl(resolvedId);
    try {
      if (navigator.share) {
        await navigator.share({ title: 'منشور على آني', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success('تم نسخ رابط المنشور');
    } catch {
      /* ألغى المستخدم المشاركة */
    }
  };

  const isVideo = info?.type === 'reel';
  const isGalleryVideo = isVideo || info?.type === 'video';
  const openSharedPost = () => {
    navigateToPost(isVideo ? `/reels?openReel=${encodeURIComponent(resolvedId)}` : `/post/${resolvedId}`);
  };

  if (variant === 'gallery') {
    const hasMedia = Boolean(info?.media);
    return (
      <button
        type="button"
        className={`messages-shared-post-tile${loading ? ' is-loading' : ''}`}
        aria-label={isGalleryVideo ? 'معاينة ريل مشترك' : hasMedia ? 'معاينة منشور مصور' : 'معاينة منشور نصي'}
        onClick={onPreview}
      >
        {loading ? (
          <SkeletonBlock className="absolute inset-2 rounded-xl" />
        ) : hasMedia && isGalleryVideo ? (
          <video src={info?.media} muted playsInline preload="metadata" aria-hidden="true" />
        ) : hasMedia ? (
          <img src={info?.media} alt="معاينة منشور مشترك" loading="lazy" />
        ) : (
          <span className="messages-shared-post-tile-text">{info?.text || caption || 'منشور نصي على آني'}</span>
        )}
        {!loading && (
          <span className="messages-shared-post-tile-badge">
            {isGalleryVideo ? <Play size={13} fill="currentColor" /> : <Repeat size={13} />}
            <span>{isGalleryVideo ? 'ريل' : hasMedia ? 'منشور' : 'نص'}</span>
          </span>
        )}
      </button>
    );
  }

  if (variant === 'preview') {
    return (
      <article className="messages-shared-post-preview" dir="rtl">
        <header className="messages-shared-post-preview-header" data-name-row="true">
          {info?.author?.avatar_url ? (
            <SignedImage src={info.author.avatar_url} alt="" />
          ) : loading ? (
            <SkeletonCircle className="messages-shared-post-preview-avatar" />
          ) : (
            <span className="messages-shared-post-preview-avatar">{info?.author ? displayName(info.author).replace('@', '').charAt(0) : 'آ'}</span>
          )}
          {loading ? (
            <SkeletonLine width="w-24" className="h-3.5" />
          ) : (
            <div
              className={`${info?.author?.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0 flex-1`}
              data-name-row="true"
            >
              <FitSingleLineName
                text={info?.author ? displayName(info.author) : 'منشور على آني'}
                className={`min-w-0 max-w-full${info?.author?.is_verified === true ? ' user-identity-name' : ''}`}
                contentClassName="text-[14px] font-bold text-[#f5f5f5]"
                keepBadgeInline={info?.author?.is_verified === true}
              >
                {info?.author ? displayName(info.author) : 'منشور على آني'}
              </FitSingleLineName>
              {info?.author?.is_verified === true ? (
                <span className="user-identity-badge">
                  <VerifiedBadge />
                </span>
              ) : null}
            </div>
          )}
        </header>
        {loading ? (
          <div className="messages-shared-post-preview-copy" aria-hidden="true">
            <SkeletonLine width="w-5/6" className="h-2.5" />
            <SkeletonLine width="w-2/3" className="h-2.5 opacity-60" />
          </div>
        ) : !info ? (
          <div className="messages-shared-post-preview-copy">هذا المنشور لم يعد متاحاً.</div>
        ) : (
          <>
            {info.mediaUrls.length > 0 && (
              <div className="messages-shared-post-preview-media">
                {info.mediaUrls.map((url, index) => isGalleryVideo ? (
                  <video key={`${url}-${index}`} src={url} controls playsInline preload="metadata" aria-label="فيديو من المشاركة" />
                ) : (
                  <img key={`${url}-${index}`} src={url} alt="صورة من المشاركة" />
                ))}
              </div>
            )}
            <div className="messages-shared-post-preview-copy">
              {info.text && <p>{info.text}</p>}
              {caption && <p>{caption}</p>}
              <PostMetadataChips tags={info.metadata} />
              {!info.text && !caption && info.mediaUrls.length === 0 && <p>منشور نصي على آني</p>}
            </div>
          </>
        )}
      </article>
    );
  }

  // بطاقة الرسالة تحجز إطارها النهائي (العرض والنسبة والارتفاع) من أول رسم،
  // ثم تظهر الوسائط داخله عند وصول البيانات؛ لا تُخفى البطاقة أثناء التحميل
  // ولا يتغير مقاسها عند تحميل الصورة أو الفيديو أو ظهور النص.
  return (
    <div className="flex w-full items-center gap-2" dir="rtl">
      {/* صورة الناشر خارج الفقاعة يميناً، بمحاذاة وسط كرت الوسائط */}
      <span className="flex h-full shrink-0 items-center">
        {info?.author?.avatar_url ? (
          <SignedImage src={info.author.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" />
        ) : (
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-pink-500 to-violet-600 text-[10px] font-bold text-white">
            {info?.author ? displayName(info.author).replace('@', '').charAt(0) : 'آ'}
          </span>
        )}
      </span>

      {/* فقاعة الرسالة: إطار ثابت 3:4 يضم الوسائط (9:16 للريلز، ونسبة الصورة
          الأصلية عبر object-contain) وشريط النص المحجوز، بلا تغيّر في المقاس */}
      <div
        role="link"
        tabIndex={0}
        data-shared-post-card={resolvedId}
        data-shared-post-kind={loading ? 'pending' : isVideo ? 'reel' : info?.media ? 'post' : 'text'}
        data-shared-post-state={loading ? 'loading' : info ? 'ready' : 'unavailable'}
        onClick={openSharedPost}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openSharedPost();
          }
        }}
        className="relative w-[62%] max-w-[266px] min-w-0 shrink-0 cursor-pointer overflow-hidden rounded-2xl bg-zinc-900/75"
      >
        {/* حاجز ارتفاع بنسبة 3:4 (padding نسبة إلى العرض) بدل aspect-ratio:
            يحسم الارتفاع من العرض في WebKit أيضاً قبل تحميل أي وسيط. */}
        <span
          aria-hidden="true"
          className="block w-full"
          style={{ paddingTop: '133.3333%' }}
        />
        <div className="absolute inset-0 flex flex-col">
          <div className="relative min-h-0 w-full flex-1 overflow-hidden bg-black">
          {loading ? (
            <div
              data-shared-post-loading="true"
              className="h-full w-full animate-pulse bg-zinc-800/80"
            />
          ) : isVideo && info?.media ? (
            <PostVideoPreview
              src={info.media}
              muted={muted}
              autoPlay={false}
              loop={false}
              controls={false}
              className="absolute inset-0 h-full w-full object-contain"
            />
          ) : info?.media ? (
            <PostImagePreview src={info.media} alt="" className="h-full w-full object-contain" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-pink-600/25 to-violet-600/25 p-3">
              <p className="line-clamp-5 text-center text-[11px] leading-5 text-zinc-100">
                {info?.text || 'منشور على آني'}
              </p>
            </div>
          )}

          {/* شعار/أيقونة أعلى الزاوية */}
          <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-bold text-white backdrop-blur">
            <Repeat size={10} /> آني
          </span>

          {/* زر التشغيل في منتصف الوسائط */}
          {isVideo && !loading && (
            <span
              data-shared-post-play="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-black shadow-lg">
                <Play size={20} fill="currentColor" />
              </span>
            </span>
          )}

          {/* زر كتم الصوت أسفل اليسار (للريلز) */}
          {isVideo && !loading && (
            <button
              type="button"
              onClick={event => {
                event.preventDefault();
                event.stopPropagation();
                setMuted(current => !current);
              }}
              aria-label={muted ? 'إلغاء الكتم' : 'كتم الصوت'}
              className="absolute bottom-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition hover:bg-black/75"
            >
              {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
          )}
        </div>

        <div
          data-shared-post-caption="true"
          className="flex h-[76px] w-full shrink-0 flex-col justify-center overflow-hidden px-2 py-1.5"
        >
          {loading ? (
            caption ? (
              <p className="line-clamp-1 text-right text-[10px] text-zinc-500">{caption}</p>
            ) : (
              <span
                className="block h-2.5 w-1/2 animate-pulse rounded bg-zinc-800/70"
                aria-hidden="true"
              />
            )
          ) : (
            <>
              {info?.text && (
                <p className="line-clamp-2 text-right text-[11px] leading-4 text-zinc-300">{info.text}</p>
              )}
              {caption && (
                <p className="line-clamp-1 text-right text-[10px] text-zinc-500">{caption}</p>
              )}
              <PostMetadataChips tags={info?.metadata || []} className="gap-1" />
              {!info && (
                <p className="text-right text-[11px] text-zinc-400">هذا المنشور لم يعد متاحاً.</p>
              )}
            </>
          )}
          </div>
        </div>
      </div>

      {/* أيقونة المشاركة خارج الفقاعة على اليسار */}
      <button
        type="button"
        onClick={() => void shareLink()}
        aria-label="مشاركة المنشور"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-700 text-zinc-300 transition hover:border-pink-500/60 hover:text-white"
      >
        <SendHorizontal size={14} className="rotate-180" />
      </button>
    </div>
  );
}
