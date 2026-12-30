import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AtSign, ChevronUp, Image as ImageIcon, Link2, Loader2, MapPin, Music2, Pause, Play, Search, Trash2, Video, X } from 'lucide-react';

import Avatar from './Avatar';
import UserIdentity from './UserIdentity';
import PostMetadataChips from './PostMetadataChips';
import PostVideoPreview from './PostVideoPreview';
import { ListSkeleton } from './Skeletons';
import EmptyState from './EmptyState';
import { useOverlayBack } from '@/hooks/useOverlayBack';
import { openSoundPicker, type PendingPostSound } from '@/lib/sounds';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { loadBlockedUserIds } from '@/lib/blockState';
import { cleanUsername, displayName, type PostDestination, type PostMetadataTag, type Profile, type VideoCropTransform, type VideoTrimRange } from '@/lib/types';
import { appendVideoTrimFragment, buildVideoMediaUrl } from '@/lib/videoMedia';
import { useTranslation } from '@/i18n';

type ComposerTagKind = PostMetadataTag['kind'];
type TagTool = ComposerTagKind | null;
type ComposerTag = PostMetadataTag & { id: string };

type MentionCandidate = {
  id: string;
  username: string;
  full_name: string;
  display_name?: string | null;
  avatar_url: string | null;
  is_verified?: boolean;
};

type CreatePostModalProps = {
  profile: Profile | null;
  userId: string;
  postText: string;
  selectedFiles: File[];
  fileType: 'image' | 'video' | null;
  filePreviews: { file: File; url: string }[];
  destination: PostDestination;
  onDestinationChange: (destination: PostDestination) => void;
  videoTrim: VideoTrimRange | null;
  videoCrop: VideoCropTransform | null;
  isSubmitting: boolean;
  createError: string;
  /** وسوم محفوظة مسبقاً (مثل إشارة اختيرت من شاشة معاينة الفيديو) */
  initialTags?: PostMetadataTag[];
  /** الصوت المختار من مكتبة أصوات التطبيق — يُربط بالمنشور عند النشر (sound_id/audio_url/audio_title + أوقات الاقتصاص) */
  pendingSound?: PendingPostSound | null;
  /** إزالة الصوت المختار من داخل نافذة النشر */
  onClearMusic?: () => void;
  /** اختيار صورة أو فيديو من داخل شاشة إنشاء المنشور مع بقاء الصوت المختار */
  onPickImage?: () => void;
  onPickVideo?: () => void;
  /** هل الوسائط الحالية خلفية تلقائية مولدة من الصوت؟ */
  autoSoundMedia?: boolean;
  /** استبدال الخلفية التلقائية بوسائط يدوية (فيديو/صورة) */
  onReplaceAutoMedia?: () => void;
  /** إزالة الخلفية التلقائية */
  onClearAutoMedia?: () => void;
  onPostTextChange: (text: string) => void;
  onRemoveFile: (index: number) => void;
  onPublish: (tags: PostMetadataTag[], destination: PostDestination) => void;
  onClose: () => void;
};

const composerDisplayName = (profile: Profile | null) => displayName(profile);

