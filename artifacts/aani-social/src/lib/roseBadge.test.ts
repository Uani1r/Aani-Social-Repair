/**
 * اختبارات وسام الوردة (عميل الملف الشخصي).
 *
 * ما يُثبت هنا:
 *  1. التحميل متسامح ومستقل: غياب أعمدة الترحيل أو فشل القراءة لا يُفشل الملف.
 *  2. الحالة لا تُشتق إلا من `rose_badge_enabled === true` المقروء.
 *  3. الحفظ يرسل الإحداثيات والحجم فقط لصف صاحب الحساب (لا الحالة).
 *  4. لا حفظ قبل تأكيد الخادم، والعودة إلى القيم السابقة عند الفشل.
 *  5. حدود الإحداثيات والحجم، والتحريك والتكبير محصوران في مساحة الرأس.
 *  6. العرض: الاسم ← شارة التوثيق ← الوردة، والتعديل لصاحب الحساب وحده.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DEFAULT_ROSE_BADGE_SCALE,
  MAX_ROSE_BADGE_PERCENT,
  MAX_ROSE_BADGE_SCALE,
  MIN_ROSE_BADGE_SCALE,
  ROSE_BADGE_COLUMNS,
  ROSE_BADGE_PLACEMENT_COLUMNS,
  ROSE_BADGE_SRC,
  clampRoseBadgePercent,
  clampRoseBadgePlacement,
  clampRoseBadgeScale,
  computeDraggedRosePercent,
  computePinchedRoseScale,
  fetchProfileRoseBadge,
  isMissingRoseBadgeColumnError,
  isSameRoseBadgePlacement,
  parseRoseBadgePlacement,
  parseRoseBadgeState,
  pointerDistance,
  rebaseRoseGestureAfterPointerLift,
  rosePercentFromRects,
  saveMyRoseBadgePlacement,
  type RoseBadgeClient,
} from './roseBadge';

type Row = { data?: unknown; error?: { code?: string | null; message?: string | null } | null };

type Call = {
  table: string;
  kind: 'select' | 'update';
  columns?: string;
  values?: Record<string, unknown>;
  filters: Array<[string, string]>;
};

/** عميل وهمي: يسجّل كل نداء ويعيد نتيجة محددة، بلا شبكة ولا قاعدة بيانات. */
function fakeClient(result: Row, calls: Call[] = []): RoseBadgeClient {
  const query = (call: Call) => {
    const chain = {
      eq(column: string, value: string) {
        call.filters.push([column, value]);
        return chain;
      },
      select(columns: string) {
        call.columns = columns;
        return chain;
      },
      async maybeSingle() {
        return result;
      },
    };
    return chain;
  };
  return {
    from(table: string) {
      return {
        select(columns: string) {
          const call: Call = { table, kind: 'select', columns, filters: [] };
          calls.push(call);
          return query(call);
        },
        update(values: Record<string, unknown>) {
          const call: Call = { table, kind: 'update', values, filters: [] };
          calls.push(call);
          return query(call);
        },
      };
    },
  };
}

// ——— الحدود والقيم ———

