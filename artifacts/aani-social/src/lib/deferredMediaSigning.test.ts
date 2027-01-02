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
const ioInstances: Array<{ trigger: (intersecting: boolean) => void; observer: any }> = [];
class MockIntersectionObserver {
  cb: IOCallback;
  disconnected = false;
  constructor(cb: IOCallback) {
    this.cb = cb;
    const entry = {
      trigger: (intersecting: boolean) => cb([{ isIntersecting: intersecting }], this),
      observer: this,
    };
    ioInstances.push(entry);
  }
  observe() {}
  disconnect() { this.disconnected = true; }
  unobserve() {}
}
(globalThis as any).IntersectionObserver = MockIntersectionObserver;

const require = createRequire(import.meta.url);
const React = require('react');
(globalThis as any).React = React;
const { createRoot } = require('react-dom/client');
const { act } = require('react');

// تتبع استدعاءات useMediaUrlState لإثبات أن التوقيع لا يبدأ قبل التقاطع.
const mediaAccessPath = require.resolve('../lib/mediaAccess');
const realMediaAccess = require(mediaAccessPath);
const maCalls = { useMediaUrlState: 0, useMediaUrl: 0, args: [] as any[], urlArgs: [] as any[] };
const trackedMediaAccess: any = {};
for (const key of Object.keys(realMediaAccess)) {
  if (key === 'useMediaUrlState') {
    trackedMediaAccess[key] = (...args: any[]) => {
      maCalls.useMediaUrlState += 1;
      maCalls.args.push(args);
      return realMediaAccess[key](...args);
    };
  } else if (key === 'useMediaUrl') {
    trackedMediaAccess[key] = (...args: any[]) => {
      maCalls.useMediaUrl += 1;
      maCalls.urlArgs.push(args);
      return realMediaAccess[key](...args);
    };
  } else {
    trackedMediaAccess[key] = realMediaAccess[key];
  }
}
require.cache[mediaAccessPath].exports = trackedMediaAccess;

const SignedMedia = require('../components/SignedMedia');
const AvatarMod = require('../components/Avatar');
const ProfileAvatarMod = require('../components/ProfileAvatar');
const { useDeferredVisibility } = require('../hooks/useDeferredVisibility');

function resetIo() { ioInstances.length = 0; }
function resetMa() { maCalls.useMediaUrlState = 0; maCalls.useMediaUrl = 0; maCalls.args = []; maCalls.urlArgs = []; }

test('deferred: SignedImage shows pending placeholder before visibility', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();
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
  resetMa();
  act(() => {
    root.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/img.jpg', alt: 'x' }));
  });
  assert.ok(maCalls.useMediaUrlState > 0, 'المسار الفوري يبدأ التوقيع فوراً');
  root.unmount();
});

test('Avatar deferred renders DefaultAvatar placeholder before visibility', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(AvatarMod.default, { profile: { avatar_url: 'https://example.com/a.jpg' }, deferUntilVisible: true }));
  });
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

// اختبار Hook حقيقي: انتقال حسب التقاطع، وإعادة ضبط عند تغير src، وتنظيف عند unmount.
test('hook: useDeferredVisibility transitions on intersection and resets on src change', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();

  function HookComp(props: any) {
    const ref = React.useRef(null);
    const visible = useDeferredVisibility(ref, props.defer, props.src);
    return React.createElement('span', { ref, 'data-visible': String(visible) }, visible ? 'visible' : 'hidden');
  }

  const beforeFirst = ioInstances.length;
  act(() => {
    root.render(React.createElement(HookComp, { src: 'a', defer: true }));
  });
  assert.match(container.innerHTML, /data-visible="false"/, 'أول render مؤجل = غير ظاهر');

  const obs0 = ioInstances[beforeFirst];
  assert.ok(obs0, 'observer created');

  // trigger(false) لا يغيّر
  act(() => { obs0.trigger(false); });
  assert.match(container.innerHTML, /data-visible="false"/, 'trigger(false) لا يغيّر');

  // trigger(true) داخل act يجعله true
  act(() => { obs0.trigger(true); });
  assert.match(container.innerHTML, /data-visible="true"/, 'trigger(true) يجعله ظاهراً');

  // تغيير src مع بقاء المكوّن: يعود false فوراً
  const beforeSecond = ioInstances.length;
  act(() => {
    root.render(React.createElement(HookComp, { src: 'b', defer: true }));
  });
  assert.match(container.innerHTML, /data-visible="false"/, 'src جديد = غير ظاهر فوراً');

  // trigger(true) على observer القديم لا يجعل الجديد ظاهراً
  act(() => { obs0.trigger(true); });
  assert.match(container.innerHTML, /data-visible="false"/, 'observer قديم لا يؤثر');

  // trigger(true) على observer الجديد يجعله ظاهراً
  const obs1 = ioInstances[beforeSecond];
  assert.ok(obs1, 'new observer created');
  act(() => { obs1.trigger(true); });
  assert.match(container.innerHTML, /data-visible="true"/, 'observer جديد يجعله ظاهراً');

  // unmount: disconnect
  const lastObs = ioInstances[ioInstances.length - 1];
  root.unmount();
  assert.equal(lastObs.observer.disconnected, true, 'disconnect عند unmount');
});

