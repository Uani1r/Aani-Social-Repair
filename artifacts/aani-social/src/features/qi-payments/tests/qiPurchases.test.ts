/**
 * اختبارات طبقة مشتريات Qi في التطبيق — بلا شبكة وبلا قاعدة حقيقية.
 *
 * يثبت: الكتالوج لا يخترع أسعاراً، والعملات لا تُضاف من العميل، وحالات الطلب
 * والاسترداد معروضة بأمانة، وطلب التوثيق لا يمنح الشارة، ووسيلة الدفع الوحيدة
 * Qi، والمدخل والإعدادات وسجل الفواتير موصولة، والترحيل لا يمنح شيئاً للعميل
 * ولا يكتب profiles.is_verified ولا يمسّ Sandbox أو الهدايا أو المحفظة.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  QI_ORDER_STATUS_LABELS,
  QI_PAYMENT_METHOD,
  QI_PAYMENT_METHOD_LABEL,
  QI_PURCHASES_EMPTY_NOTICE,
  QI_VERIFICATION_BADGE_NOTICE,
  canCancelOrder,
  describeVerificationRequest,
  formatIqd,
  invoiceReference,
  parseCatalogItem,
  parseCatalogRows,
  parseOrder,
  parseOrderRows,
  type QiPurchaseOrder,
} from '../model';

const SERVICE_SOURCE = readFileSync(new URL('../service.ts', import.meta.url), 'utf8');
const SCREEN_SOURCE = readFileSync(new URL('../components/QiPurchasesScreen.tsx', import.meta.url), 'utf8');
const MODEL_SOURCE = readFileSync(new URL('../model.ts', import.meta.url), 'utf8');
const PROFILE_SOURCE = readFileSync(new URL('../../../pages/ProfilePage.tsx', import.meta.url), 'utf8');
const APP_SOURCE = readFileSync(new URL('../../../App.tsx', import.meta.url), 'utf8');
const MIGRATION_SOURCE = readFileSync(
  new URL('../../../../supabase/migrations/20280103000000_aani_qi_purchases.sql', import.meta.url),
  'utf8',
);

function order(overrides: Partial<QiPurchaseOrder> = {}): QiPurchaseOrder {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'coin_pack',
    title: 'باقة',
    coinAmount: 500,
    priceIqd: 25000,
    status: 'pending',
    serviceCode: null,
    createdAt: '2028-01-01T00:00:00.000Z',
    paidAt: null,
    ...overrides,
  };
}

test('الكتالوج يُقرأ من المصدر المعتمد ولا يُخترع سعر أو باقة', () => {
  assert.equal(parseCatalogItem({ code: 'c1', kind: 'coin_pack', title_ar: 'باقة', price_iqd: 0, coin_amount: 100 }), null);
  assert.equal(parseCatalogItem({ code: 'c1', kind: 'coin_pack', title_ar: 'باقة', price_iqd: 100 }), null);
  assert.equal(parseCatalogItem({ code: 'c1', kind: 'coin_pack', title_ar: 'باقة', price_iqd: 100, coin_amount: 0 }), null);
  assert.equal(parseCatalogItem({ code: 'c1', kind: 'service', title_ar: 'خدمة', price_iqd: 100 }), null);
  assert.equal(parseCatalogItem({ code: 'c1', kind: 'service', title_ar: 'خدمة', price_iqd: 100, coin_amount: 5, service_code: 'verification_request' }), null);

  const pack = parseCatalogItem({ code: 'c1', kind: 'coin_pack', title_ar: 'باقة', price_iqd: 25000, coin_amount: 500 });
  assert.ok(pack);
  assert.equal(pack?.priceIqd, 25000);
  assert.equal(pack?.coinAmount, 500);

  const service = parseCatalogItem({ code: 'v1', kind: 'service', title_ar: 'طلب التوثيق', price_iqd: 25000, service_code: 'verification_request' });
  assert.ok(service);
  assert.equal(service?.coinAmount, null);
  assert.equal(service?.serviceCode, 'verification_request');

  assert.deepEqual(parseCatalogRows([{ bogus: true }, { code: 'x', kind: 'coin_pack', title_ar: 'x', price_iqd: -1 }]), []);
  assert.equal(formatIqd(25000).includes('د.ع'), true);
  assert.equal(formatIqd(0), '—');
});

/** صف قاعدة كما تقرأه الشاشة (snake_case)، لا شكل النموذج بعد التحليل. */
function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'coin_pack',
    title_ar: 'باقة',
    coin_amount: 500,
    price_iqd: 25000,
    status: 'pending',
    service_code: null,
    created_at: '2028-01-01T00:00:00.000Z',
    paid_at: null,
    ...overrides,
  };
}

