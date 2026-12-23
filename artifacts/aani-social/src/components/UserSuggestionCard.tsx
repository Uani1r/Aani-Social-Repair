import { useEffect } from 'react';
import { UserRound, X } from 'lucide-react';

import FollowButton from '@/components/FollowButton';
import FitSingleLineName from '@/components/FitSingleLineName';
import { SignedImage } from '@/components/SignedMedia';
import { getFollowState, subscribeToFollowState } from '@/lib/followState';
import {
  isSuggestionResolved,
  suggestionReasonLabel,
  type UserSuggestion,
} from '@/lib/userSuggestions';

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
 */
export default function UserSuggestionCard({
  user,
  currentUserId,
  onOpenProfile,
  onDismiss,
  onResolved,
}: UserSuggestionCardProps) {
  const name = (user.display_name || user.full_name || user.username || '').trim();
  const username = (user.username || '').trim();
  const reasonLabel = suggestionReasonLabel(user);

  // المتابعة من أي زر آخر في التطبيق لنفس الشخص تُزيل البطاقة أيضاً،
  // لأن الحالة تأتي من المخزن المشترك لا من زر هذه البطاقة وحده.
  useEffect(() => {
    const existing = getFollowState(user.id);
    if (existing && isSuggestionResolved(existing)) {
      onResolved(user.id);
      return undefined;
    }
    return subscribeToFollowState(user.id, state => {
      if (isSuggestionResolved(state)) onResolved(user.id);
    });
  }, [onResolved, user.id]);

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={name ? `ملف ${name}` : 'ملف المستخدم'}
      onClick={event => {
        // الأزرار (متابعة/تخطٍّ) لا تفتح الملف الشخصي.
        if ((event.target as HTMLElement).closest('a, button')) return;
        onOpenProfile(user.id);
      }}
      onKeyDown={event => {
        if ((event.key === 'Enter' || event.key === ' ') && !(event.target as HTMLElement).closest('a, button')) {
          event.preventDefault();
          onOpenProfile(user.id);
        }
      }}
      className="flex w-full cursor-pointer select-none items-center gap-3 rounded-[20px] border border-white/[0.04] bg-[#141414] px-3 py-3 text-right transition-transform duration-150 active:scale-[0.985]"
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-[#242424] text-[#858585]">
        {user.avatar_url ? (
          <SignedImage
            src={user.avatar_url}
            alt=""
            className="h-11 w-11 shrink-0 rounded-full object-cover"
            draggable={false}
          />
        ) : (
          <UserRound size={22} strokeWidth={2.5} />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-x-1" data-name-row="true">
          <span className="user-identity-name-row min-w-0" data-name-row="true">
            <FitSingleLineName
              text={name}
              className="min-w-0 max-w-full"
              contentClassName="font-bold text-[14px] text-[#f4f4f5]"
            >
              {name}
            </FitSingleLineName>
          </span>
        </div>
        {username ? (
          <span className="mt-0.5 block truncate text-[12px] text-[#8e8e93]" dir="ltr">
            @{username}
          </span>
        ) : null}
        <span className="mt-0.5 block truncate text-[11px] text-[#c98d73]">{reasonLabel}</span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <FollowButton
          targetUserId={user.id}
          currentUserId={currentUserId}
          isPrivate={user.is_private}
          followsMe={user.follows_me}
        />
        <button
          type="button"
          onClick={event => {
            event.stopPropagation();
            onDismiss(user.id);
          }}
          aria-label="تخطي الاقتراح"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#8e8e93] transition hover:bg-white/[0.06] hover:text-white"
        >
          <X size={16} />
        </button>
      </div>
    </article>
  );
}