const mapsUrl = (query: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

export default function CreatePostModal({
  profile,
  userId,
  postText,
  selectedFiles,
  fileType,
  filePreviews,
  destination,
  onDestinationChange,
  videoTrim,
  videoCrop,
  isSubmitting,
  createError,
  initialTags,
  pendingSound,
  onClearMusic,
  onPickImage,
  onPickVideo,
  autoSoundMedia,
  onReplaceAutoMedia,
  onClearAutoMedia,
  onPostTextChange,
  onRemoveFile,
  onPublish,
  onClose,
}: CreatePostModalProps) {
  const { t } = useTranslation();
  const nextTagIdRef = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const soundAudioRef = useRef<HTMLAudioElement>(null);
  const [soundPlaying, setSoundPlaying] = useState(false);
  const soundBaseUrl = pendingSound ? (pendingSound.previewUrl || pendingSound.sourceVideoUrl || null) : null;
  const soundPreviewSrc = soundBaseUrl
    ? (pendingSound?.soundTrim && pendingSound.soundTrim.end > pendingSound.soundTrim.start
      ? appendVideoTrimFragment(soundBaseUrl, pendingSound.soundTrim)
      : soundBaseUrl)
    : null;
  const toggleSoundPreview = () => {
    const audio = soundAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      const played = audio.play();
      if (played) {
        void played.then(() => setSoundPlaying(true)).catch(() => setSoundPlaying(false));
      }
    } else {
      audio.pause();
      setSoundPlaying(false);
    }
  };
  const [tags, setTags] = useState<ComposerTag[]>(() =>
    (initialTags || []).map((tag, index) => ({ ...tag, id: `composer-tag-seeded-${index}` })),
  );

  // زر الرجوع (الهاتف/المتصفح) يغلق شاشة النشر دون مغادرة الصفحة
  useOverlayBack(true, onClose);

  // تمديد تلقائي لحقل الوصف مع سقف أقصى ثم تمرير داخلي
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
  }, [postText]);
  const [activeTool, setActiveTool] = useState<TagTool>(null);
  const [tagInput, setTagInput] = useState('');
  const [tagError, setTagError] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [mentionCandidates, setMentionCandidates] = useState<MentionCandidate[]>([]);

  const closeTagEditor = () => {
    setActiveTool(null);
    setTagInput('');
    setTagError('');
    setMentionCandidates([]);
    setMentionLoading(false);
  };

  const addTag = (tag: Omit<ComposerTag, 'id'>) => {
    const id = `composer-tag-${++nextTagIdRef.current}`;
    setTags(current => current.some(item => item.kind === tag.kind && item.href === tag.href)
      ? current
      : [...current, { ...tag, id }]);
    if (tag.kind === 'mention') {
      // أبقِ أداة الإشارة مفتوحة لاختيار أكثر من حساب قبل النشر
      setTagInput('');
      setMentionCandidates([]);
      setMentionLoading(false);
      setTagError('');
      return;
    }
    closeTagEditor();
  };

  const toggleTagEditor = (tool: ComposerTagKind) => {
    setTagError('');
    setTagInput('');
    setMentionCandidates([]);
    setActiveTool(current => current === tool ? null : tool);
  };

  useEffect(() => {
    if (activeTool !== 'mention') return;
    const term = tagInput.trim().replace(/^@+/, '').replace(/[%_(),]/g, ' ').trim();
    if (!term) {
      setMentionCandidates([]);
      setMentionLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      const loadCandidates = async () => {
        if (!supabaseConfigured) {
          setTagError(t('posts.mentionConnectionFailed'));
          setMentionCandidates([]);
          return;
        }

        setMentionLoading(true);
        setTagError('');
        try {
          const [usernameResult, nameResult] = await Promise.all([
            supabase.from('profiles')
              .select('id, username, full_name, display_name, avatar_url, gender, is_verified')
              .neq('id', userId)
              .ilike('username', `%${term}%`)
              .limit(8),
            supabase.from('profiles')
              .select('id, username, full_name, display_name, avatar_url, gender, is_verified')
              .neq('id', userId)
              .or(`full_name.ilike.%${term}%,display_name.ilike.%${term}%`)
              .limit(8),
          ]);

          if (cancelled) return;
          if (usernameResult.error && nameResult.error) {
            setTagError(t('posts.mentionLoadFailed'));
            setMentionCandidates([]);
            return;
          }

          const seen = new Set<string>();
          const blocked = await loadBlockedUserIds(userId);
          const candidates = [...(usernameResult.data || []), ...(nameResult.data || [])]
            .filter(person => person.id !== userId && !blocked.has(person.id) && !seen.has(person.id) && Boolean(seen.add(person.id)))
            .slice(0, 8) as MentionCandidate[];
          setMentionCandidates(candidates);
        } catch {
          if (!cancelled) {
            setTagError(t('posts.mentionLoadFailed'));
            setMentionCandidates([]);
          }
        } finally {
          if (!cancelled) setMentionLoading(false);
        }
      };

      void loadCandidates();
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTool, tagInput, userId]);

  const handleTagFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = tagInput.trim();
    if (!value) {
      setTagError(activeTool === 'location' ? t('posts.locationInputRequired') : t('posts.linkInputRequired'));
      return;
    }

    if (activeTool === 'location') {
      const href = mapsUrl(value);
      addTag({ kind: 'location', label: value, href });
      return;
    }

    if (activeTool === 'link') {
      try {
        const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(value);
        const parsed = new URL(hasScheme ? value : `https://${value}`);
        if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
          throw new Error('Invalid URL');
        }
        addTag({ kind: 'link', label: parsed.hostname, href: parsed.href });
      } catch {
        setTagError(t('posts.invalidLink'));
      }
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setTagError(t('posts.locationUnavailable'));
      return;
    }

    setIsLocating(true);
    setTagError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const query = `${coords.latitude.toFixed(6)},${coords.longitude.toFixed(6)}`;
        const href = mapsUrl(query);
        addTag({ kind: 'location', label: t('posts.currentLocation'), href });
        setIsLocating(false);
      },
      () => {
        setIsLocating(false);
        setTagError(t('posts.locationDetectionFailed'));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const handlePublish = () => onPublish(
    tags.map(tag => ({
      kind: tag.kind,
      label: tag.label,
      href: tag.href,
      ...(tag.profileId ? { profileId: tag.profileId } : {}),
      ...(tag.displayName ? { displayName: tag.displayName } : {}),
    })),
    destination,
  );

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={t('posts.closeCreatePost')}
        onClick={onClose}
        className="absolute inset-0 h-full w-full bg-black/65 backdrop-blur-[15px] animate-in fade-in-0 duration-200"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={t('posts.createPost')}
        dir="rtl"
        onClick={event => event.stopPropagation()}
        className="relative z-10 flex max-h-[94dvh] w-full max-w-[450px] flex-col gap-3 overflow-hidden rounded-[32px] border border-white/10 bg-[#1d1b21]/95 text-white shadow-[0_24px_90px_rgba(0,0,0,0.55)] backdrop-blur-2xl animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-4 duration-300"
      >
        <div className="flex items-center justify-between px-6 pt-5">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar profile={profile} extraLarge />
            <UserIdentity
              name={composerDisplayName(profile)}
              username={cleanUsername(profile?.username) || null}
              verified={(profile as { is_verified?: boolean } | null | undefined)?.is_verified === true}
              nameClassName="text-base font-bold text-white"
              usernameClassName="text-sm text-zinc-400"
            />
          </div>
          <button
            type="button"
            aria-label={t('posts.closeCreatePost')}
            onClick={onClose}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/[0.08] text-white transition hover:bg-white/[0.14]"
          >
            <X size={20} />
          </button>
        </div>

        {filePreviews.length > 0 && fileType && (
          <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
            <div className="flex h-full w-full snap-x snap-mandatory overflow-x-auto no-scrollbar">
              {filePreviews.map((preview, index) => (
                <div key={preview.url} className="relative h-full w-full shrink-0 snap-center">
                  {fileType === 'image' ? (
                    <img src={preview.url} alt={t('posts.selectedImagePreview')} className="h-full w-full object-cover" />
                  ) : (
                    <PostVideoPreview
                      src={buildVideoMediaUrl(preview.url, videoTrim, videoCrop)}
                      muted={Boolean(pendingSound)}
                      autoPlay
                      loop
                      controls={false}
                      className="h-full w-full object-cover"
                    />
                  )}
                  <button
                    type="button"
                    aria-label={t('posts.removeSelectedFile')}
                    onClick={() => onRemoveFile(index)}
                    className="absolute left-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white backdrop-blur transition hover:bg-black/85"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
            {filePreviews.length > 1 && (
              <span
                className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur"
                dir="ltr"
              >
                {filePreviews.length} {fileType === 'image' ? t('posts.imageCountLabel') : t('posts.videoCountLabel')}
              </span>
            )}
          </div>
        )}

        <div className="px-6">
          <textarea
            ref={textareaRef}
            value={postText}
            onChange={event => onPostTextChange(event.target.value)}
            maxLength={2000}
            placeholder={t('posts.postDescriptionPlaceholder')}
            aria-label={t('posts.postDescriptionLabel')}
            className="max-h-[120px] min-h-[60px] mb-3 w-full resize-none overflow-y-auto rounded-xl border border-white/10 bg-[#2a2a35] p-3 text-right text-[15px] leading-[1.8] text-white outline-none transition-colors placeholder:text-gray-400 focus:border-pink-400/50"
            rows={2}
          />
        </div>

        {/* اختيار نوع المنشور مع بقاء الصوت المختار مرفقاً */}
        {(onPickImage || onPickVideo) && (
          <div className="mx-6 flex items-center gap-2" role="group" aria-label={t('posts.postType')}>
            <button
              type="button"
              aria-label={t('posts.selectPostImage')}
              onClick={() => onPickImage?.()}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${fileType === 'image' ? 'border-pink-400/60 bg-pink-500/15 text-white' : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/[0.08]'}`}
            >
              <ImageIcon size={15} />
              {t('posts.image')}
            </button>
            <button
              type="button"
              aria-label={t('posts.selectPostVideo')}
              onClick={() => onPickVideo?.()}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${fileType === 'video' ? 'border-pink-400/60 bg-pink-500/15 text-white' : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/[0.08]'}`}
            >
              <Video size={15} />
              {t('posts.video')}
            </button>
            <span className={`flex flex-1 items-center justify-center rounded-xl border px-3 py-2 text-xs font-semibold ${selectedFiles.length === 0 ? 'border-pink-400/60 bg-pink-500/15 text-white' : 'border-white/10 bg-white/[0.04] text-white/60'}`}>
              {t('posts.textPostType')}
            </span>
          </div>
        )}

        <section className="mx-6 rounded-2xl border border-white/10 bg-white/[0.04] p-2.5" aria-label={t('posts.postDestination')}>
          <p className="mb-1.5 text-right text-xs font-semibold text-white/70">{t('posts.postDestinationDescription')}</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={t('posts.postDestination')}>
            <button
              type="button"
              aria-pressed={destination === 'feed'}
              onClick={() => onDestinationChange('feed')}
              className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${destination === 'feed' ? 'border-pink-400/60 bg-pink-500/15 text-white' : 'border-white/10 bg-black/20 text-white/60 hover:bg-white/[0.06]'}`}
            >
              {t('posts.feedDestination')}
            </button>
            <button
              type="button"
              aria-pressed={destination === 'reels'}
              onClick={() => onDestinationChange('reels')}
              className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${destination === 'reels' ? 'border-pink-400/60 bg-pink-500/15 text-white' : 'border-white/10 bg-black/20 text-white/60 hover:bg-white/[0.06]'}`}
            >
              {t('posts.reelsDestination')}
            </button>
          </div>
          {destination === 'reels' && fileType === 'image' && (
            <p className="mt-1 text-right text-[10px] text-white/45">{t('posts.visualReelHint')}</p>
          )}
        </section>

        <PostMetadataChips
          tags={tags}
          className="mx-6"
          onRemove={index => setTags(current => current.filter((_, tagIndex) => tagIndex !== index))}
          onMentionClick={onClose}
        />

        {activeTool && (
          <div className="mx-6 rounded-2xl border border-white/10 bg-white/[0.06] p-3 backdrop-blur-xl">            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80">
                {activeTool === 'location' ? t('posts.addLocation') : activeTool === 'link' ? t('posts.addLink') : t('posts.mentionAccount')}
              </span>
              <button type="button" aria-label={t('posts.collapseTagTools')} onClick={closeTagEditor} className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white">
                <ChevronUp size={15} />
              </button>
            </div>

            {activeTool === 'mention' ? (
              <>
                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
                  <Search size={15} className="shrink-0 text-white/50" />
                  <input
                    type="search"
                    value={tagInput}
                    onChange={event => { setTagInput(event.target.value); setTagError(''); }}
                    placeholder={t('posts.searchByNameOrUsername')}
                    className="w-full bg-transparent text-sm text-white outline-none placeholder:text-white/40"
                  />
                </div>
                <div className="mt-2 max-h-36 overflow-y-auto">
                  {mentionLoading && (
                    <ListSkeleton count={2} compact className="py-1" />
                  )}
                  {!mentionLoading && mentionCandidates.map(person => (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => addTag({
                        kind: 'mention',
                        label: person.username,
                        href: `/profile/${person.id}`,
                        profileId: person.id,
                        displayName: displayName(person),
                      })}
                      className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-right transition hover:bg-white/10"
                    >
                      <Avatar profile={person} />
                      <UserIdentity
                        name={displayName(person)}
                        username={person.username}
                        verified={person.is_verified === true}
                        className="min-w-0 flex-1"
                        nameClassName="text-xs font-semibold text-white"
                        usernameClassName="text-[10px] text-white/50"
                      />
                    </button>
                  ))}
                  {!mentionLoading && tagInput.trim() && mentionCandidates.length === 0 && !tagError && (
                    <EmptyState />
                  )}
                </div>
              </>
            ) : (
              <form onSubmit={handleTagFormSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={tagInput}
                  onChange={event => { setTagInput(event.target.value); setTagError(''); }}
                  placeholder={activeTool === 'location' ? t('posts.placeNameOrAddress') : t('posts.linkPlaceholder')}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/40 focus:border-violet-300/40"
                />
                <button type="submit" className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-zinc-900 transition hover:bg-zinc-200">
                  {t('posts.add')}
                </button>
              </form>
            )}

            {activeTool === 'location' && (
              <button
                type="button"
                onClick={handleUseCurrentLocation}
                disabled={isLocating}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2 text-xs text-white/75 transition hover:bg-white/10 disabled:opacity-50"
              >
                {isLocating ? <Loader2 size={14} className="animate-spin" /> : <MapPin size={14} />}
                {isLocating ? t('posts.locating') : t('posts.useMyCurrentLocation')}
              </button>
            )}
            {tagError && <p role="alert" className="mt-2 text-xs text-rose-300">{tagError}</p>}
          </div>
        )}

        {/* الخلفية التلقائية المولدة من الصوت: انشرها فوراً أو استبدلها/أزلها */}
        {autoSoundMedia && selectedFiles.length > 0 && (
          <div className="mx-6 rounded-xl border border-amber-300/25 bg-amber-300/[0.07] px-3 py-2.5 text-xs text-amber-100">
            <div className="flex items-center gap-2">
              <Music2 size={14} className="shrink-0" />
              <span className="min-w-0 flex-1">{t('posts.autoSoundBackgroundHint')}</span>
            </div>
            <div className="mt-2 flex gap-2">
              {onReplaceAutoMedia && (
                <button
                  type="button"
                  onClick={onReplaceAutoMedia}
                  className="flex-1 rounded-lg bg-white/10 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-white/15"
                >
                  {t('posts.changeMedia')}
                </button>
              )}
              {onClearAutoMedia && (
                <button
                  type="button"
                  onClick={onClearAutoMedia}
                  className="flex-1 rounded-lg bg-white/[0.06] px-3 py-2 text-[11px] text-white/70 transition hover:bg-white/10"
                >
                  {t('posts.removeBackground')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* الصوت المختار من مكتبة أصوات التطبيق: يظهر مع صاحبه ومعاينته ويمكن إزالته أو تغييره */}
        {pendingSound && (
          <div className="mx-6 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white/80" data-testid="composer-pending-sound">
            <div className="flex items-center gap-2">
              <Music2 size={14} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate" data-testid="composer-pending-sound-title">{pendingSound.title}</span>
              {soundPreviewSrc && (
                <button
                  type="button"
                  aria-label={soundPlaying ? t('posts.stopSoundPreview') : t('posts.playSoundPreview')}
                  onClick={toggleSoundPreview}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/15"
                >
                  {soundPlaying ? <Pause size={13} /> : <Play size={13} />}
                </button>
              )}
              <button
                type="button"
                aria-label={t('posts.changeSound')}
                onClick={() => openSoundPicker()}
                className="shrink-0 rounded-full bg-white/10 px-2 py-1 text-[10px] font-semibold text-white/85 transition hover:bg-white/15"
              >
                {t('posts.change')}
              </button>
              {onClearMusic && (
                <button
                  type="button"
                  aria-label={t('posts.removeSound')}
                  onClick={onClearMusic}
                  className="shrink-0 rounded-full p-1 text-white/60 transition hover:bg-white/10 hover:text-white"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <p className="mt-1 min-w-0 truncate text-[10px] text-white/50" data-testid="composer-pending-sound-owner">
              {pendingSound.creatorName ? t('posts.soundOwner', { name: pendingSound.creatorName }) : t('posts.soundFromLibrary')}
            </p>
            {soundPreviewSrc && (
              <audio
                ref={soundAudioRef}
                src={soundPreviewSrc}
                loop
                preload="metadata"
                aria-hidden="true"
                className="hidden"
                data-testid="composer-pending-sound-audio"
                onEnded={() => setSoundPlaying(false)}
                onPause={() => setSoundPlaying(false)}
              />
            )}
          </div>
        )}

        <footer className="border-t border-white/10 px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={t('posts.addLocation')}
                title={t('posts.locationTitle')}
                onClick={() => toggleTagEditor('location')}
                className={`grid h-[52px] w-[52px] place-items-center rounded-full transition ${activeTool === 'location' ? 'bg-violet-500/25 text-violet-200' : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.12]'}`}
              >
                <MapPin size={22} />
              </button>
              <button
                type="button"
                aria-label={t('posts.addLink')}
                title={t('posts.linkTitle')}
                onClick={() => toggleTagEditor('link')}
                className={`grid h-[52px] w-[52px] place-items-center rounded-full transition ${activeTool === 'link' ? 'bg-violet-500/25 text-violet-200' : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.12]'}`}
              >
                <Link2 size={22} />
              </button>
              <button
                type="button"
                aria-label={t('posts.mentionPerson')}
                title={t('posts.mentionTitle')}
                onClick={() => toggleTagEditor('mention')}
                className={`grid h-[52px] w-[52px] place-items-center rounded-full transition ${activeTool === 'mention' ? 'bg-violet-500/25 text-violet-200' : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.12]'}`}
              >
                <AtSign size={22} />
              </button>
              <button
                type="button"
                aria-label={t('posts.selectSoundFromLibrary')}
                title={t('posts.musicTitle')}
                onClick={() => { setTagError(''); openSoundPicker(); }}
                className={`grid h-[52px] w-[52px] place-items-center rounded-full transition ${pendingSound ? 'bg-[#f1a17f]/25 text-[#f1a17f]' : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.12]'}`}
              >
                <Music2 size={22} />
              </button>
            </div>
            <button
              type="button"
              onClick={handlePublish}
              disabled={isSubmitting || (!postText.trim() && selectedFiles.length === 0 && tags.length === 0)}
              aria-busy={isSubmitting}
              className="inline-flex min-w-[120px] items-center justify-center gap-2 rounded-full bg-white px-8 py-3 text-base font-bold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
              {isSubmitting ? t('posts.publishing') : t('posts.publish')}
            </button>
          </div>
          {createError && <p role="alert" data-video-test-visible="true" className="mt-3 text-sm text-red-400">{createError}</p>}
        </footer>
      </section>
    </div>
  );
}