test('حالة الطلب والاسترداد معروضة بأمانة ولا نجاح من العميل', () => {
  assert.equal(parseOrder({ ...row(), id: 'not-a-uuid' }), null);
  assert.equal(parseOrder({ ...row(), status: 'paid_locally' }), null);
  assert.equal(parseOrder({ ...row(), price_iqd: 0 }), null);
  assert.equal(parseOrder({ ...row(), kind: 'service', coin_amount: 5, service_code: null }), null);

  const paid = parseOrder({ ...row(), status: 'paid' });
  assert.ok(paid);
  assert.equal(paid?.status, 'paid');
  assert.equal(parseOrderRows([{ bogus: true }]).length, 0);
  assert.equal(canCancelOrder(order()), true);
  assert.equal(canCancelOrder(order({ status: 'paid' })), false);

  for (const status of ['pending', 'paid', 'failed', 'cancelled', 'refunded'] as const) {
    assert.ok(QI_ORDER_STATUS_LABELS[status].length > 0);
  }
  assert.equal(invoiceReference(order()).length, 8);
  assert.equal(QI_PURCHASES_EMPTY_NOTICE.includes('فواتير'), true);
});

test('طلب التوثيق يسجّل الدفع ويبقى منفصلاً عن شارة التوثيق', () => {
  assert.deepEqual(describeVerificationRequest([]), { state: 'not_requested', order: null });

  const pending = describeVerificationRequest([order({ kind: 'service', serviceCode: 'verification_request', coinAmount: null, status: 'pending' })]);
  assert.equal(pending.state, 'not_requested');

  const paid = describeVerificationRequest([
    order({ kind: 'service', serviceCode: 'verification_request', coinAmount: null, status: 'paid', createdAt: '2028-01-02T00:00:00.000Z' }),
  ]);
  assert.equal(paid.state, 'paid_pending_review');

  const refunded = describeVerificationRequest([
    order({ kind: 'service', serviceCode: 'verification_request', coinAmount: null, status: 'refunded' }),
  ]);
  assert.equal(refunded.state, 'refunded');

  assert.equal(QI_VERIFICATION_BADGE_NOTICE.includes('لا يمنح شارة التوثيق'), true);
  assert.equal(MODEL_SOURCE.includes('is_verified ='), false);
  assert.equal(MODEL_SOURCE.includes('sandbox'), false);
  assert.equal(MODEL_SOURCE.includes('user_wallets'), false);
});

test('وسيلة الدفع الوحيدة Qi ولا محفظة أخرى في التطبيق', () => {
  assert.equal(QI_PAYMENT_METHOD, 'qi_mastercard_rafidain');
  assert.equal(QI_PAYMENT_METHOD_LABEL.includes('Qi Mastercard'), true);
  assert.equal(QI_PAYMENT_METHOD_LABEL.includes('مصرف الرافدين'), true);

  const combined = `${MODEL_SOURCE}\n${SERVICE_SOURCE}\n${SCREEN_SOURCE}`;
  for (const forbidden of ['ZainCash', 'AsiaPay', 'FastPay', 'SuperQi', 'zaincash', 'fastpay', 'stripe', 'paypal']) {
    assert.equal(combined.includes(forbidden), false, `وسيلة دفع غير معتمدة في التطبيق: ${forbidden}`);
  }
  assert.equal(SERVICE_SOURCE.includes("functions.invoke(QI_PAYMENTS_FUNCTION"), true);
  assert.equal(SERVICE_SOURCE.includes("from('aani_qi_purchase_orders')"), true);
  assert.equal(SERVICE_SOURCE.includes("from('aani_qi_catalog_items')"), true);
});

test('العميل لا يكتب في الجداول ولا يمنح عملات ولا يحدد مبلغاً', () => {
  assert.equal(SERVICE_SOURCE.includes('.insert('), false);
  assert.equal(SERVICE_SOURCE.includes('.update('), false);
  assert.equal(SERVICE_SOURCE.includes('.delete('), false);
  assert.equal(SERVICE_SOURCE.includes('user_wallets'), false);
  assert.equal(SERVICE_SOURCE.includes('gift_transactions'), false);
  assert.equal(SERVICE_SOURCE.includes('sandbox'), false);
  assert.equal(SERVICE_SOURCE.includes('is_verified ='), false);
  assert.equal(SERVICE_SOURCE.includes('price_iqd:'), false);
  assert.equal(SERVICE_SOURCE.includes('coin_amount:'), false);
  assert.equal(SCREEN_SOURCE.includes('price_iqd'), false);
  assert.equal(/سعر\s*[:=]\s*\d/.test(SCREEN_SOURCE), false);
});

