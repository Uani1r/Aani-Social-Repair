import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' });
globalThis.window = dom.window as any;
globalThis.document = dom.window.document as any;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, writable: true, configurable: true });
globalThis.HTMLElement = dom.window.HTMLElement as any;
globalThis.location = dom.window.location as any;
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window);
globalThis.removeEventListener = dom.window.removeEventListener.bind(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Mock fetch for supabase REST endpoints.
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: any) => {
  const url = String(input);
  const match = url.match(/\/rest\/v1\/([^?]+)/);
  const table = match ? match[1] : '';
  let data: any = [];
  if (table === 'likes') data = [{ user_id: 'u1', created_at: new Date().toISOString() }];
  else if (table === 'profiles') data = [{ id: 'u1', username: 'user', full_name: 'User', display_name: null, avatar_url: null, is_private: false, is_verified: false, gender: null }];
  else if (table === 'follows') data = [{ following_id: 'u1', follower_id: 'u1' }];
  else if (table === 'close_friends') data = [];
  else if (table === 'follow_requests') data = [];
  else if (table === 'conversations') data = [];
  else if (table === 'messages') data = [];
  return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
}) as any;

const require = createRequire(import.meta.url);
const React = require('react');
(globalThis as any).React = React;
const { createRoot } = require('react-dom/client');
const { act } = require('react');
const { Router } = require('wouter');

function render(element: any) {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  act(() => { root.render(React.createElement(Router, { base: '' }, element)); });
  return { container, root };
}

function flush(ms = 50) { return new Promise(resolve => setTimeout(resolve, ms)); }

const CommentItem = require('../components/CommentItem').default;
const CommentMentionSuggestions = require('../components/comments/CommentMentionSuggestions').default;
const UserSuggestionCard = require('../components/UserSuggestionCard').default;
const LikesListSheet = require('../components/LikesListSheet').default;
const CloseFriendsSheet = require('../components/CloseFriendsSheet').default;

const noop = () => {};

test('CommentItem: absent avatar renders SVG inside avatar wrap', async () => {
  const comment: any = {
    id: 'c1', user_id: 'u1', post_id: 'p1', content: 'hi', created_at: new Date().toISOString(),
    profiles: { id: 'u1', username: 'user', full_name: 'User', avatar_url: null },
  };
  const { container, root } = render(React.createElement(CommentItem, {
    comment, onReply: noop, onToggleLike: noop, onToggleDislike: noop, onEdit: async () => true, onDelete: noop, onCopy: noop, onReport: noop, onHide: noop, onTogglePin: noop, onBlock: noop, onToggleRestriction: noop,
  }));
  await flush(100); act(() => {});
  const wrap = container.querySelector('.comment-avatar-wrap');
  assert.ok(wrap, 'comment avatar wrap should render');
  assert.match(wrap.innerHTML, /viewBox="0 0 100 100"/);
  assert.match(container.innerHTML, /hi/);
  root.unmount();
});

test('CommentMentionSuggestions: absent avatar renders SVG inside option row', () => {
  const suggestions = [{ id: 'u1', username: 'user', full_name: 'User', avatar_url: null, is_verified: false }];
  const { container, root } = render(React.createElement(CommentMentionSuggestions, { suggestions, selectedIndex: 0, onSelect: noop }));
  const option = container.querySelector('button[role="option"]');
  assert.ok(option, 'mention suggestion option should render');
  assert.match(option.innerHTML, /viewBox="0 0 100 100"/);
  assert.match(container.innerHTML, /user/);
  root.unmount();
});

test('UserSuggestionCard: absent avatar renders SVG inside card', () => {
  const user = { id: 'u1', username: 'user', full_name: 'User', avatar_url: null, is_private: false, follows_me: false, is_verified: false };
  const { container, root } = render(React.createElement(UserSuggestionCard, { user, currentUserId: 'me', onOpenProfile: noop, onDismiss: noop, onResolved: noop }));
  const article = container.querySelector('article');
  assert.ok(article, 'suggestion card should render');
  assert.match(article.innerHTML, /viewBox="0 0 100 100"/);
  assert.match(container.innerHTML, /user/);
  root.unmount();
});

test('LikesListSheet: absent avatar renders SVG inside liker row', async () => {
  const { container, root } = render(React.createElement(LikesListSheet, { postId: 'p1', currentUserId: 'me', open: true, onClose: noop }));
  for (let i = 0; i < 10; i++) { await flush(100); act(() => {}); }
  const li = document.body.querySelector('li');
  assert.ok(li, 'liker row should render');
  assert.match(li.innerHTML, /viewBox="0 0 100 100"/);
  assert.match(document.body.innerHTML, /الإعجابات/);
  root.unmount();
});

test('CloseFriendsSheet: absent avatar renders SVG inside a real friend row', async () => {
  const { container, root } = render(React.createElement(CloseFriendsSheet, { open: true, currentUserId: 'me', onClose: noop }));
  for (let i = 0; i < 10; i++) { await flush(100); act(() => {}); }
  const friendBtn = Array.from(container.querySelectorAll('button')).find((b: any) => b.getAttribute('aria-pressed') !== null);
  assert.ok(friendBtn, 'a real friend row should render');
  assert.match((friendBtn as any).innerHTML, /viewBox="0 0 100 100"/);
  assert.match((friendBtn as any).textContent || '', /user/);
  root.unmount();
});

after(() => { dom.window.close(); setTimeout(() => process.exit(0), 50); });