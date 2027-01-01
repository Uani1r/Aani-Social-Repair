/**
 * شاشة مشتريات آني عبر Qi — عربية ومتوافقة مع الهاتف.
 *
 * تعرض: باقات العملات، تأكيد الطلب، وسيلة الدفع الوحيدة (بطاقة Qi Mastercard
 * من مصرف الرافدين)، حالة العملية، سجل المشتريات والفواتير، وشراء الإضافات
 * والتوثيق بالدفع المباشر مع حالة طلب التوثيق.
 *
 * - لا أسعار في هذا الملف: الكتالوج يأتي من المصدر المعتمد، وغيابه يعني
 *   «غير مهيّأ» لا أسعاراً افتراضية.
 * - لا عملات تُضاف من هنا: الحالة تُقرأ من الخادم؛ عند تعذّر الدفع يبقى الطلب
 *   pending وتظهر رسالة صريحة.
 * - شارة التوثيق لا تُمنح بالدفع: طلب التوثيق يبقى بانتظار المراجعة الإدارية.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  QI_BROWSER_RETURN_NOTICE,
  QI_CATALOG_EMPTY_NOTICE,
  QI_NO_COIN_DEDUCTION_NOTICE,
  QI_ORDER_STATUS_LABELS,
  QI_PAYMENT_METHOD_LABEL,
  QI_PAYMENT_DISABLED_NOTICE,
  QI_PURCHASES_EMPTY_NOTICE,
  QI_STATUS_NOTES,
  QI_VERIFICATION_BADGE_NOTICE,
  QI_VERIFICATION_STATE_LABELS,
  canCancelOrder,
  describeVerificationRequest,
  formatIqd,
  invoiceReference,
  type QiCatalogItem,
  type QiPurchaseOrder,
} from '../model';
import { cancelQiOrder, createQiPurchase, readQiCatalog, readQiOrders } from '../service';
import { supabase } from '@/lib/supabase';
import { readSessionScreenState, writeSessionScreenState } from '@/lib/sessionScreenState';

type Notice = { tone: 'ok' | 'info' | 'error'; message: string } | null;
type Tab = 'coins' | 'services' | 'history';
type Step = 'catalog' | 'confirm' | 'status';

/** مفتاح العملية لهذه المحاولة. يبقى نفسه عند إعادة المحاولة، فلا طلب ثانٍ. */
function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : '';
}

