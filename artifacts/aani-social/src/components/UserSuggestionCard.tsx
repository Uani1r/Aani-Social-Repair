import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import DefaultAvatar from '@/components/DefaultAvatar';

import FollowButton from '@/components/FollowButton';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import UsernamePopover from '@/components/UsernamePopover';
import { forgetMediaFailure, useMediaUrlState } from '@/lib/mediaAccess';
import { displayName } from '@/lib/types';
import { suggestionReasonLabel, type UserSuggestion } from '@/lib/userSuggestions';

type UserSuggestionCardProps = {
  user: UserSuggestion;
  currentUserId: string;
  /** فتح الملف الشخصي — الضغط على الأزرار لا يفتحه. */
  onOpenProfile: (userId: string) => void;
  /** تخطٍّ محلي للجلسة: تُخفى البطاقة فوراً. */
  onDismiss: (userId: string) => void;
  /** متابعة مؤكدة أو طلب متابعة مُرسل: يُزال الحساب من الجلسة. */
  onResolved: (userId: string) => void;
};

/**
 * بطاقة اقتراح مستخدم داخل تبويب «الاقتراحات»:
 * صورة موقّعة، اسم واضح في سطر واحد، @اسم المستخدم، سبب الاقتراح،
 * زر المتابعة الموحد (FollowButton) وزر تخطٍّ. لا منطق متابعة خاص هنا:
 * الحالات العامة والخاصة والأخطاء والتزامن كلها في FollowButton وfollowState.
 *
 * البنية: منطقة الملف الشخصي زر حقيقي، وأزرار المتابعة والتخطي أخواته لا
 * أبناء له — فلا أزرار تفاعلية متداخلة، وEnter/Space يعملان أصلاً.
 */
export default function UserSuggestionCard({
  user,
  currentUserId,
  onOpenProfile,
  onDismiss,
  onResolved,
}: UserSuggestionCardProps) {
  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const UUID_HEX32_PATTERN = /^[0-9a-f]{32}$/i;
  const isUuid = (value: string) => {
    const v = value.trim();
    return UUID_PATTERN.test(v) || UUID_HEX32_PATTERN.test(v);
  };
  const normalizeId = (value: string) => value.trim().toLowerCase().replace(/-/g, '');
  const accountId = String(user.id || '').trim().toLowerCase();
  const normalizedAccountId = normalizeId(accountId);

  const computedName = displayName({
    full_name: user.full_name,
    display_name: user.display_name,
    username: user.username,
  }).trim();
  const nameIsUuidOrAccount =
    isUuid(computedName) ||
    (normalizedAccountId.length > 0 && normalizeId(computedName) === normalizedAccountId);
  const name = (!computedName || nameIsUuidOrAccount)
    ? 'مستخدم'
    : computedName;

  const rawUsername = (user.username || '').trim();
  const usernameIsUuidOrAccount =
    isUuid(rawUsername) ||
    (normalizedAccountId.length > 0 && normalizeId(rawUsername) === normalizedAccountId);
  const username = (rawUsername && !usernameIsUuidOrAccount)
    ? rawUsername
    : '';  const reasonLabel = suggestionReasonLabel(user);

  // صورة الاقتراح تمرّ عبر مسار صور الحسابات المعتمد في التطبيق نفسه
  // (useMediaUrlState + forgetMediaFailure ومحاولة ثانية واحدة، كما في Avatar
  // وProfilePage). عند غياب الصورة أو فشل توقيعها/تحميلها يبقى البديل الحالي
  // — أيقونة المستخدم — بدل صورة مكسورة أو مؤقتاً حتى يصل الرابط الموقّع.
  const avatarUrl = typeof user.avatar_url === 'string' ? user.avatar_url.trim() : '';
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [avatarRetryCount, setAvatarRetryCount] = useState(0);
  const { url: resolvedAvatarUrl, settled } = useMediaUrlState(avatarUrl || null, avatarRetryCount);
  useEffect(() => {
    setAvatarFailed(false);
    setAvatarRetryCount(0);
  }, [avatarUrl]);
  const hasAvatar = avatarUrl.length > 0;
  const showAvatarImage = hasAvatar && !avatarFailed && Boolean(resolvedAvatarUrl);
  const avatarPending = hasAvatar && !avatarFailed && !resolvedAvatarUrl && !settled;

  return (
    <article className="flex w-full select-none items-center gap-3 rounded-[20px] border border-white/[0.04] bg-[#141414] px-3 py-3 text-right">
      <div
        className="relative flex min-w-0 flex-1 items-center gap-3 rounded-2xl bg-transparent p-0 text-right outline-none transition-transform duration-150 active:scale-[0.985]"
      >
        <button
          type="button"
          onClick={() => onOpenProfile(user.id)}
          aria-label={name ? `فتح ملف ${name}` : 'فتح ملف المستخدم'}
          className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus-visible:ring-2 focus-visible:ring-[#e6a17b]"
        ></button>
        <div
          onClick={() => onOpenProfile(user.id)}
          className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-3"
        >
        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-[#242424] text-[#858585]">
          {showAvatarImage ? (
            <img
              src={resolvedAvatarUrl ?? undefined}
              alt=""
              className="h-11 w-11 shrink-0 rounded-full object-cover"
              draggable={false}
              data-aani-media-state="ready"
              onError={() => {
                if (avatarRetryCount === 0) {
                  // فشل رابط الصورة: امسح التهدئة واطلب رابطاً موقّعاً جديداً مرة واحدة.
                  forgetMediaFailure(avatarUrl);
                  setAvatarRetryCount(value => value + 1);
                  return;
                }
                setAvatarFailed(true);
              }}
            />
          ) : avatarPending ? (
            <span aria-hidden="true" data-aani-media-pending="" className="h-11 w-11 rounded-full bg-[#242424]" />
          ) : (
            <DefaultAvatar className="h-11 w-11" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div
            className={`${user.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
            data-name-row="true"
          >
            <FitSingleLineName
              text={name}
              className={`min-w-0 max-w-full${user.is_verified === true ? ' user-identity-name' : ''}`}
              contentClassName="text-right font-bold text-[14px] text-[#f4f4f5]"
              keepBadgeInline={user.is_verified === true}
            >
              {name}
            </FitSingleLineName>
            {user.is_verified === true ? (
              <span className="user-identity-badge">
                <VerifiedBadge />
              </span>
            ) : null}
          </div>
          {username ? (
            <span className="mt-0.5 block truncate text-[12px] text-[#8e8e93]" dir="ltr">
              <UsernamePopover userId={user.id} username={username}>@{username}</UsernamePopover>
            </span>
          ) : null}
          <span className="mt-0.5 block truncate text-[11px] text-[#c98d73]">{reasonLabel}</span>
        </div>
        </div>
      </div>

      <div className="relative z-10 flex shrink-0 items-center gap-1.5">
        <FollowButton
          targetUserId={user.id}
          currentUserId={currentUserId}
          isPrivate={user.is_private}
          followsMe={user.follows_me}
          // الإزالة بعد تأكيد نجاح Supabase فقط، لا عند تغيّر الحالة التفاؤلي.
          onFollowSuccess={() => onResolved(user.id)}
        />
        <button
          type="button"
          onClick={() => onDismiss(user.id)}
          aria-label="تخطي الاقتراح"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#8e8e93] transition hover:bg-white/[0.06] hover:text-white focus-visible:ring-2 focus-visible:ring-[#e6a17b]"
        >
          <X size={16} />
        </button>
      </div>
    </article>
  );
}
