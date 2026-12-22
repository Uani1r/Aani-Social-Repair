/**
 * صفحة اختبار عرض الأسماء (Playwright) — مكوّنات حقيقية بلا Supabase ولا شبكة.
 *
 * تُركَّب فيها المكوّنات نفسها التي تعرض الأسماء في التطبيق:
 * - صف اسم الملف الشخصي كما في ProfilePage (FitSingleLineName + VerifiedBadge
 *   + زر «متابعة»).
 * - UserIdentity مع شارة التوثيق وعنصر مجاور (التاريخ).
 * - PostHeaderIdentity مع منشور حقيقي وإشارة إلى حساب آخر.
 * - CommentItem الحقيقي داخل قائمة تعليقات.
 *
 * لكل حالة اسم (`NAME_FIT_CASES`) أقسام مستقلة بوسم `data-case`، فيقيس
 * الاختبار كل حالة في كل قسم على حدة.
 *
 * `?view=profile|identity|post|comment|all` يحصر العرض في قسم واحد (افتراضياً
 * الكل).
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Router } from 'wouter';

import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import UserIdentity from '@/components/UserIdentity';
import PostHeaderIdentity from '@/components/PostHeaderIdentity';
import CommentItem from '@/components/CommentItem';
import { displayName, type Post } from '@/lib/types';
import type { CommentWithDetails } from '@/lib/interactions';
import {
  NAME_FIT_CASES,
  TAGGED_MENTION_NAME,
  TAGGED_MENTION_USERNAME,
  type NameFitCase,
} from './nameFitFixture';
import '@/index.css';

const params = new URLSearchParams(window.location.search);
const view = params.get('view') ?? 'all';

const TRAILING_TIME = '2026-01-01T10:00:00.000Z';

function postFor(item: NameFitCase): Post {
  return {
    id: `post-${item.id}`,
    user_id: `user-${item.id}`,
    content: 'منشور اختبار لعرض الاسم الكامل بجوار التاريخ والشارة.',
    media_url: null,
    type: 'photo',
    created_at: TRAILING_TIME,
    author: {
      id: `user-${item.id}`,
      username: item.username,
      full_name: item.name,
      display_name: null,
      avatar_url: null,
      bio: '',
      is_verified: item.verified,
    } as Post['author'],
    post_metadata: [
      {
        kind: 'mention',
        label: TAGGED_MENTION_USERNAME,
        href: `/profile/tagged-${item.id}`,
        profileId: `tagged-${item.id}`,
        displayName: TAGGED_MENTION_NAME,
      },
    ],
  } as unknown as Post;
}

function commentFor(item: NameFitCase): CommentWithDetails {
  const reply = {
    id: `${item.id}-reply`,
    post_id: `post-${item.id}`,
    user_id: `reply-user-${item.id}`,
    parent_id: `comment-${item.id}`,
    content: 'رد اختبار لعرض شارة صاحب الرد كاملة.',
    image_url: null,
    created_at: TRAILING_TIME,
    profiles: {
      full_name: 'رد موثق',
      display_name: null,
      username: 'verified_reply',
      avatar_url: null,
      is_verified: true,
    },
    replies: [],
  } as unknown as CommentWithDetails;
  return {
    id: `comment-${item.id}`,
    post_id: `post-${item.id}`,
    user_id: `user-${item.id}`,
    parent_id: null,
    content: 'تعليق اختبار لعرض اسم كاتبه كاملاً.',
    image_url: null,
    created_at: TRAILING_TIME,
    profiles: {
      full_name: item.name,
      display_name: null,
      username: item.username,
      avatar_url: null,
      is_verified: item.verified,
    },
    replies: [reply],
  } as unknown as CommentWithDetails;
}

const noopAsync = async () => undefined;
const noop = () => undefined;

function CaseSections({ item }: { item: NameFitCase }) {
  const post = postFor(item);
  const comment = commentFor(item);
  const authorName = displayName(post.author);

  return (
    <div
      data-case-root={item.id}
      className="flex w-full min-w-0 flex-col gap-4 p-3"
      style={{ boxSizing: 'border-box' }}
    >
      {view === 'all' || view === 'profile' ? (
        <section
          data-testid="profile-name"
          data-case={item.id}
          dir="rtl"
          className="rounded-2xl border border-zinc-800 p-3"
        >
          {/* نفس بنية ProfilePage: صفّ الاسم + الشارة ثم زر المتابعة */}
          <div className="flex flex-wrap items-center gap-1 pb-2" data-name-row="true">
            <div
              className={`${item.verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row w-fit min-w-0 max-w-full items-center gap-1`}
              data-name-row="true"
            >
              <h1
                className={`min-w-0 max-w-full text-lg font-black text-white${item.verified === true ? ' user-identity-name' : ''}`}
                data-rose-anchor="name"
              >
                <FitSingleLineName
                  text={item.name}
                  className="min-w-0 max-w-full"
                  contentClassName="text-lg font-black text-white"
                  keepBadgeInline={item.verified === true}
                >
                  {item.name}
                </FitSingleLineName>
              </h1>
              {item.verified === true ? (
                <span className="user-identity-badge">
                  <VerifiedBadge />
                </span>
              ) : null}
            </div>
            <button
              type="button"
              data-testid="follow-button"
              className="shrink-0 whitespace-nowrap rounded-lg border border-white/25 px-3 py-1 text-xs font-bold text-white"
            >
              متابعة
            </button>
          </div>
        </section>
      ) : null}

      {view === 'all' || view === 'identity' ? (
        <section
          data-testid="identity"
          data-case={item.id}
          dir="rtl"
          className="rounded-2xl border border-zinc-800 p-3"
        >
          <UserIdentity
            name={item.name}
            verified={item.verified}
            username={item.username}
            trailing={
              <time
                data-testid="identity-trailing"
                dateTime={TRAILING_TIME}
                className="whitespace-nowrap text-xs text-zinc-400"
              >
                2026-01-01
              </time>
            }
          />
        </section>
      ) : null}

      {view === 'all' || view === 'post' ? (
        <section
          data-testid="post-header"
          data-case={item.id}
          dir="rtl"
          className="rounded-2xl border border-zinc-800 p-3"
        >
          <PostHeaderIdentity
            post={post}
            trailing={
              <time
                data-testid="post-time"
                dateTime={TRAILING_TIME}
                className="whitespace-nowrap text-xs text-zinc-400"
              >
                2026-01-01
              </time>
            }
          />
        </section>
      ) : null}

      {view === 'all' || view === 'comment' ? (
        <section
          data-testid="comment"
          data-case={item.id}
          dir="rtl"
          className="rounded-2xl border border-zinc-800 px-2"
        >
          <ul className="comments-list">
            <li>
              <CommentItem
                comment={comment}
                currentUserId="me"
                postOwnerId="me"
                onReply={noop}
                onToggleLike={noopAsync}
                onToggleDislike={noopAsync}
                onEdit={async () => true}
                onDelete={noopAsync}
                onCopy={noopAsync}
                onReport={noopAsync}
                onHide={noopAsync}
                onTogglePin={noopAsync}
                onBlock={noopAsync}
                onToggleRestriction={noopAsync}
              />
            </li>
          </ul>
        </section>
      ) : null}

      <p
        data-testid="expected"
        data-case={item.id}
        data-author={authorName}
        data-name={item.name}
        style={{ overflowWrap: 'anywhere', wordBreak: 'break-all' }}
      >
        {item.name}
      </p>
    </div>
  );
}

