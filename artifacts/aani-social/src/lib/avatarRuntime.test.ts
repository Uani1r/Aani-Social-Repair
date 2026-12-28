import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' });
globalThis.window = dom.window as any;
globalThis.document = dom.window.document as any;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, writable: true, configurable: true });
globalThis.HTMLElement = dom.window.HTMLElement as any;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const require = createRequire(import.meta.url);
const React = require('react');
(globalThis as any).React = React;
const { createRoot } = require('react-dom/client');
const { act } = require('react');
const ProfileAvatar = require('../components/ProfileAvatar').default;

function render(element: any) {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  act(() => { root.render(element); });
  return { container, root };
}

function flush(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

after(() => { dom.window.close(); setTimeout(() => process.exit(0), 50); });

test('ProfileAvatar runtime: absent src renders SVG', async () => {
  const { container, root } = render(React.createElement(ProfileAvatar, { src: null, alt: 'a' }));
  assert.match(container.innerHTML, /viewBox="0 0 100 100"/);
  assert.equal(container.querySelectorAll('img').length, 0);
  root.unmount();
});

test('ProfileAvatar runtime: valid src renders img', async () => {
  const { container, root } = render(React.createElement(ProfileAvatar, { src: 'https://example.com/avatar.png', alt: 'a' }));
  await flush(50);
  assert.ok(container.querySelector('img'), 'img should render');
  root.unmount();
});

test('ProfileAvatar runtime: broken image src transitions to SVG', async () => {
  const { container, root } = render(React.createElement(ProfileAvatar, { src: 'https://example.com/broken.png', alt: 'a' }));
  // allow SignedImage to render img and jsdom to fire error
  for (let i = 0; i < 10; i++) {
    await flush(100);
    act(() => {});
    container.querySelectorAll('img').forEach(img => {
      try { img.dispatchEvent(new dom.window.Event('error', { bubbles: false })); } catch {}
    });
  }
  await flush(200);
  act(() => {});
  // final: either SVG present
  const hasSvg = /viewBox="0 0 100 100"/.test(container.innerHTML);
  const imgCount = container.querySelectorAll('img').length;
  // log for debugging
  const state = container.querySelector('img')?.getAttribute('data-aani-media-state');
  // eslint-disable-next-line no-console
  console.log('broken final:', { hasSvg, imgCount, state, html: container.innerHTML.slice(0, 400) });
  assert.equal(hasSvg, true, 'SVG should appear after failure');
  // no broken img (SignedImage removes img on failure? Actually ProfileAvatar replaces with DefaultAvatar, so img count 0)
  assert.equal(imgCount, 0, 'no img should remain');
  root.unmount();
});


const CallAvatar = require('../components/CallManager').CallAvatar;
const FollowRequestsSection = require('../components/FollowRequestsSection').default;

test('CallAvatar runtime: absent avatar renders SVG', async () => {
  const peer = { id: 'p1', name: 'Peer', username: 'peer', avatarUrl: null };
  const { container, root } = render(React.createElement(CallAvatar, { peer }));
  assert.match(container.innerHTML, /viewBox="0 0 100 100"/);
  root.unmount();
});

test('CallAvatar runtime: broken avatar transitions to SVG', async () => {
  const peer = { id: 'p2', name: 'Peer2', username: 'peer2', avatarUrl: 'https://example.com/broken.png' };
  const { container, root } = render(React.createElement(CallAvatar, { peer }));
  for (let i = 0; i < 10; i++) {
    await flush(100);
    act(() => {});
    container.querySelectorAll('img').forEach(img => {
      try { img.dispatchEvent(new dom.window.Event('error', { bubbles: false })); } catch {}
    });
  }
  const hasSvg = /viewBox="0 0 100 100"/.test(container.innerHTML);
  assert.equal(hasSvg, true, 'SVG should appear after failure');
  root.unmount();
});

test('FollowRequestsSection runtime: renders without crash (mock requests)', async () => {
  const { container, root } = render(React.createElement(FollowRequestsSection, { currentUserId: 'user-rt', openInitially: true }));
  await flush(100);
  act(() => {});
  // mock requests have null avatar -> SVG present
  assert.match(container.innerHTML, /viewBox="0 0 100 100"/);
  root.unmount();
});