export default function QiPurchasesScreen({
  mode = 'full',
  embedded = false,
  userId,
}: {
  mode?: 'full' | 'history';
  embedded?: boolean;
  userId?: string;
}) {
  const [tab, setTab] = useState<Tab>(mode === 'history' ? 'history' : 'coins');
  const [step, setStep] = useState<Step>('catalog');
  const [loading, setLoading] = useState(true);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const [ordersUnavailable, setOrdersUnavailable] = useState(false);
  const [catalog, setCatalog] = useState<QiCatalogItem[]>([]);
  const [orders, setOrders] = useState<QiPurchaseOrder[]>([]);
  const [selected, setSelected] = useState<QiCatalogItem | null>(null);
  const [pendingOrder, setPendingOrder] = useState<QiPurchaseOrder | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const idempotencyKeyRef = useRef('');
  const [resolvedUserId, setResolvedUserId] = useState<string>(userId || '');
  const tabOwnerRef = useRef<string>(userId || '');
  const tabHydratedRef = useRef(false);

  useEffect(() => {
    if (userId) {
      setResolvedUserId(userId);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getClaims();
        if (error) throw error;
        const claimsUserId =
          typeof data?.claims?.sub === 'string'
            ? data.claims.sub
            : '';
        if (active) {
          setResolvedUserId(claimsUserId);
        }
      } catch {
        if (active) {
          setResolvedUserId('');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  // حفظ تبويب العرض فقط (لا خطوات دفع ولا مفاتيح idempotency).
  // لا كتابة أثناء ترطيب حساب جديد، حتى لا يُكتب تبويب حساب سابق تحت مفتاحه.
  useEffect(() => {
    if (mode === 'history') return;
    if (!resolvedUserId) {
      tabOwnerRef.current = '';
      tabHydratedRef.current = false;
      return;
    }
    tabOwnerRef.current = resolvedUserId;
    tabHydratedRef.current = false;
    const saved = readSessionScreenState<Tab>(resolvedUserId, 'tab', 'coins');
    if (saved === 'coins' || saved === 'services' || saved === 'history') {
      setTab(saved);
    } else {
      setTab('coins');
    }
  }, [mode, resolvedUserId]);

  useEffect(() => {
    if (mode === 'history' || !resolvedUserId) return;
    if (!tabHydratedRef.current) {
      tabHydratedRef.current = true;
      return;
    }
    if (tabOwnerRef.current !== resolvedUserId) return;
    writeSessionScreenState(resolvedUserId, 'tab', tab);
  }, [mode, tab, resolvedUserId]);

  const load = useCallback(async () => {
    const [catalogResult, ordersResult] = await Promise.all([readQiCatalog(), readQiOrders()]);
    setCatalog(catalogResult.data);
    setOrders(ordersResult.data);
    setCatalogUnavailable(!catalogResult.ok);
    setOrdersUnavailable(!ordersResult.ok);
    setLoading(false);
    if (!catalogResult.ok) setNotice({ tone: 'error', message: catalogResult.error ?? '' });
    else if (!ordersResult.ok) setNotice({ tone: 'error', message: ordersResult.error ?? '' });
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      await load();
      if (!active) return;
    })();
    return () => {
      active = false;
    };
  }, [load]);

  const coinPacks = catalog.filter(item => item.kind === 'coin_pack');
  const services = catalog.filter(item => item.kind === 'service');
  const verification = describeVerificationRequest(orders);

  const choose = (item: QiCatalogItem) => {
    // مفتاح واحد لكل اختيار: إعادة المحاولة من نفس الشاشة تستخدمه ولا
    // تُنشئ طلباً ثانياً. يُستبدل فقط عند اختيار باقة أخرى أو بعد النجاح.
    idempotencyKeyRef.current = newIdempotencyKey();
    setSelected(item);
    setPendingOrder(null);
    setStep('confirm');
    setNotice(null);
  };

  const confirm = async () => {
    if (!selected || busy) return;
    setBusy('create');
    setNotice(null);
    const idempotencyKey = idempotencyKeyRef.current || newIdempotencyKey();
    idempotencyKeyRef.current = idempotencyKey;
    if (!idempotencyKey) {
      setBusy('');
      setNotice({ tone: 'error', message: 'تعذّر تجهيز مفتاح العملية على هذا الجهاز.' });
      return;
    }
    const result = await createQiPurchase({
      kind: selected.kind,
      itemCode: selected.code,
      idempotencyKey,
    });
    setBusy('');
    if (result.order) {
      // الطلب أُنشئ فعلاً (حتى مع 503): تبقى حالته pending ولا تضيع، وتُعرض.
      const summary = selected;
      setPendingOrder({
        ...result.order,
        title: result.order.title || summary.title,
      });
      setStep('status');
    }
    if (!result.ok) {
      setNotice({ tone: 'info', message: result.message });
    } else {
      idempotencyKeyRef.current = '';
    }
    await load();
  };

  const cancel = async (order: QiPurchaseOrder | null) => {
    if (!order || busy) return;
    setBusy('cancel');
    const result = await cancelQiOrder(order.id);
    setBusy('');
    setNotice({ tone: result.ok ? 'ok' : 'error', message: result.message });
    await load();
  };

  const openTab = (next: Tab) => {
    setTab(next);
    setStep('catalog');
    setSelected(null);
    setPendingOrder(null);
    setNotice(null);
    idempotencyKeyRef.current = '';
  };

  if (loading) {
    return (
      <div style={embedded ? styles.embeddedPage : styles.page}>
        <p style={styles.note}>جارٍ تحميل مشتريات Qi...</p>
      </div>
    );
  }

  return (
    <div style={embedded ? styles.embeddedPage : styles.page}>
      <main style={styles.card}>
        <header style={styles.header}>
          <h1 style={styles.title}>شراء العملات والإضافات</h1>
          <span style={styles.badge}>Qi</span>
        </header>
        <p style={styles.note}>
          وسيلة الدفع الوحيدة: <strong>{QI_PAYMENT_METHOD_LABEL}</strong>.
        </p>
        <p style={styles.note}>{QI_BROWSER_RETURN_NOTICE}</p>

        {notice && (
          <div
            role={notice.tone === 'error' ? 'alert' : 'status'}
            style={notice.tone === 'error' ? styles.error : styles.ok}
          >
            {notice.message}
          </div>
        )}

        {mode !== 'history' && (
          <nav style={styles.tabs}>
            <button type="button" style={tab === 'coins' ? styles.tabActive : styles.tab} onClick={() => openTab('coins')}>
              شراء العملات
            </button>
            <button type="button" style={tab === 'services' ? styles.tabActive : styles.tab} onClick={() => openTab('services')}>
              الإضافات والتوثيق
            </button>
            <button type="button" style={tab === 'history' ? styles.tabActive : styles.tab} onClick={() => openTab('history')}>
              السجل والفواتير
            </button>
          </nav>
        )}

        {step === 'confirm' && selected ? (
          <section style={styles.section}>
            <h2 style={styles.heading}>تأكيد الطلب</h2>
            <div style={styles.summaryRow}>
              <span>{selected.title}</span>
              <span>{formatIqd(selected.priceIqd)}</span>
            </div>
            <div style={styles.summaryRow}>
              <span>ما يُضاف</span>
              <span>
                {selected.kind === 'coin_pack'
                  ? `${selected.coinAmount?.toLocaleString('ar-IQ')} عملة`
                  : 'استحقاق خدمة واحد'}
              </span>
            </div>
            {selected.kind === 'service' && (
              <p style={styles.note}>{QI_NO_COIN_DEDUCTION_NOTICE}</p>
            )}
            <div style={styles.methodCard}>
              <span style={styles.methodLabel}>وسيلة الدفع</span>
              <strong>{QI_PAYMENT_METHOD_LABEL}</strong>
              <span style={styles.muted}>لا وسيلة أخرى معتمدة.</span>
            </div>
            <p style={styles.note}>{QI_PAYMENT_DISABLED_NOTICE}</p>
            <div style={styles.actions}>
              <button type="button" style={styles.secondary} onClick={() => setStep('catalog')} disabled={busy === 'create'}>
                رجوع
              </button>
              <button type="button" style={styles.button} onClick={() => void confirm()} disabled={busy === 'create'}>
                {busy === 'create' ? 'جارٍ إنشاء الطلب...' : 'متابعة الدفع'}
              </button>
            </div>
          </section>
        ) : step === 'status' && pendingOrder ? (
          <section style={styles.section}>
            <h2 style={styles.heading}>حالة عملية الشراء</h2>
            <OrderRow order={pendingOrder} />
            <p style={styles.note}>{QI_STATUS_NOTES[pendingOrder.status]}</p>
            <p style={styles.note}>{QI_PAYMENT_DISABLED_NOTICE}</p>
            {pendingOrder.kind === 'service' && <p style={styles.note}>{QI_VERIFICATION_BADGE_NOTICE}</p>}
            {pendingOrder.status === 'pending' && selected && (
              <p style={styles.note}>
                إعادة المحاولة تستخدم الطلب نفسه ومفتاح العملية ذاته، فلا يُنشأ طلب ثانٍ.
              </p>
            )}
            <div style={styles.actions}>
              {pendingOrder.status === 'pending' && selected && (
                <button
                  type="button"
                  style={styles.button}
                  onClick={() => void confirm()}
                  disabled={busy === 'create'}
                >
                  {busy === 'create' ? 'جارٍ إعادة المحاولة...' : 'إعادة محاولة الدفع'}
                </button>
              )}
              {canCancelOrder(pendingOrder) && (
                <button
                  type="button"
                  style={styles.secondary}
                  onClick={() => void cancel(pendingOrder)}
                  disabled={busy === 'cancel'}
                >
                  {busy === 'cancel' ? 'جارٍ الإلغاء...' : 'إلغاء الطلب'}
                </button>
              )}
              <button type="button" style={styles.button} onClick={() => openTab('history')}>
                عرض السجل
              </button>
            </div>
          </section>
        ) : tab === 'history' ? (
          <section style={styles.section}>
            <h2 style={styles.heading}>سجل المشتريات والفواتير</h2>
            <div style={styles.methodCard}>
              <span style={styles.methodLabel}>وسيلة الدفع</span>
              <strong>{QI_PAYMENT_METHOD_LABEL}</strong>
            </div>
            {ordersUnavailable && <p style={styles.error}>{'تعذّر تحميل السجل الآن.'}</p>}
            {orders.length === 0 ? (
              <p style={styles.note}>{QI_PURCHASES_EMPTY_NOTICE}</p>
            ) : (
              <ul style={styles.list}>
                {orders.map(order => (
                  <li key={order.id} style={styles.listItem}>
                    <OrderRow order={order} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : tab === 'services' ? (
          <section style={styles.section}>
            <h2 style={styles.heading}>الإضافات والتوثيق بالدفع المباشر</h2>
            <p style={styles.note}>{QI_NO_COIN_DEDUCTION_NOTICE}</p>
            <div style={styles.verificationCard}>
              <span style={styles.methodLabel}>حالة طلب التوثيق</span>
              <strong>{QI_VERIFICATION_STATE_LABELS[verification.state]}</strong>
              <span style={styles.muted}>{QI_VERIFICATION_BADGE_NOTICE}</span>
            </div>
            {catalogUnavailable && <p style={styles.error}>{'تعذّر تحميل كتالوج الإضافات الآن.'}</p>}
            {services.length === 0 ? (
              <p style={styles.note}>{QI_CATALOG_EMPTY_NOTICE}</p>
            ) : (
              <ul style={styles.list}>
                {services.map(item => (
                  <li key={item.code} style={styles.listItem}>
                    <div style={styles.summaryRow}>
                      <span>{item.title}</span>
                      <span>{formatIqd(item.priceIqd)}</span>
                    </div>
                    {item.description && <span style={styles.muted}>{item.description}</span>}
                    <button type="button" style={styles.button} onClick={() => choose(item)}>
                      شراء بالدفع المباشر
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <section style={styles.section}>
            <h2 style={styles.heading}>باقات العملات</h2>
            {catalogUnavailable && <p style={styles.error}>{'تعذّر تحميل الكتالوج الآن.'}</p>}
            {coinPacks.length === 0 ? (
              <p style={styles.note}>{QI_CATALOG_EMPTY_NOTICE}</p>
            ) : (
              <ul style={styles.list}>
                {coinPacks.map(item => (
                  <li key={item.code} style={styles.listItem}>
                    <div style={styles.summaryRow}>
                      <span>{item.title}</span>
                      <span>{formatIqd(item.priceIqd)}</span>
                    </div>
                    <div style={styles.summaryRow}>
                      <span style={styles.muted}>عدد العملات</span>
                      <strong>{item.coinAmount?.toLocaleString('ar-IQ')} عملة</strong>
                    </div>
                    {item.description && <span style={styles.muted}>{item.description}</span>}
                    <button type="button" style={styles.button} onClick={() => choose(item)}>
                      اختيار هذه الباقة
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p style={styles.note}>
              لا تُضاف العملات إلا بعد تأكيد الدفع من الخادم، ولا يحدد التطبيق عددها.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

function OrderRow({ order }: { order: QiPurchaseOrder }) {
  return (
    <>
      <div style={styles.summaryRow}>
        <span>{order.kind === 'coin_pack' ? order.title || 'باقة عملات' : order.title || 'خدمة رقمية'}</span>
        <span>{formatIqd(order.priceIqd)}</span>
      </div>
      <div style={styles.summaryRow}>
        <span style={styles.muted}>الفاتورة {invoiceReference(order)}</span>
        <span style={styles.status}>{QI_ORDER_STATUS_LABELS[order.status]}</span>
      </div>
      <div style={styles.summaryRow}>
        <span style={styles.muted}>
          {order.kind === 'coin_pack'
            ? `${order.coinAmount?.toLocaleString('ar-IQ') ?? '—'} عملة`
            : 'استحقاق خدمة'}
        </span>
        <span style={styles.muted}>{order.createdAt ? new Date(order.createdAt).toLocaleString('ar') : ''}</span>
      </div>
      <span style={styles.muted}>{QI_STATUS_NOTES[order.status]}</span>
    </>
  );
}

const styles = {
  page: { minHeight: '100dvh', backgroundColor: '#1a2b27', direction: 'rtl' as const, padding: '20px 14px', fontFamily: "'Tajawal', sans-serif" },
  embeddedPage: { direction: 'rtl' as const, padding: 0, backgroundColor: 'transparent', fontFamily: "'Tajawal', sans-serif" },
  card: { maxWidth: '560px', margin: '0 auto', backgroundColor: '#f5f6f4', borderRadius: '16px', padding: '18px', display: 'flex', flexDirection: 'column' as const, gap: '12px' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' },
  title: { fontSize: '20px', fontWeight: 800, color: '#243b35', margin: 0 },
  badge: { fontSize: '11px', fontWeight: 700, color: '#243b35', border: '1px solid #c8d2cc', borderRadius: '999px', padding: '4px 10px' },
  tabs: { display: 'flex', gap: '6px', flexWrap: 'wrap' as const },
  tab: { flex: '1 1 auto', padding: '10px', border: '1px solid #d8dfdb', borderRadius: '10px', backgroundColor: '#ffffff', color: '#243b35', fontSize: '13px', fontWeight: 700, cursor: 'pointer' },
  tabActive: { flex: '1 1 auto', padding: '10px', border: '1px solid #243b35', borderRadius: '10px', backgroundColor: '#243b35', color: '#ffffff', fontSize: '13px', fontWeight: 700, cursor: 'pointer' },
  section: { borderTop: '1px solid #d8dfdb', paddingTop: '12px', display: 'flex', flexDirection: 'column' as const, gap: '8px' },
  heading: { fontSize: '16px', fontWeight: 700, color: '#243b35', margin: 0 },
  note: { fontSize: '13px', lineHeight: 1.8, color: '#3c4f48', margin: 0 },
  muted: { fontSize: '12px', color: '#65716c' },
  list: { listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column' as const, gap: '8px' },
  listItem: { display: 'flex', flexDirection: 'column' as const, gap: '6px', border: '1px solid #d8dfdb', borderRadius: '12px', padding: '12px', backgroundColor: '#ffffff' },
  summaryRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '14px', color: '#243b35' },
  status: { fontSize: '12px', fontWeight: 700, color: '#28553a' },
  methodCard: { display: 'flex', flexDirection: 'column' as const, gap: '4px', border: '1px solid #243b35', borderRadius: '12px', padding: '12px', backgroundColor: '#ffffff', fontSize: '14px', color: '#243b35' },
  methodLabel: { fontSize: '12px', color: '#65716c' },
  verificationCard: { display: 'flex', flexDirection: 'column' as const, gap: '4px', border: '1px solid #d8dfdb', borderRadius: '12px', padding: '12px', backgroundColor: '#ffffff', fontSize: '14px', color: '#243b35' },
  actions: { display: 'flex', gap: '8px', flexWrap: 'wrap' as const },
  button: { flex: '1 1 auto', padding: '12px', border: 'none', borderRadius: '10px', backgroundColor: '#243b35', color: '#ffffff', fontSize: '14px', fontWeight: 700, cursor: 'pointer' },
  secondary: { flex: '1 1 auto', padding: '12px', border: '1px solid #d8dfdb', borderRadius: '10px', backgroundColor: '#ffffff', color: '#243b35', fontSize: '14px', fontWeight: 700, cursor: 'pointer' },
  ok: { padding: '10px 12px', border: '1px solid #b7d4be', borderRadius: '8px', backgroundColor: '#edf7ef', color: '#28553a', fontSize: '13px', lineHeight: 1.7 },
  error: { padding: '10px 12px', border: '1px solid #e8c5a5', borderRadius: '8px', backgroundColor: '#fff5eb', color: '#74442e', fontSize: '13px', lineHeight: 1.7 },
};
