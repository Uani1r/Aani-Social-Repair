import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(
  resolve(process.cwd(), 'src/components/PopularityGiftsSheet.tsx'),
  'utf8',
);

test('PopularityGiftsSheet uses useRef for onPopularityChange (stable refresh)', () => {
  assert.match(source, /useRef/);
  assert.match(source, /onPopularityChangeRef/);
});

test('refresh accepts silent option and does not toggle loading on silent', () => {
  assert.match(source, /options\?\s*:\s*\{\s*silent\?\s*:\s*boolean\s*\}/);
  assert.match(source, /if \(!silent\) setLoading\(true\)/);
  assert.match(source, /if \(active && !silent\) setLoading\(false\)/);
});

test('refresh does not clear items or close the log', () => {
  // setItems([]) occurs only once, in the open effect — never inside refresh.
  const clearCount = (source.match(/setItems\(\[\]\)/g) || []).length;
  assert.equal(clearCount, 1);
  // setShowLog(false) inside refresh would close the log on every refresh; ensure
  // any setShowLog(false) appears before the refresh definition (open effect).
  const refreshIndex = source.indexOf('const refresh = useCallback');
  const setShowLogIndex = source.indexOf('setShowLog(false)');
  assert.ok(setShowLogIndex < refreshIndex);
});

test('Realtime subscription on gift_transactions INSERT filtered by recipient_id', () => {
  assert.match(source, /postgres_changes/);
  assert.match(source, /gift_transactions/);
  assert.match(source, /recipient_id=eq\./);
  assert.match(source, /removeChannel/);
});

test('freeGiftAccess fetched via aani_can_send_gifts_free RPC (fail-closed)', () => {
  assert.match(source, /aani_can_send_gifts_free/);
  assert.match(source, /setFreeGiftAccess\(false\)/);
});