/**
 * شاشة «زوار الملف» الكاملة (مسار مستقل /profile/visitors).
 *
 * تُعرض لصاحب الحساب المخوّل فقط، والخادم هو من يفرض الصلاحية ويمنع قراءة
 * زوار الآخرين. الشاشة كاملة لا نافذة ولا Bottom Sheet، ولها زر رجوع علوي
 * وتحافظ على رجوع الهاتف عبر تاريخ المتصفح.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ChevronRight, Eye } from 'lucide-react';

import Avatar from '@/components/Avatar';
import EmptyState from '@/components/EmptyState';
import FitSingleLineName from '@/components/FitSingleLineName';
import FollowButton from '@/components/FollowButton';
import VerifiedBadge from '@/components/VerifiedBadge';
import UsernamePopover from '@/components/UsernamePopover';
import { ListSkeleton } from '@/components/Skeletons';
import { setFollowState } from '@/lib/followState';
import { cleanUsername, displayName } from '@/lib/types';
import { goBackOrPush } from '@/lib/overlayBack';
import {
  PROFILE_VISITORS_PAGE_SIZE,
  fetchProfileVisitorsPage,
  formatVisitorLastVisit,
  mergeVisitors,
  type ProfileVisitor,
} from './service';

export default function ProfileVisitorsScreen({ currentUserId }: { currentUserId: string }) {
  const [, navigate] = useLocation();
  const [visitors, setVisitors] = useState<ProfileVisitor[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const activeRef = useRef(true);
  const loadingMoreRef = useRef(false);

  const loadFirstPage = useCallback(async () => {
    if (!currentUserId) {
      setVisitors([]);
      setTotal(0);
      setError('تعذر تحديد الحساب الحالي.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setLoadMoreError(null);
    const result = await fetchProfileVisitorsPage(PROFILE_VISITORS_PAGE_SIZE, 0);
    if (!activeRef.current) return;
    if (result.ok) {
      setVisitors(result.data.rows);
      setTotal(result.data.total);
      result.data.rows.forEach(visitor => setFollowState(visitor.userId, {
        following: visitor.isFollowing,
        requestSent: visitor.requestPending,
      }));
    } else {
      setVisitors([]);
      setTotal(0);
      setError(result.error);
    }
    setLoading(false);
  }, [currentUserId]);

  useEffect(() => {
    activeRef.current = true;
    void loadFirstPage();
    return () => {
      activeRef.current = false;
    };
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || loading || visitors.length >= total) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    const result = await fetchProfileVisitorsPage(PROFILE_VISITORS_PAGE_SIZE, visitors.length);
    if (!activeRef.current) {
      loadingMoreRef.current = false;
      return;
    }
    if (result.ok) {
      setVisitors(previous => mergeVisitors(previous, result.data.rows));
      setTotal(result.data.total);
      result.data.rows.forEach(visitor => setFollowState(visitor.userId, {
        following: visitor.isFollowing,
        requestSent: visitor.requestPending,
      }));
    } else {
      setLoadMoreError(result.error);
    }
    setLoadingMore(false);
    loadingMoreRef.current = false;
  }, [loading, total, visitors.length]);

  const hasMore = visitors.length < total;

  return (
    <section
      className="profile-visitors-screen mx-auto flex min-h-[100dvh] w-full max-w-[600px] flex-col bg-black text-white"
      dir="rtl"
      aria-label="زوار الملف"
      data-testid="profile-visitors-screen"
    >
      <header className="sticky top-0 z-20 flex shrink-0 items-center gap-3 border-b border-zinc-800 bg-black/90 px-4 py-3 backdrop-blur-md">
        <button
          type="button"
          onClick={() => goBackOrPush('/profile')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-zinc-800"
          aria-label="العودة"
          data-testid="profile-visitors-back"
        >
          <ChevronRight size={22} aria-hidden="true" />
        </button>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white" aria-hidden="true">
          <Eye size={18} />
        </span>
        <div className="min-w-0 flex-1 text-right">
          <h1 className="truncate text-base font-bold text-white">زوار الملف</h1>
          {!loading && !error && total > 0 && (
            <p className="text-[11px] text-zinc-400" data-testid="profile-visitors-total">
              {new Intl.NumberFormat('ar').format(total)} زائر
            </p>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3" data-testid="profile-visitors-scroll">
        {loading ? (
          <ListSkeleton count={6} compact />
        ) : error ? (
          <div
            className="my-6 flex flex-col items-center gap-3 rounded-2xl border border-red-900/70 bg-red-950/40 px-4 py-6 text-center"
            role="alert"
          >
            <p className="text-sm text-red-200">{error}</p>
            <button
              type="button"
              onClick={() => void loadFirstPage()}
              className="rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black transition hover:bg-neutral-200"
              data-testid="profile-visitors-retry"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : visitors.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center" data-testid="profile-visitors-empty">
            <EmptyState className="h-32" />
            <p className="text-sm text-zinc-300">لا يوجد زوار للملف بعد.</p>
            <p className="text-xs text-zinc-500">سيظهر هنا من يفتح ملفك الشخصي.</p>
          </div>
        ) : (
          <>
            <ul className="space-y-1">
              {visitors.map(visitor => {
                const profileName = displayName({
                  full_name: visitor.fullName ?? undefined,
                  display_name: visitor.displayName ?? undefined,
                  username: visitor.username ?? undefined,
                }) || 'مستخدم';
                const username = cleanUsername(visitor.username);
                const profileHref = `/profile/${encodeURIComponent(visitor.userId)}`;
                return (
                  <li
                    key={visitor.userId}
                    dir="rtl"
                    className="flex min-w-0 flex-row flex-wrap items-center gap-3 rounded-xl px-1 py-2"
                    data-name-row="true"
                    data-testid={`profile-visitor-${visitor.userId}`}
                  >
                    <div
                      onClick={() => navigate(profileHref)}
                      className="relative flex min-w-0 flex-1 cursor-pointer items-center gap-3"
                    >
                      <Link
                        href={profileHref}
                        aria-label={`الملف الشخصي لـ ${profileName}`}
                        className="absolute inset-0 z-0 cursor-pointer rounded-xl"
                        data-testid={`profile-visitor-link-${visitor.userId}`}
                        onClick={event => event.stopPropagation()}
                      />
                      <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-3">
                      <Avatar
                        profile={{
                          id: visitor.userId,
                          username: visitor.username ?? undefined,
                          full_name: visitor.fullName ?? undefined,
                          avatar_url: visitor.avatarUrl,
                        }}
                      />
                      <div className="min-w-0 flex-1 text-right" dir="rtl">
                        <div
                          className={`${visitor.isVerified ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                          data-name-row="true"
                        >
                          <FitSingleLineName
                            text={profileName}
                            className={`min-w-0 max-w-full text-right${visitor.isVerified ? ' user-identity-name' : ''}`}
                            contentClassName="font-semibold leading-5 text-white hover:underline"
                            keepBadgeInline={visitor.isVerified}
                          >
                            {profileName}
                          </FitSingleLineName>
                          {visitor.isVerified ? (
                            <span className="user-identity-badge">
                              <VerifiedBadge />
                            </span>
                          ) : null}
                        </div>
                        <FitSingleLineName
                          text={username || 'اسم المستخدم غير متاح'}
                          dir="ltr"
                          className="min-w-0 max-w-full"
                          contentClassName="text-right leading-5 text-[#a0a0a0] text-[13px]"
                        >
                          {username ? (
                            <UsernamePopover userId={visitor.userId} username={username}>{username}</UsernamePopover>
                          ) : 'اسم المستخدم غير متاح'}
                        </FitSingleLineName>
                        <time
                          dateTime={visitor.lastVisitedAt}
                          title={visitor.lastVisitedAt}
                          className="mt-0.5 block text-right text-[11px] text-zinc-500"
                          data-testid={`profile-visitor-time-${visitor.userId}`}
                        >
                          آخر زيارة: {formatVisitorLastVisit(visitor.lastVisitedAt)}
                        </time>
                      </div>
                      </div>
                    </div>
                    {currentUserId && visitor.userId !== currentUserId && (
                      <FollowButton
                        targetUserId={visitor.userId}
                        currentUserId={currentUserId}
                        isPrivate={visitor.isPrivate}
                        followsMe={visitor.followsMe}
                        initialFollowing={visitor.isFollowing}
                        initialRequestSent={visitor.requestPending}
                      />
                    )}
                  </li>
                );
              })}
            </ul>

            {loadMoreError && (
              <p className="mt-3 text-center text-xs text-red-300" role="alert">{loadMoreError}</p>
            )}
            {hasMore && (
              <div className="flex justify-center py-4">
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  className="rounded-full border border-zinc-700 px-5 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-800 disabled:opacity-50"
                  data-testid="profile-visitors-load-more"
                >
                  {loadingMore ? 'جارٍ التحميل…' : 'تحميل المزيد'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