// SignedImage مؤجل: لا توقيع قبل التقاطع، وبعد التقاطع يبدأ، وغير المؤجل فوري.
test('SignedImage deferred: no signing before intersection, starts after, eager immediate', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();
  resetMa();

  // مؤجل: قبل التقاطع
  act(() => {
    root.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/img.jpg', deferUntilVisible: true, alt: 'x' }));
  });
  const before = maCalls.useMediaUrlState;
  assert.match(container.innerHTML, /data-aani-media-state="pending"/);
  // لم يبدأ التوقيع (wrapper لا ينشئ SignedImageImmediate)
  assert.equal(maCalls.useMediaUrlState, before, 'لا توقيع قبل التقاطع');
  // before count should be 0 baseline
  assert.equal(before, 0, 'baseline 0');

  // التقاطع -> يبدأ المسار
  const obs = ioInstances[ioInstances.length - 1];
  act(() => { obs.trigger(true); });
  assert.ok(maCalls.useMediaUrlState > 0, 'بعد التقاطع يبدأ التوقيع');

  root.unmount();

  // غير مؤجل: فوري
  container.innerHTML = '';
  const root2 = createRoot(container);
  resetMa();
  act(() => {
    root2.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/img2.jpg', alt: 'y' }));
  });
  assert.ok(maCalls.useMediaUrlState > 0, 'deferUntilVisible=false فوري');
  root2.unmount();
});

// SignedVideo مؤجل: لا توقيع src/poster قبل التقاطع (بما في ذلك poster).
test('SignedVideo deferred: no signing of src or poster before intersection', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();
  resetMa();

  act(() => {
    root.render(React.createElement(SignedMedia.SignedVideo, { src: 'https://example.com/v.mp4', poster: 'https://example.com/p.jpg', deferUntilVisible: true }));
  });
  assert.equal(maCalls.useMediaUrlState, 0, 'لا توقيع قبل التقاطع (src+poster)');

  const obs = ioInstances[ioInstances.length - 1];
  act(() => { obs.trigger(true); });
  assert.ok(maCalls.useMediaUrlState >= 2, 'بعد التقاطع: src و poster');

  root.unmount();
});

// تغيير src: لا يعاد استخدام نتيجة الرؤية السابقة.
test('deferred src change: previous visibility not reused', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();
  resetMa();

  act(() => {
    root.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/a.jpg', deferUntilVisible: true, alt: 'x' }));
  });
  const obs0 = ioInstances[ioInstances.length - 1];
  act(() => { obs0.trigger(true); });
  assert.ok(maCalls.useMediaUrlState > 0);

  // تغيير src -> placeholder، ولا توقيع جديد حتى التقاطع
  const before = maCalls.useMediaUrlState;
  act(() => {
    root.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/b.jpg', deferUntilVisible: true, alt: 'x' }));
  });
  assert.match(container.innerHTML, /data-aani-media-state="pending"/);
  // old observer trigger must not help
  act(() => { obs0.trigger(true); });
  assert.match(container.innerHTML, /data-aani-media-state="pending"/);
  assert.equal(maCalls.useMediaUrlState, before, 'لا توقيع جديد قبل التقاطع');

  const obs1 = ioInstances[ioInstances.length - 1];
  act(() => { obs1.trigger(true); });
  assert.ok(maCalls.useMediaUrlState > before, 'بعد التقاطع يبدأ');

  root.unmount();
});

// unmount cleans up observer
test('deferred unmount cleans up observer', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();

  act(() => {
    root.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/img.jpg', deferUntilVisible: true, alt: 'x' }));
  });
  const obs = ioInstances[ioInstances.length - 1];
  root.unmount();
  assert.equal(obs.observer.disconnected, true, 'observer disconnected on unmount');
});

// SignedVideo eager: starts signing src and poster immediately, no observer.
test('SignedVideo eager: starts signing src and poster immediately', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();
  resetMa();
  const beforeIo = ioInstances.length;
  act(() => {
    root.render(React.createElement(SignedMedia.SignedVideo, { src: 'https://example.com/v.mp4', poster: 'https://example.com/p.jpg', deferUntilVisible: false }));
  });
  assert.ok(maCalls.useMediaUrlState >= 2, 'src و poster يُوقَّعان فوراً');
  const srcArgs = maCalls.args.map((a: any) => a[0]);
  assert.ok(srcArgs.includes('https://example.com/v.mp4'), 'وسيط src متبّع');
  assert.ok(srcArgs.includes('https://example.com/p.jpg'), 'وسيط poster متبّع');
  assert.equal(ioInstances.length, beforeIo, 'لا IntersectionObserver في المسار الفوري');
  root.unmount();
});

