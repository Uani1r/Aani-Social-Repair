import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { MoreVertical, Trash2, X } from 'lucide-react';

import Avatar from '@/components/Avatar';
import DefaultAvatar from '@/components/DefaultAvatar';
import FitSingleLineName from '@/components/FitSingleLineName';
import UserIdentity from '@/components/UserIdentity';
import UsernamePopover from '@/components/UsernamePopover';
import { useMediaUrl } from '@/lib/mediaAccess';
import { cleanUsername, displayName, formatDate } from '@/lib/types';

import type { StoryViewerProps } from './types';

type StoryHeaderProps = Pick<
  StoryViewerProps,
  | 'currentStory'
  | 'originalStoryAuthor'
  | 'userId'
  | 'showUI'
  | 'showMenu'
  | 'onMenuChange'
  | 'onReportStory'
  | 'onDeleteStory'
  | 'canAdminDeleteStory'
  | 'onCloseViewer'
>;

/** قطر صورة الناشر في وضع إعادة المشاركة (بكسل). */
const MAIN_AVATAR_SIZE = 44;
/** حجم الصورة المتداخلة كنسبة من الصورة الرئيسية. */
const MINI_AVATAR_RATIO = 0.42;

/**
 * صورة داخل دائرة: تعرض الصورة إن وُجدت، وإلا — أو عند فشل تحميلها —
 * تعرض الأيقونة الرمادية الافتراضية. لا تبقى الدائرة فارغة أبداً.
 */
function AvatarFill({ src, alt = '' }: { src: string | null; alt?: string }) {
  const [failed, setFailed] = useState(false);
  // قد تكون صورة ImageKit محمية: تُوقَّع أولاً، ولا يُطلب الرابط العام أبداً.
  const resolved = useMediaUrl(src);

  if (!resolved || failed) {
    return <DefaultAvatar className="h-full w-full" />;
  }

  return (
    <img
      src={resolved}
      alt={alt}
      onError={() => setFailed(true)}
      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
    />
  );
}

