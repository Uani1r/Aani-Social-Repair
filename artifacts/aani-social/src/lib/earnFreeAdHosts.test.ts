/**
 * اختبار ربط الرصيد بكل موضع يُستخدم فيه زر «اكسب مجاناً» — يقرأ المصدر
 * (مكوّنات React) لأن قراراتها النقية مغطاة في `walletBalanceStore` و
 * `adRewardFlow`.
 *
 * يثبت:
 *  1. الرصيد في نافذة وسم الشعبية عنصر واحد مع زر الشحن، من المخزن المشترك.
 *  2. التحديث بعد التأكيد من الزر نفسه (أي موضع)، لا من callback خاص بنافذة.
 *  3. الإعدادات (SettingsModal) تستخدم الزر نفسه، فالتحديث يشملها أيضاً.
 *  4. لا صفر وهمي: العرض نص من المخزن («—» قبل القراءة).
 *  5. الزر يجهّز الموافقة عند التركيب بلا جلسة مكافأة مسبقة.
 *  6. المسار النقي: تحميل مع إعادة محاولة واحدة، عرض مرة واحدة، وتحقق أسرع.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const srcRoot = new URL('..', import.meta.url);
const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, srcRoot)), 'utf8');

const earnButton = read('./components/EarnFreeAdButton.tsx');
const popularitySheet = read('./components/PopularityGiftsSheet.tsx');
const settingsModal = read('./components/SettingsModal.tsx');
const walletStore = read('./lib/walletBalanceStore.ts');
const walletLive = read('./lib/walletBalanceLive.ts');
const walletHook = read('./hooks/useWalletBalance.ts');
const adRewards = read('./lib/adRewards.ts');
const adRewardRules = read('./lib/adRewardRules.ts');

test('وسم الشعبية: الرصيد وزر الشحن عنصر واحد بمصدر واحد', () => {
  // الرصيد من المخزن المشترك وحده، لا حالة محلية لكل نافذة.
  assert.equal(popularitySheet.includes('useWalletBalance(currentUserId)'), true);
  assert.equal(popularitySheet.includes('walletBalanceLabel(wallet)'), true);
  assert.equal(popularitySheet.includes('walletBalanceBreakdown(wallet)'), true);
  assert.equal(popularitySheet.includes('data-wallet-balance'), true);
  assert.equal(popularitySheet.includes('balanceKnown'), false, 'حالة رصيد محلية قديمة');
  assert.equal(popularitySheet.includes('fetchMyWalletBalancesForDisplay'), false, 'قراءة محلية');
  // الرصيد عنصر مستقل بعنوان جديد، والشحن واكسب مجاناً في صف واحد بصنف مشترك.
  assert.equal(popularitySheet.includes(`aria-label={t('gifts.coinBalance')}`), true);
  // زرا الشحن واكسب مجاناً يشتركان في صنف popularity-action-button وارتفاع 44px.
  assert.equal(popularitySheet.includes('popularity-action-button'), true);
  assert.equal((popularitySheet.match(/popularity-action-button/g) ?? []).length >= 2, true, 'صنف مشترك غير موحّد');
  assert.equal(popularitySheet.includes('h-11'), true, 'ارتفاع الزرين ليس 44px');
  assert.equal(earnButton.includes('className ??'), true, 'EarnFreeAdButton لا يدعم className');
  // خانة صغيرة: الرصيد ثم «شحن» وعلامة + وحدها، بلا شرح إضافي ظاهر.
  assert.equal(popularitySheet.includes('border-r border-white/10'), false, 'خانة كبيرة');
  assert.equal(popularitySheet.includes('<Plus size={14}'), true);
  assert.equal(popularitySheet.includes('>رصيدك<'), false, 'شرح داخل الخانة');
  // زر الشحن يبقى معطّلاً حتى يكتمل تكامل Qi.
  assert.equal(popularitySheet.includes(`t('gifts.rechargeUnavailableShort')`), true);
});

test('التحديث بعد التأكيد من الزر نفسه، ومن كل موضع يستخدمه', () => {
  // الزر يقرأ الرصيد من المخزن بعد النجاح المؤكَّد (لا callback محلي).
  assert.equal(earnButton.includes('refreshWalletBalance'), true);
  assert.equal(earnButton.includes('typeof result.reward === \'number\''), true);
  assert.equal(earnButton.includes('onRewardGranted'), false, 'callback محلي للرصيد');
  assert.equal(popularitySheet.includes('onRewardGranted'), false, 'ربط الرصيد بالنافذة');
  // النافذة والزر يستخدمان المخزن نفسه، والخطّاف يقرأ من مصدر واحد.
  assert.equal(walletHook.includes('refreshWalletBalance'), true);
  assert.equal(walletHook.includes('walletBalanceStore'), true);
  assert.equal(walletLive.includes('fetchMyWalletBalancesForDisplay'), true);
  assert.equal(walletLive.includes('setWalletBalanceUser'), true);
  // الإعدادات تستخدم الزر نفسه، فتحديث الرصيد يشمل كل موضع.
  assert.equal(settingsModal.includes('<EarnFreeAdButton'), true);
  assert.equal(popularitySheet.includes('<EarnFreeAdButton'), true);
});

test('هوية المستخدم تُربط قبل أي قراءة رصيد، ولو لم تُفتح نافذة الشعبية', () => {
  // الزر يربط المستخدم الحالي عند التركيب، والقراءة بعد المكافأة تحمل هويته.
  assert.equal(earnButton.includes('setWalletBalanceUser(currentUserId)'), true);
  assert.equal(earnButton.includes('refreshWalletBalance(currentUserId)'), true);
  // والخطّاف يمرّر المستخدم نفسه مع القراءة، لا قراءة بلا هوية.
  assert.equal(walletHook.includes('refreshWalletBalance(currentUserId)'), true);
  // الخروج أو تبديل الجلسة (معرّف فارغ) يمسح المعروض ويُبطل قراءات الحساب السابق.
  assert.equal(walletHook.includes("setWalletBalanceUser('')"), true);
  assert.equal(walletStore.includes('if (!currentUserId)'), true, 'قراءة بلا هوية');
  // المخزن الحيّ يربط الهوية داخل القراءة نفسها (لا اعتماد على نافذة مفتوحة).
  assert.equal(walletLive.includes('createWalletBalanceLive'), true);
  assert.equal(walletLive.includes('live.refresh(userId)'), true);
  // الإعدادات تستضيف الزر بمعرّف المستخدم الحالي، فالتحديث يخصّه.
  assert.equal(settingsModal.includes('currentUserId={currentProfile?.id'), true);
  assert.equal(settingsModal.includes('setWalletBalanceUser'), false, 'ربط مكرر في الإعدادات');
});

test('لا رصيد وهمي ولا صفر عند فشل القراءة', () => {
  // النص من المخزن: «—» قبل أي قراءة ناجحة، لا 0.
  assert.equal(walletStore.includes("return '—'"), true);
  assert.equal(walletStore.includes("'—'"), true);
  // الفشل لا يمسّ المعروض: يبقى آخر رصيد ناجح.
  assert.equal(walletStore.includes('if (!wallet) return { ok: false, wallet: snapshot };'), true);
  // التحديث بعد المنح قراءة جديدة من القاعدة، لا حساب محلي (+5).
  assert.equal(walletStore.includes('await read()'), true);
  assert.equal(walletStore.includes('free_balance'), true);
  assert.equal(walletStore.includes('legacy_balance'), true);
  assert.equal(walletStore.includes('paid_balance'), true);
});

test('أول محاولة: تجهيز الموافقة عند التركيب بلا جلسة مسبقة', () => {
  // تجهيز آمن عند التركيب على الأجهزة فقط، وليس جلسة مكافأة.
  assert.equal(earnButton.includes('warmUpAdReward'), true);
  assert.equal(earnButton.includes('Capacitor.isNativePlatform()'), true);
  assert.equal(adRewards.includes('warmUpAdReward'), true);
  // التجهيز يقرأ الموافقة والتهيئة فقط، ولا ينشئ جلسة ولا يحمّل إعلاناً.
  assert.equal(adRewards.includes('requestSession'), true);
  assert.equal(adRewards.includes('prepareRewardVideoAd'), true);
  assert.equal(adRewards.includes('prefetch'), false, 'تجهيز مسبق للجلسة');
});

test('المسار النقي: إعادة تحميل واحدة، عرض واحد، وتحقق أسرع', () => {
  // عدّاد المحاولة قبل العرض فقط.
  assert.equal(
    adRewardRules.includes('shouldRetryAdRewardLoad({ attempt: 0, shown: false })'),
    true,
  );
  assert.equal(adRewardRules.includes('if (!prepared.ok && shouldRetryAdRewardLoad'), true);
  // العرض مرة واحدة، ولا إعادة عرض بعد أي نتيجة.
  assert.equal(adRewardRules.includes('const shown = await steps.show(session);'), true);
  // التحقق الخادمي أسرع في نافذته الأولى ثم الفاصل المعتاد.
  assert.equal(adRewards.includes('fastAttempts: 8'), true);
  assert.equal(adRewards.includes('fastIntervalMs: 400'), true);
  assert.equal(adRewards.includes('attempts: 20'), true);
  // رمز فشل آمن من الجسر يُعرض بدل رسالة عامة.
  assert.equal(adRewards.includes('adRewardErrorCode(error)'), true);
  assert.equal(adRewardRules.includes('export function adRewardErrorCode'), true);
  // منح واحد لكل جلسة، والتكرار لا يمنح ثانياً.
  assert.equal(adRewards.includes('settlementGate.claim(sessionId)'), true);
  assert.equal(adRewardRules.includes('export function createAdRewardSettlementGate'), true);
});