function Harness() {
  // عناصر تحكم لاختبارات السلوك أثناء بقاء المكوّن مركباً: عرض الحاوية صفر ثم
  // عودته، وتغيّر الاسم، وتغيّر الخط — بلا إعادة تركيب المكوّنات.
  const [widthZero, setWidthZero] = useState(false);
  const [renamed, setRenamed] = useState(false);
  const [monospace, setMonospace] = useState(false);
  const cases = NAME_FIT_CASES.map((item) => (
    renamed && item.id === 'long-arabic'
      ? { ...item, name: 'محمد عبد الرحمن' }
      : item
  ));

  return (
    <div
      dir="rtl"
      style={{
        background: '#000',
        minHeight: '100vh',
        color: '#fff',
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        fontFamily: monospace ? 'monospace' : undefined,
      }}
    >
      <div data-testid="harness-ready">name fit harness</div>
      <div className="flex flex-wrap gap-2 p-3" dir="rtl">
        <button
          type="button"
          data-testid="toggle-width-zero"
          onClick={() => setWidthZero((value) => !value)}
        >
          {widthZero ? 'إعادة العرض' : 'عرض صفري'}
        </button>
        <button
          type="button"
          data-testid="toggle-name"
          onClick={() => setRenamed((value) => !value)}
        >
          {renamed ? 'الاسم الطويل' : 'اسم قصير'}
        </button>
        <button
          type="button"
          data-testid="toggle-font"
          onClick={() => setMonospace((value) => !value)}
        >
          {monospace ? 'خط افتراضي' : 'خط آخر'}
        </button>
      </div>
      <div
        data-testid="cases-width"
        data-width-zero={widthZero ? 'true' : 'false'}
        style={{
          width: widthZero ? 0 : '100%',
          maxWidth: '100%',
          minWidth: 0,
          overflow: widthZero ? 'hidden' : undefined,
          boxSizing: 'border-box',
        }}
      >
        {cases.map((item) => (
          <CaseSections key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}

function showHarnessError(message: string): void {
  const root = document.getElementById('root');
  if (!root) return;
  root.innerHTML = '';
  const panel = document.createElement('pre');
  panel.dataset.testid = 'harness-error';
  panel.style.color = '#f87171';
  panel.textContent = message;
  root.appendChild(panel);
}

window.addEventListener('error', (event) => {
  showHarnessError(`${event.message} (${event.filename}:${event.lineno})`);
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error
    ? `${event.reason.stack ?? event.reason.message}`
    : String(event.reason);
  showHarnessError(`unhandled rejection: ${reason}`);
});

const container = document.getElementById('root');
if (!container) showHarnessError('missing #root');
else {
  createRoot(container).render(
    <Router>
      <Harness />
    </Router>,
  );
}