test('واجهات الشراء والتأكيد والحالة والسجل موجودة بالعربية', () => {
  for (const label of ['شراء العملات', 'الإضافات والتوثيق', 'السجل والفواتير', 'تأكيد الطلب', 'حالة عملية الشراء', 'حالة طلب التوثيق']) {
    assert.equal(SCREEN_SOURCE.includes(label), true, `عنوان مفقود: ${label}`);
  }
  assert.equal(SCREEN_SOURCE.includes('QI_PAYMENT_METHOD_LABEL'), true);
  assert.equal(SCREEN_SOURCE.includes('QI_BROWSER_RETURN_NOTICE'), true);
  assert.equal(SCREEN_SOURCE.includes('QI_PAYMENT_DISABLED_NOTICE'), true);
  assert.equal(SCREEN_SOURCE.includes('QI_NO_COIN_DEDUCTION_NOTICE'), true);
  assert.equal(SCREEN_SOURCE.includes('crypto.randomUUID'), true);
});

test('إعادة المحاولة تستخدم مفتاح العملية نفسه ولا تُنشئ طلباً ثانياً', () => {
  // المفتاح يُحفظ في مرجع ويُعاد استخدامه؛ لا يُولَّد داخل confirm لكل ضغطة.
  assert.equal(SCREEN_SOURCE.includes('idempotencyKeyRef.current'), true);
  assert.equal(SCREEN_SOURCE.includes('idempotencyKeyRef.current || newIdempotencyKey()'), true);
  assert.equal(SCREEN_SOURCE.includes('إعادة محاولة الدفع'), true);
  assert.equal(SCREEN_SOURCE.includes('فلا يُنشأ طلب ثانٍ'), true);

  // 503 يستعيد الطلب الذي أُنشئ فعلاً ولا يعرضه كنجاح ولا يفقده.
  assert.equal(SERVICE_SOURCE.includes('orderFromSummary(bodyRecord?.order'), true);
  assert.equal(SERVICE_SOURCE.includes('orderFromSummary(payload.order'), true);
  assert.equal(SCREEN_SOURCE.includes('title: result.order.title || summary.title'), true);
});

test('مدخل الإعدادات وسجل الفواتير والمسار موصولة بالشاشة', () => {
  assert.equal(PROFILE_SOURCE.includes("t('settings.buyCoins')"), true);
  assert.equal(PROFILE_SOURCE.includes('href="/settings/qi-purchases"'), true);
  const entry = PROFILE_SOURCE.indexOf("t('settings.buyCoins')");
  const subscriptions = PROFILE_SOURCE.indexOf("t('settings.manageSubscriptions')");
  assert.ok(entry > 0 && subscriptions > entry, 'المدخل ليس قبل الاشتراكات');
  assert.equal(PROFILE_SOURCE.includes('<QiPurchasesScreen mode="history" embedded />'), true);
  assert.equal(/<Route path="\/settings\/qi-purchases"><QiPurchasesPage \/><\/Route>/.test(APP_SOURCE), true);
});

test('الترحيل: لا منح للعميل، ولا كتابة is_verified، ولا مساس بـSandbox أو الهدايا', () => {
  assert.equal(MIGRATION_SOURCE.includes('create table if not exists public.aani_qi_catalog_items'), true);
  assert.equal(MIGRATION_SOURCE.includes('active boolean not null default false'), true);
  assert.equal(MIGRATION_SOURCE.includes('provider_event_id text not null unique'), true);
  assert.equal(MIGRATION_SOURCE.includes("status in ('pending', 'paid', 'failed', 'cancelled', 'refunded')"), true);
  assert.equal(MIGRATION_SOURCE.includes('qi_mastercard_rafidain'), true);
  assert.equal(MIGRATION_SOURCE.includes('grant execute on function public.aani_qi_confirm_payment'), true);
  assert.equal(MIGRATION_SOURCE.includes('to service_role'), true);
  assert.equal(MIGRATION_SOURCE.includes("update public.profiles"), false);
  assert.equal(MIGRATION_SOURCE.includes('is_verified ='), false);
  assert.equal(MIGRATION_SOURCE.includes('sandbox.'), false);
  assert.equal(MIGRATION_SOURCE.includes('insert into public.gifts'), false);
  assert.equal(MIGRATION_SOURCE.includes('alter table public.user_wallets'), false);
  assert.equal(MIGRATION_SOURCE.includes('insert into public.user_wallets'), true);
  assert.equal(MIGRATION_SOURCE.includes("AANI_QI_REFUND_NOT_FULL"), true);
  assert.equal(MIGRATION_SOURCE.includes("p_refund_amount_iqd <> v_order.price_iqd"), true);
  assert.equal(MIGRATION_SOURCE.includes("AANI_QI_REFUND_AMOUNT_INVALID"), false);
});