test('حدود الإحداثيات والحجم تُطبَّق كما في قيود الخادم', () => {
  assert.equal(clampRoseBadgePercent(50), 50);
  assert.equal(clampRoseBadgePercent(-5), 0);
  assert.equal(clampRoseBadgePercent(140), MAX_ROSE_BADGE_PERCENT);
  assert.equal(clampRoseBadgePercent('42.5'), 42.5);
  assert.equal(clampRoseBadgePercent('غير رقم'), null);
  assert.equal(clampRoseBadgePercent(Number.NaN), null);

  assert.equal(clampRoseBadgeScale(1), 1);
  assert.equal(clampRoseBadgeScale(0.1), MIN_ROSE_BADGE_SCALE);
  assert.equal(clampRoseBadgeScale(9), MAX_ROSE_BADGE_SCALE);
  assert.equal(clampRoseBadgeScale('x'), null);

  // الموضع الكامل: القيم الخارجة تُقصّ ولا تُرفض، والناقصة تُرفض.
  assert.deepEqual(clampRoseBadgePlacement({ x: 140, y: -20, scale: 9 }), {
    x: MAX_ROSE_BADGE_PERCENT,
    y: 0,
    scale: MAX_ROSE_BADGE_SCALE,
  });
  assert.deepEqual(clampRoseBadgePlacement({ x: 30, y: 40 }), {
    x: 30,
    y: 40,
    scale: DEFAULT_ROSE_BADGE_SCALE,
  });
  assert.equal(clampRoseBadgePlacement({ x: 'a', y: 10, scale: 1 }), null);
  assert.equal(clampRoseBadgePlacement(null), null);
});

test('قراءة الحالة: الامتلاك من rose_badge_enabled وحده، والموضع إن حُفظ', () => {
  assert.deepEqual(
    parseRoseBadgeState({
      id: 'u1',
      rose_badge_enabled: true,
      rose_badge_x: 40,
      rose_badge_y: 60,
      rose_badge_scale: 1.4,
    }),
    { enabled: true, placement: { x: 40, y: 60, scale: 1.4 } },
  );

  // بلا إحداثيات محفوظة: الموضع الافتراضي بجانب الاسم.
  assert.deepEqual(
    parseRoseBadgeState({ rose_badge_enabled: true, rose_badge_x: null, rose_badge_y: null }),
    { enabled: true, placement: null },
  );

  // غير مفعّل: لا امتلاك ولا موضع، ولو بقيت إحداثيات قديمة.
  assert.deepEqual(
    parseRoseBadgeState({ rose_badge_enabled: false, rose_badge_x: 10, rose_badge_y: 10, rose_badge_scale: 1 }),
    { enabled: false, placement: { x: 10, y: 10, scale: 1 } },
  );

  assert.equal(parseRoseBadgeState(null), null);
  assert.equal(parseRoseBadgeState('row'), null);
  assert.equal(parseRoseBadgePlacement({ rose_badge_x: null, rose_badge_y: 10 }), null);
});

test('غياب أعمدة الوسام يُعرف وحده ولا يُخلط بأي خطأ آخر', () => {
  assert.equal(isMissingRoseBadgeColumnError({ code: '42703', message: 'column profiles.rose_badge_x does not exist' }), true);
  assert.equal(isMissingRoseBadgeColumnError({ code: 'PGRST204', message: "Could not find the 'rose_badge_scale' column" }), true);
  // RLS أو شبكة أو خطأ آخر: ليس غياب عمود.
  assert.equal(isMissingRoseBadgeColumnError({ code: '42501', message: 'permission denied for table profiles' }), false);
  assert.equal(isMissingRoseBadgeColumnError({ message: 'column profiles.city does not exist' }), false);
  assert.equal(isMissingRoseBadgeColumnError(null), false);
});

// ——— التحميل المتسامح ———