export default function StoryHeader({
  currentStory,
  originalStoryAuthor,
  userId,
  showUI,
  showMenu,
  onMenuChange,
  onReportStory,
  onDeleteStory,
  canAdminDeleteStory = false,
  onCloseViewer,
}: StoryHeaderProps) {
  const [, navigate] = useLocation();
  // قصة معاد نشرها: صورة صاحب القصة الأصلية متداخلة أسفل صورة الناشر.
  // الدائرة الصغيرة تظهر دائماً في وضع إعادة المشاركة، حتى لو غاب avatar_url
  // أو تعذّر جلب صاحب القصة الأصلية (تُعرض أيقونة رمادية افتراضية).
  const isReshare = Boolean(currentStory.original_story_id);
  const originalAuthorId = originalStoryAuthor?.id ?? null;
  const originalAuthorName = displayName(originalStoryAuthor) || 'صاحب القصة الأصلية';
  const originalUsername = cleanUsername(originalStoryAuthor?.username);

  return (
    <>
      {showUI && (
        <div
          className="story-viewer-header absolute inset-x-0 z-30 flex flex-col items-start gap-1 px-3 pt-2 text-white bg-gradient-to-b from-black/80 via-black/40 to-transparent"
          style={{ top: 'calc(1.5rem + env(safe-area-inset-top))', overflow: 'visible' }}
        >
          <div className="flex min-w-0 w-full items-center gap-3">
              {isReshare ? (
              // حاوية مستقلة: صورة الناشر + صورة صاحب القصة الأصلية المتداخلة.
              <div
                style={{
                  position: 'relative',
                  width: MAIN_AVATAR_SIZE,
                  height: MAIN_AVATAR_SIZE,
                  flexShrink: 0,
                  overflow: 'visible',
                }}
              >
                <Link
                  href={`/profile/${currentStory.user_id}`}
                  aria-label={`ملف ${displayName(currentStory.author) || 'ناشر القصة'}`}
                  style={{ display: 'block', width: '100%', height: '100%' }}
                >
                  <span
                    style={{
                      display: 'block',
                      width: '100%',
                      height: '100%',
                      borderRadius: '50%',
                      overflow: 'hidden',
                      border: '2px solid #333',
                      backgroundColor: '#0f0f13',
                      boxSizing: 'border-box',
                    }}
                  >
                    <AvatarFill
                      key={currentStory.author?.avatar_url ?? 'no-avatar'}
                      src={currentStory.author?.avatar_url ?? null}
                    />
                  </span>
                </Link>

                {/* الصورة المصغّرة: 42% من الرئيسية، أسفل-يسار، بإطار وخلفية داكنة */}
                <span
                  style={{
                    position: 'absolute',
                    bottom: -2,
                    left: -2,
                    width: `${MINI_AVATAR_RATIO * 100}%`,
                    height: `${MINI_AVATAR_RATIO * 100}%`,
                    borderRadius: '50%',
                    overflow: 'hidden',
                    backgroundColor: '#0f0f13',
                    border: '2px solid #0f0f13',
                    boxSizing: 'border-box',
                    zIndex: 2,
                    display: 'block',
                  }}
                >
                  {originalAuthorId ? (
                    <Link
                      href={`/profile/${originalAuthorId}`}
                      aria-label={`ملف ${originalAuthorName}`}
                      title={originalAuthorName}
                      style={{ display: 'block', width: '100%', height: '100%' }}
                    >
                      <AvatarFill
                        key={originalStoryAuthor?.avatar_url ?? 'no-avatar'}
                        src={originalStoryAuthor?.avatar_url ?? null}
                        alt={originalAuthorName}
                      />
                    </Link>
                  ) : (
                    <AvatarFill src={null} />
                  )}
                </span>
              </div>
            ) : (
              // القصص العادية: صورة الناشر بحجم 40×40 داخل الحاوية نفسها.
              <Link
                href={`/profile/${currentStory.user_id}`}
                aria-label={`ملف ${displayName(currentStory.author) || 'ناشر القصة'}`}
                className="story-header-avatar shrink-0"
              >
                <Avatar profile={currentStory.author} storyBorder={false} />
              </Link>
            )}
            {/* اسم الناشر واسم المستخدم في عمود واحد بجانب الصورة */}
            <div
              onClick={() => navigate(`/profile/${currentStory.user_id}`)}
              className="story-header-identity relative min-w-0 flex-1 cursor-pointer"
            >
              <Link
                href={`/profile/${currentStory.user_id}`}
                aria-label={`ملف ${displayName(currentStory.author) || 'ناشر القصة'}`}
                className="absolute inset-0 z-0"
                onClick={event => event.stopPropagation()}
              />
              <div className="pointer-events-none relative z-10 min-w-0">
                <UserIdentity
                  userId={currentStory.author?.id ?? currentStory.user_id}
                  name={(
                    <span className="flex min-w-0 items-center gap-1">
                      <span>{displayName(currentStory.author)}</span>
                      {currentStory.is_close_friends && (
                        <span className="shrink-0 rounded-md bg-emerald-500 px-1.5 py-0.5 text-[9px] font-semibold">
                          أصدقاء مقربون
                        </span>
                      )}
                    </span>
                  )}
                  username={currentStory.author?.username}
                  verified={currentStory.author?.is_verified === true}
                  nameClassName="text-xs font-bold text-white"
                  usernameClassName="text-[10px] text-zinc-300"
                />
              </div>
            </div>
            <div className="story-viewer-header-actions flex shrink-0 items-center gap-2">
              <span className="whitespace-nowrap text-[10px] text-zinc-300">
                {formatDate(currentStory.created_at)}
              </span>
              <button
                type="button"
                data-story-viewer-menu-toggle="true"
                aria-label="خيارات الستوري"
                onClick={() => onMenuChange(!showMenu)}
                className="p-1 hover:bg-white/20 rounded-full"
              >
                <MoreVertical size={18} />
              </button>
              <button
                type="button"
                onClick={onCloseViewer}
                aria-label="إغلاق الستوري"
                className="p-1 hover:bg-white/20 rounded-full"
              >
                <X size={20} />
              </button>
            </div>
            </div>
            {/* @username صاحب القصة الأصلية — نص صغير واضح أسفل صف معلومات الناشر،
                بلا أيقونة ريبوست وبلا رابط (الصورة المصغّرة وحدها تفتح ملفه). */}
            {isReshare && originalUsername && (
              <div
                dir="ltr"
                className="max-w-full rounded-full bg-black/45 px-2 py-0.5 text-[9px] font-medium text-white/80 backdrop-blur-sm"
              >
                <FitSingleLineName
                  text={`@${originalUsername}`}
                  dir="ltr"
                  className="min-w-0 max-w-full"
                  contentClassName="text-[9px] font-medium text-white/80"
                >
                  @<UsernamePopover userId={originalAuthorId} username={originalUsername}>{originalUsername}</UsernamePopover>
                </FitSingleLineName>
              </div>
            )}
        </div>
      )}
      {showMenu && (
        <div data-story-viewer-menu="true" className="absolute top-14 left-3 z-40 bg-zinc-900 border border-zinc-800 rounded-xl p-2 shadow-xl text-xs space-y-1">
          {currentStory.user_id === userId ? (
            <button onClick={onDeleteStory} className="flex items-center gap-2 text-red-400 p-2 w-full hover:bg-zinc-800 rounded-lg">
              <Trash2 size={14} /> حذف الستوري
            </button>
          ) : (
            <>
              <button onClick={onReportStory} className="p-2 w-full text-zinc-300 hover:bg-zinc-800 rounded-lg">
                إبلاغ عن الستوري
              </button>
              {canAdminDeleteStory && currentStory.user_id !== userId && (
                <button
                  type="button"
                  onClick={onDeleteStory}
                  className="flex items-center gap-2 rounded-lg bg-white p-2 w-full text-black hover:bg-zinc-200"
                >
                  <Trash2 size={14} className="text-black" /> حذف*
                </button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