// SignedImage deferred layout: observed element carries layout props.
test('SignedImage deferred layout: observed element carries layout props', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();
  const className = 'absolute inset-0 h-full w-full object-cover';
  act(() => {
    root.render(React.createElement(SignedMedia.SignedImage, { src: 'https://example.com/img.jpg', deferUntilVisible: true, alt: 'x', className, style: { width: '100%' } }));
  });
  const el = container.querySelector('[data-aani-media-state="pending"]');
  assert.ok(el, 'عنصر انتظار موجود');
  assert.equal(el!.tagName, 'IMG', 'عنصر المراقبة هو img نفسه');
  assert.ok(String(el!.className).includes('absolute inset-0 h-full w-full object-cover'), 'className محفوظ');
  assert.equal((el as any).style.width, '100%', 'style محفوظ');
  assert.equal(container.querySelector('span > img[data-aani-media-state="pending"]'), null, 'لا غلاف span منفصل');
  root.unmount();
});

// SignedVideo deferred layout.
test('SignedVideo deferred layout: retains box and defers signing', () => {
  const container = document.getElementById('root')!;

  // case with className and style
  container.innerHTML = '';
  let root = createRoot(container);
  resetIo();
  resetMa();
  const className = 'absolute inset-0 h-full w-full object-cover';
  act(() => {
    root.render(React.createElement(SignedMedia.SignedVideo, { src: 'https://example.com/v.mp4', poster: 'https://example.com/p.jpg', deferUntilVisible: true, className, style: { objectFit: 'cover' } }));
  });
  let el = container.querySelector('[data-aani-media-state="pending"]');
  assert.ok(el, 'عنصر انتظار موجود');
  assert.equal(el!.tagName, 'VIDEO', 'عنصر المراقبة video');
  assert.ok(String(el!.className).includes('absolute inset-0 h-full w-full object-cover'), 'className محفوظ');
  assert.equal(maCalls.useMediaUrlState, 0, 'لا توقيع قبل التقاطع');
  const obs = ioInstances[ioInstances.length - 1];
  act(() => { obs.trigger(true); });
  assert.ok(maCalls.useMediaUrlState >= 2, 'بعد التقاطع: src و poster');
  root.unmount();

  // SharedPostPreview case without className/style
  container.innerHTML = '';
  root = createRoot(container);
  resetIo();
  resetMa();
  act(() => {
    root.render(React.createElement(SignedMedia.SignedVideo, { src: 'https://example.com/v.mp4', poster: 'https://example.com/p.jpg', deferUntilVisible: true, 'aria-label': 'فيديو من المشاركة' }));
  });
  el = container.querySelector('[data-aani-media-state="pending"]');
  assert.ok(el, 'عنصر انتظار موجود (preview)');
  assert.equal(el!.tagName, 'VIDEO', 'عنصر المراقبة video (preview)');
  assert.equal(maCalls.useMediaUrlState, 0, 'لا توقيع قبل التقاطع (preview)');
  const obs2 = ioInstances[ioInstances.length - 1];
  act(() => { obs2.trigger(true); });
  assert.ok(maCalls.useMediaUrlState >= 2, 'بعد التقاطع (preview)');
  root.unmount();
});

// Avatar deferred.
test('Avatar deferred: no useMediaUrl before intersection, starts after', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();
  resetMa();
  act(() => {
    root.render(React.createElement(AvatarMod.default, { profile: { avatar_url: 'https://example.com/a.jpg' }, deferUntilVisible: true }));
  });
  assert.equal(maCalls.useMediaUrl, 0, 'لا توقيع قبل التقاطع');
  const obs = ioInstances[ioInstances.length - 1];
  act(() => { obs.trigger(true); });
  assert.ok(maCalls.useMediaUrl > 0, 'بعد التقاطع يبدأ التوقيع');
  root.unmount();
});

// ProfileAvatar deferred: single observer, no signing before intersection.
test('ProfileAvatar deferred: single observer and deferred signing', () => {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const root = createRoot(container);
  resetIo();
  resetMa();
  const beforeIo = ioInstances.length;
  act(() => {
    root.render(React.createElement(ProfileAvatarMod.default, { src: 'https://example.com/a.jpg', deferUntilVisible: true }));
  });
  assert.equal(maCalls.useMediaUrlState, 0, 'لا توقيع SignedImage قبل التقاطع');
  // single observer added
  assert.equal(ioInstances.length - beforeIo, 1, 'مراقب واحد فقط');
  const obs = ioInstances[ioInstances.length - 1];
  act(() => { obs.trigger(true); });
  assert.ok(maCalls.useMediaUrlState > 0, 'بعد التقاطع يبدأ التوقيع');
  root.unmount();
});

after(() => { dom.window.close(); setTimeout(() => process.exit(0), 50); });
