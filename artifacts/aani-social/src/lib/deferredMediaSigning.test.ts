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
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type IOCallback = (entries: any[], observer: any) => void;
const ioInstances: Array<{ trigger: (intersecting: boolean) => void }> = [];
class MockIntersectionObserver {
  cb: IOCallback;
  constructor(cb: IOCallback) {
    this.cb = cb;
    ioInstances.push({ trigger: (intersecting: boolean) => cb([{ isIntersecting: intersecting }], this) });
  }
  observe() {}
  disconnect() {}
  unobserve() {}
}
(globalThis as any).IntersectionObserver = MockIntersectionObserver;

const require = createRequire(import.meta.url);
const React = require('react');
(globalThis as any).React = React;
const { createRoot } = require('react-dom/client');
const { act } = require('react');

const SignedMedia = require('../components/SignedMedia');
const AvatarMod = require('../components/Avatar');
const ProfileAvatarMod = require('../components/ProfileAvatar');

test('deferred: SignedImage shows pending placeholder before visibility', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/img.jpg', deferUntilVisible: true, alt: 'x' }));
  });
  assert.match(container.innerHTML, /data-aani-media-state="pending"/);
  root.unmount();
});

test('eager: SignedImage renders without deferral', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/img.jpg', alt: 'x' }));
  });
  root.unmount();
});

test('Avatar deferred renders DefaultAvatar placeholder before visibility', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(AvatarMod.default, { profile: { avatar_url: 'https://example.com/a.jpg' }, deferUntilVisible: true }));
  });
  // DefaultAvatar svg present
  assert.match(container.innerHTML, /viewBox="0 0 100 100"/);
  root.unmount();
});

test('ProfileAvatar deferred renders DefaultAvatar before visibility', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ProfileAvatarMod.default, { src: 'https://example.com/a.jpg', deferUntilVisible: true }));
  });
  assert.match(container.innerHTML, /viewBox="0 0 100 100"/);
  root.unmount();
});

after(() => { dom.window.close(); setTimeout(() => process.exit(0), 50); });