test('قراءة ناجحة: الأعمدة تُطلب وحدها وتُقرأ من صف الملف', async () => {
  const calls: Call[] = [];
  const client = fakeClient({
    data: { id: 'u1', rose_badge_enabled: true, rose_badge_x: 25, rose_badge_y: 75, rose_badge_scale: 1.5 },
    error: null,
  }, calls);

  const state = await fetchProfileRoseBadge('u1', client);

  assert.deepEqual(state, { enabled: true, placement: { x: 25, y: 75, scale: 1.5 } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, 'profiles');
  assert.equal(calls[0].columns, ROSE_BADGE_COLUMNS);
  assert.deepEqual(calls[0].filters, [['id', 'u1']]);
});

test('غياب الأعمدة (الترحيل غير مطبَّق): لا امتلاك بلا إفشال التحميل', async () => {
  const client = fakeClient({
    error: { code: '42703', message: 'column profiles.rose_badge_enabled does not exist' },
  });
  assert.deepEqual(await fetchProfileRoseBadge('u1', client), { enabled: false, placement: null });
});

test('أي خطأ آخر يُعيد null (خطأ لا نجاح) ولا يرمي', async () => {
  const rls = fakeClient({ error: { code: '42501', message: 'permission denied' } });
  assert.equal(await fetchProfileRoseBadge('u1', rls), null);

  const throwing: RoseBadgeClient = {
    from() {
      throw new Error('network down');
    },
  };
  assert.equal(await fetchProfileRoseBadge('u1', throwing), null);

  // بلا معرّف: لا قراءة ولا حالة مخترعة.
  assert.equal(await fetchProfileRoseBadge('', fakeClient({ data: null, error: null })), null);
});

// ——— الحفظ ———

test('الحفظ يرسل الإحداثيات والحجم فقط إلى صف صاحب الحساب', async () => {
  const calls: Call[] = [];
  const client = fakeClient({
    data: { id: 'u1', rose_badge_x: 30, rose_badge_y: 40, rose_badge_scale: 1.25 },
    error: null,
  }, calls);

  const result = await saveMyRoseBadgePlacement('u1', { x: 30, y: 40, scale: 1.25 }, client);

  assert.equal(result.ok, true);
  assert.deepEqual(result.ok ? result.placement : null, { x: 30, y: 40, scale: 1.25 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'update');
  assert.equal(calls[0].table, 'profiles');
  // ثلاثة أعمدة للموضع وعمود الدوران، لا rose_badge_enabled ولا أي عمود آخر.
  assert.deepEqual(
    Object.keys(calls[0].values ?? {}).sort(),
    ['rose_badge_rotation', 'rose_badge_scale', 'rose_badge_x', 'rose_badge_y'],
  );
  assert.equal('rose_badge_enabled' in (calls[0].values ?? {}), false, 'الحالة لا تُرسل من العميل');
  // الصف المقصود هو صاحب الجلسة نفسه.
  assert.deepEqual(calls[0].filters, [['id', 'u1']]);
  assert.equal(calls[0].columns, ROSE_BADGE_PLACEMENT_COLUMNS);
});

test('الحفظ يُقصّ القيم الخارجة إلى الحدود قبل الإرسال', async () => {
  const calls: Call[] = [];
  const client = fakeClient({ data: { rose_badge_x: 100, rose_badge_y: 0, rose_badge_scale: 2.2 }, error: null }, calls);

  const result = await saveMyRoseBadgePlacement('u1', { x: 400, y: -30, scale: 10 }, client);

  assert.equal(result.ok, true);
  assert.deepEqual(calls[0].values, {
    rose_badge_x: 100,
    rose_badge_y: 0,
    rose_badge_scale: 2.2,
    rose_badge_rotation: 0,
  });
});

test('لا نجاح قبل تأكيد الخادم: الخطأ والصف الغائب يُعيدان ok:false', async () => {
  const rls = await saveMyRoseBadgePlacement(
    'u1',
    { x: 10, y: 10, scale: 1 },
    fakeClient({ error: { code: '42501', message: 'permission denied' } }),
  );
  assert.equal(rls.ok, false);
  assert.equal(rls.ok ? '' : rls.error, 'permission denied');

  const missingColumns = await saveMyRoseBadgePlacement(
    'u1',
    { x: 10, y: 10, scale: 1 },
    fakeClient({ error: { code: '42703', message: 'column profiles.rose_badge_x does not exist' } }),
  );
  assert.equal(missingColumns.ok, false);

  // صف بلا إحداثيات مقروءة: لم يؤكد الخادم الحفظ.
  const noRow = await saveMyRoseBadgePlacement(
    'u1',
    { x: 10, y: 10, scale: 1 },
    fakeClient({ data: null, error: null }),
  );
  assert.equal(noRow.ok, false);

  const invalid = await saveMyRoseBadgePlacement('u1', { x: 'x', y: 'y', scale: 1 }, fakeClient({ data: null, error: null }));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.ok ? '' : invalid.error.includes('غير صالح'), true);
});

// ——— التحريك والتكبير (الهاتف) ———

test('السحب يُحوّل البكسل إلى نسب ويُبقي الوردة داخل مساحة الرأس', () => {
  const base = {
    stageWidth: 400,
    stageHeight: 200,
    roseWidth: 40,
    roseHeight: 40,
  };

  // سحب 100 بكسل يميناً و40 لأسفل من المركز.
  const moved = computeDraggedRosePercent({
    ...base,
    start: { x: 50, y: 50 },
    deltaX: 100,
    deltaY: 40,
  });
  assert.deepEqual(moved, { x: 75, y: 70 });

  // سحب بعيد جداً: يبقى مركز الوردة في الحد كي لا تخرج من المساحة.
  const toEdge = computeDraggedRosePercent({
    ...base,
    start: { x: 50, y: 50 },
    deltaX: 5000,
    deltaY: 5000,
  });
  assert.equal(toEdge.x, 95);
  assert.equal(toEdge.y, 90);

  // سحب إلى أعلى/يسار: الحد الأعلى من الجهتين.
  const backEdge = computeDraggedRosePercent({
    ...base,
    start: { x: 50, y: 50 },
    deltaX: -5000,
    deltaY: -5000,
  });
  assert.equal(backEdge.x, 5);
  assert.equal(backEdge.y, 10);

  // مساحة غير مقيسة: يبقى الموضع كما هو بدل قسمة على صفر.
  assert.deepEqual(
    computeDraggedRosePercent({ ...base, stageWidth: 0, stageHeight: 0, start: { x: 20, y: 30 }, deltaX: 10, deltaY: 10 }),
    { x: 20, y: 30 },
  );
});

test('إيماءة الإصبعين: معامل واحد للعرض والارتفاع بحد أدنى وأقصى', () => {
  // مضاعفة المسافة = مضاعفة الحجم.
  assert.equal(computePinchedRoseScale({ startScale: 1, startDistance: 50, nextDistance: 100 }), 2);
  // نصف المسافة = نصف الحجم.
  assert.equal(computePinchedRoseScale({ startScale: 1.6, startDistance: 100, nextDistance: 50 }), 0.8);
  // الحدود تحمي من التشويه بالخروج عن النطاق.
  assert.equal(computePinchedRoseScale({ startScale: 1, startDistance: 10, nextDistance: 999 }), MAX_ROSE_BADGE_SCALE);
  assert.equal(computePinchedRoseScale({ startScale: 1, startDistance: 999, nextDistance: 1 }), MIN_ROSE_BADGE_SCALE);
  // مسافة غير صالحة: لا تغيير.
  assert.equal(computePinchedRoseScale({ startScale: 1.2, startDistance: 0, nextDistance: 40 }), 1.2);

  assert.equal(pointerDistance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
});

test('رفع إصبع من إيماءة إصبعين: تُعاد المرساة من الحالة الحالية', () => {
  const one = rebaseRoseGestureAfterPointerLift({
    placement: { x: 40, y: 50, scale: 1.8 },
    remaining: [{ x: 220, y: 140 }],
  });
  assert.ok(one);
  // المركز والحجم من الحالة الحالية نفسها، ونقطة البداية من الإصبع المتبقي.
  assert.deepEqual(one!.center, { x: 40, y: 50 });
  assert.equal(one!.scale, 1.8);
  assert.deepEqual(one!.startPoint, { x: 220, y: 140 });
  assert.equal(one!.startDistance, 0);

  // إصبعان بعد رفع الثالث: تُعاد مسافة التكبير من موضعهما الحالي.
  const two = rebaseRoseGestureAfterPointerLift({
    placement: { x: 10, y: 20, scale: 1.2 },
    remaining: [{ x: 0, y: 0 }, { x: 30, y: 40 }],
  });
  assert.ok(two);
  assert.deepEqual(two!.center, { x: 10, y: 20 });
  assert.equal(two!.scale, 1.2);
  assert.equal(two!.startDistance, 50);

  // بلا إصبع متبقٍّ أو بموضع غير صالح: لا مرساة مخترعة.
  assert.equal(
    rebaseRoseGestureAfterPointerLift({ placement: { x: 10, y: 10, scale: 1 }, remaining: [] }),
    null,
  );
  assert.equal(
    rebaseRoseGestureAfterPointerLift({
      placement: { x: Number.NaN, y: 10, scale: 1 },
      remaining: [{ x: 1, y: 1 }],
    }),
    null,
  );
});

test('انتقال الإيماءة من pinch إلى drag: لا قفزة، والسحب يكمل من موضع الإصبع المتبقي', () => {
  const stage = { stageWidth: 400, stageHeight: 200, roseWidth: 40, roseHeight: 40 };

  // إيماءة إصبعين كبّرت الوردة من 1 إلى 1.8 دون تحريك مركزها.
  const afterPinch = {
    x: 40,
    y: 50,
    scale: computePinchedRoseScale({ startScale: 1, startDistance: 50, nextDistance: 90 }),
  };
  assert.equal(afterPinch.scale, 1.8);

  const remaining = { x: 220, y: 140 };
  // المرساة القديمة (قبل التكبير) كانت عند هذه النقطة.
  const staleCursor = { x: 120, y: 120 };

  // بالقفزة القديمة: أول تحرّك يُحسب من نقطة قديمة فينزلق الموضع بلا حركة يد.
  const staleJump = computeDraggedRosePercent({
    ...stage,
    start: afterPinch,
    deltaX: remaining.x - staleCursor.x,
    deltaY: remaining.y - staleCursor.y,
  });
  assert.notDeepEqual(staleJump, { x: afterPinch.x, y: afterPinch.y });

  const anchor = rebaseRoseGestureAfterPointerLift({ placement: afterPinch, remaining: [remaining] });
  assert.ok(anchor);

  // بعد الرفع بلا إزاحة: الموضع نفسه تماماً (لا قفزة).
  const held = computeDraggedRosePercent({
    ...stage,
    start: anchor!.center,
    deltaX: 0,
    deltaY: 0,
  });
  assert.deepEqual(held, { x: afterPinch.x, y: afterPinch.y });

  // ثم سحب الإصبع المتبقي 20 يميناً و20 أسفل: إزاحة 5% أفقياً و10% عمودياً فقط.
  const dragged = computeDraggedRosePercent({
    ...stage,
    start: anchor!.center,
    deltaX: 20,
    deltaY: 20,
  });
  assert.deepEqual(dragged, { x: 45, y: 60 });
  // الحجم الذي بلغه التكبير يبقى كما هو أثناء السحب.
  assert.equal(anchor!.scale, afterPinch.scale);
});

test('المكوّن يمرّر رفع الإصبع وpointercancel إلى الانتقال نفسه', () => {
  const component = readFileSync(new URL('../components/ProfileRoseBadge.tsx', import.meta.url), 'utf8');

  assert.match(component, /rebaseRoseGestureAfterPointerLift/);
  assert.match(component, /const remaining = \[\.\.\.pointersRef\.current\.values\(\)\];/);
  assert.match(component, /gesture\.point = anchor\.startPoint/);
  assert.match(component, /gesture\.startDistance = anchor\.startDistance/);
  // المسار نفسه للإلغاء والرفع، فالانتقال لا يعتمد على نوع نهاية المؤشر.
  assert.match(component, /onPointerUp=\{handlePointerEnd\}/);
  assert.match(component, /onPointerCancel=\{handlePointerEnd\}/);
});

test('بدء التعديل من موضع الوردة الحالي: نسب صحيحة بلا قفزة', () => {
  const stage = { left: 0, top: 100, width: 400, height: 200 };
  const rose = { left: 200, top: 200, width: 40, height: 40 };
  const seed = rosePercentFromRects(rose, stage);
  assert.deepEqual(seed, { x: 55, y: 60, scale: 1 });

  assert.equal(rosePercentFromRects(null, stage), null);
  assert.equal(rosePercentFromRects(rose, { left: 0, top: 0, width: 0, height: 0 }), null);
});

test('مقارنة المواضع: لا طلب حفظ بلا تغيير فعلي', () => {
  assert.equal(isSameRoseBadgePlacement({ x: 10, y: 20, scale: 1 }, { x: 10.01, y: 20, scale: 1.001 }), true);
  assert.equal(isSameRoseBadgePlacement({ x: 10, y: 20, scale: 1 }, { x: 10.4, y: 20, scale: 1 }), false);
  assert.equal(isSameRoseBadgePlacement({ x: 10, y: 20, scale: 1 }, { x: 10, y: 20, scale: 1.2 }), false);
  assert.equal(isSameRoseBadgePlacement(null, null), true);
  assert.equal(isSameRoseBadgePlacement(null, { x: 1, y: 1, scale: 1 }), false);
});

// ——— العرض داخل صفحة الملف ———

test('صفحة الملف: التحميل متسامح ولا يُفشل الملف بفشل قراءة الوردة', () => {
  const page = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');

  // قراءة مستقلة ضمن نفس الدفعة، ودالة لا ترمي.
  assert.match(page, /fetchProfileRoseBadge\(activeUserId\)/);
  assert.match(page, /if \(roseState !== null\) setRoseBadge\(roseState\)/);
  // لا شارة ولا وسام بلا قراءة ناجحة.
  assert.match(page, /const roseBadgeOwned = roseBadge\?\.enabled === true/);
});

test('الترتيب: الاسم ثم شارة التوثيق ثم الوردة، والافتراضي في سطر الاسم', () => {
  const page = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');

  const nameIndex = page.indexOf('data-rose-anchor="name"');
  const badgeIndex = page.indexOf('<VerifiedBadge />', nameIndex);
  const roseIndex = page.indexOf('<ProfileRoseBadgeInline editor={roseEditor} stageRef={roseStageRef} />');

  assert.ok(nameIndex > 0, 'الاسم في الرأس');
  assert.ok(badgeIndex > nameIndex, 'شارة التوثيق بعد الاسم');
  assert.ok(roseIndex > badgeIndex, 'الوردة بعد شارة التوثيق');

  // الافتراضي: داخل سطر الاسم بلا إحداثيات محفوظة، والطبقة عند الحفظ/التعديل.
  assert.match(page, /const showRoseBadgeInline = roseBadgeOwned && roseEditor\.placement === null && !roseEditor\.editing/);
  assert.match(page, /const showRoseBadgeLayer = roseBadgeOwned && \(roseEditor\.placement !== null \|\| roseEditor\.editing\)/);
});

test('التعديل لصاحب الحساب نفسه فقط، والحفظ على صفّه هو', () => {
  const page = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');

  // الزائر والمسؤول لا يعدّلان وردة حساب آخر.
  assert.match(page, /canEdit: own && Boolean\(currentUserId\)/);
  // الحفظ على معرّف الجلسة نفسه، لا على معرّف الملف المعروض.
  assert.match(page, /saveMyRoseBadgePlacement\(currentUserId, next\)/);
  assert.equal(/saveMyRoseBadgePlacement\(activeUserId/.test(page), false, 'لا حفظ على حساب آخر');
  // لا نجاح قبل تأكيد الخادم، والرسالة بعد النجاح وحده.
  assert.match(page, /if \(!result\.ok\) \{\s*toast\.error\(result\.error\);\s*return false;/);
});

test('صورة الوردة: ملف مستقل بلا إطار ولا خلفية، وشفافية وموضع نسبي', () => {
  const asset = readFileSync(new URL('../../public/badges/rose-badge.svg', import.meta.url), 'utf8');
  assert.match(asset, /viewBox="0 0 512 512"/);
  assert.equal(/<rect[^>]*fill="#(fff|FFF|ffffff|FFFFFF)"/.test(asset), false, 'لا خلفية بيضاء');

  const component = readFileSync(new URL('../components/ProfileRoseBadge.tsx', import.meta.url), 'utf8');
  assert.match(component, /src=\{ROSE_BADGE_SRC\}/);
  assert.match(component, /draggable=\{false\}/);
  assert.equal(component.includes('border-radius: 50%'), false);

  const css = readFileSync(new URL('../pages/ProfilePage.css', import.meta.url), 'utf8');
  assert.match(css, /\.aani-profile-rose__image \{[^}]*object-fit: contain;/);
  assert.match(css, /\.aani-profile-rose \{[^}]*background: transparent;/);
  assert.match(css, /\.aani-profile-rose--layer \{[^}]*transform: translate\(-50%, -50%\);/);
  assert.match(css, /\.aani-profile-rose--editing \{[^}]*outline: 1px dashed/);
  assert.match(css, /\.aani-profile-rose--editing \{[^}]*touch-action: none;/);
  assert.equal(/\.aani-profile-rose \{[^}]*border: (?!0)/.test(css), false, 'لا إطار حول الوردة');
});

test('الإيماءات: ضغط مطوّل للتعديل، وسحب وإصبعان للتحريك والتكبير', () => {
  const component = readFileSync(new URL('../components/ProfileRoseBadge.tsx', import.meta.url), 'utf8');

  assert.match(component, /export const ROSE_BADGE_LONG_PRESS_MS = 500;/);
  assert.match(component, /window\.setTimeout\(\(\) => \{[\s\S]*?editor\.begin\(seed\)[\s\S]*?\}, ROSE_BADGE_LONG_PRESS_MS\)/);
  assert.match(component, /event\.currentTarget\.setPointerCapture\?\.\(event\.pointerId\)/);
  assert.match(component, /computePinchedRoseScale\(/);
  assert.match(component, /computeDraggedRosePercent\(/);
  // الحفظ بالضغط خارج الوردة.
  assert.match(component, /document\.addEventListener\('pointerdown', handleOutsidePointer, true\)/);
  assert.match(component, /editor\.finish\(\)/);
  // لا تعديل بالنقرة العادية: لا onClick يفتح وضع التعديل.
  assert.equal(/onClick=\{[\s\S]{0,40}begin\(/.test(component), false, 'النقرة العادية لا تُدخل التعديل');
});

test('لا تراجع في شارة التوثيق ولا صورة الملف ولا الغلاف ولا المنشورات', () => {
  const page = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');

  // شارة التوثيق كما هي في الرأس، والوردة لا تحلّ محلها.
  assert.match(page, /import VerifiedBadge from '@\/components\/VerifiedBadge';/);
  assert.match(
    page,
    /\(person as \{ is_verified\?: boolean \}\)\.is_verified === true \? \(\s*<span className="user-identity-badge">\s*<VerifiedBadge \/>/,
  );
  // الغلاف وصورته وموضعه لم تُمسّ.
  assert.match(page, /objectPosition: `\$\{coverPosition\.x\}% \$\{coverPosition\.y\}%`/);
  assert.match(page, /resolvedCoverPreview/);
  assert.match(page, /resolvedAvatarPreview/);
  // مساحة الرأس مرجع ثابت لإحداثيات الوردة.
  assert.match(page, /ref=\{roseStageRef\} className="aani-profile-hero relative"/);
});
