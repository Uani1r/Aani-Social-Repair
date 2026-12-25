import { supabase, supabaseConfigured } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import type { WalletBalances } from '@/lib/walletBalances';

/** صفحة واحدة من الهدايا المستلمة عند العرض في النافذة السفلية. */
export const GIFT_PAGE_SIZE = 20;

export type Gift = {
  id: string;
  name: string;
  /** تكلفة الهدية بعملات المرسل. */
  price: number;
  /** نقاط الشعبية التي تُضاف إلى رصيد المستلم الشعبي عند الاستلام. */
  popularity_points: number;
  image_url: string | null;
  is_active: boolean;
  created_at: string;
};

export type GiftTransaction = {
  id: string;
  gift_id: string;
  sender_id: string;
  recipient_id: string;
  price_paid: number;
  popularity_points: number;
  created_at: string;
};

export type ReceivedGift = GiftTransaction & {
  gift: Pick<Gift, 'id' | 'name' | 'image_url' | 'popularity_points'> | null;
  sender: Pick<
    Profile,
    'id' | 'username' | 'full_name' | 'display_name' | 'avatar_url'
  > | null;
};

export type SendGiftResult = {
  ok: boolean;
  duplicate?: boolean;
  transaction_id?: string;
  balance?: number;
  price_paid?: number;
  popularity_points?: number;
  error?: string;
  /**
   * نتيجة غير محسومة: خطأ نقل/اتصال/مهلة زمنية/انقطاع شبكة، لا رفض نهائي من
   * الخادم. بهذه الحالة تُحفظ المحاولة (نفس idempotencyKey) وتُعرض إعادة المحاولة،
   * ولا يُعتبر الطلب مرفوضاً ولا ناجحاً.
   */
  inconclusive?: boolean;
};

/**
 * محاولة إرسال معلّقة.
 * - المفتاح (key) يُولّد مرة واحدة لكل عملية ويُعاد استخدامه عند إعادة المحاولة
 *   بعد نتيجة غير محسومة (خطأ نقل/شبكة) لضمان عدم خصم الرصيد مرتين.
 * - مرتبطة بالمستلم والهدية، فلا يُعاد استخدام مفتاح قديم مع مستلم أو هدية أخرى.
 * - `status`:
 *     'sending'     → الطلب جارٍ، الاختيار مقفل.
 *     'inconclusive'→ نتيجة غير محسومة، نُبقي المفتاح ونقفل الاختيار حتى إعادة المحاولة.
 */
export type SendAttempt = {
  key: string;
  recipientId: string;
  giftId: string;
  status: 'sending' | 'inconclusive';
};

export type SendErrorKind = 'inconclusive' | 'definitive';

/**
 * قائمة محددة بأكواد SQL/business التي تثبت أن المعاملة لم تُنفَّذ (رفض مؤكد):
 *   - 42501  insufficient_privilege  (غير مسجّل / ممنوع / نيابة عن مستخدم آخر)
 *   - 42001  insufficient_privilege  (الرصيد غير كافٍ — كما تستخدمه الدالة)
 *   - 42704  undefined_object       (الهدية غير متاحة)
 *   - 22023  invalid_parameter_value(إرسال لنفسك / مفتاح idempotency مفقود)
 * هذه هي الأكواد التي ترفعها الدالة aani_send_gift صراحةً، وكلها تعني أن
 * العملية لم تُنفَّذ. أي كود آخر (مجهول أو من طبقة API مثل PGRST*) لا يثبت
 * أن المعاملة لم تُنفَّذ، فيُعامَل كغير محسوم.
 */
const DEFINITIVE_SEND_ERROR_CODES = new Set<string>([
  '42501',
  '42001',
  '42704',
  '22023',
]);

/**
 * تصنيف خطأ الإرسال:
 * - 'definitive'  → رفض مؤكد من الخادم بكود معروف ضمن القائمة أعلاه، فالطلب
 *   محسوم كفشل ويمكن تحرير المحاولة.
 * - 'inconclusive'→ خطأ نقل/اتصال/مهلة/انقطاع، أو كود غير معروف، أو خطأ من
 *   طبقة API لا يثبت أن المعاملة لم تُنفَّذ؛ فيجب الاحتفاظ بنفس المفتاح
 *   وإعادة المحاولة.
 */
export function classifySendError(error: unknown): SendErrorKind {
  if (!error || typeof error !== 'object') return 'inconclusive';
  const code = (error as { code?: unknown }).code;
  if (typeof code !== 'string') return 'inconclusive';
  return DEFINITIVE_SEND_ERROR_CODES.has(code.trim()) ? 'definitive' : 'inconclusive';
}

/**
 * تفسير استجابة RPC بشكل نقي (قابل للاختبار):
 * - خطأ معروف (code ضمن القائمة) → رفض مؤكد (inconclusive:false).
 * - خطأ غير معروف/نقل/شبكة → inconclusive:true.
 * - استجابة فارغة أو غير صالحة أو بلا `ok` boolean → inconclusive:true
 *   (لا نجاح ولا رفض مؤكد، فلا يجوز مسح المحاولة).
 * - `ok:true` → نجاح مؤكد.  `ok:false` → رفض مؤكد من الدالة.
 */
export function interpretSendResponse(error: unknown, data: unknown): SendGiftResult {
  if (error) {
    const message =
      (error as { message?: unknown }).message;
    const text = typeof message === 'string' && message.length > 0
      ? message
      : undefined;
    if (classifySendError(error) === 'definitive') {
      return { ok: false, inconclusive: false, error: text || 'فشل إرسال الهدية.' };
    }
    return {
      ok: false,
      inconclusive: true,
      error: text || 'تعذّر تأكيد الإرسال. أعد المحاولة.',
    };
  }

  if (!data || typeof data !== 'object' || typeof (data as { ok?: unknown }).ok !== 'boolean') {
    // استجابة فارغة/غير صالحة: لا نجاح ولا رفض مؤكد → غير محسوم.
    return { ok: false, inconclusive: true, error: 'استجابة غير صالحة من الخادم. أعد المحاولة.' };
  }

  const result = data as SendGiftResult;
  if (result.ok) return result;
  // ok === false: رفض مؤكد صادر عن الدالة نفسها.
  return { ...result, ok: false, inconclusive: false };
}

/**
 * تحديد المحاولة التي ستُستخدم للإرسال، بشكل نقي (قابل للاختبار):
 * - إن وُجدت محاولة معلّقة (inconclusive) بنفس المستلم والهدية: تُعاد بنفس
 *   المفتاح (لا يُولَّد مفتاح جديد) وتتحول إلى 'sending'.
 * - غير ذلك (لا محاولة سابقة، أو تغيّر المستلم/الهدية): تُنشأ محاولة جديدة
 *   بمفتاح جديد من `generateKey`.
 */
export function resolveSendAttempt(
  previous: SendAttempt | null,
  params: { recipientId: string; giftId: string; generateKey: () => string }
): SendAttempt {
  if (
    previous &&
    previous.status === 'inconclusive' &&
    previous.recipientId === params.recipientId &&
    previous.giftId === params.giftId
  ) {
    return { ...previous, status: 'sending' };
  }
  return {
    key: params.generateKey(),
    recipientId: params.recipientId,
    giftId: params.giftId,
    status: 'sending',
  };
}

/**
 * تنسيق رقم الشعبية للعرض في الكبسولة والنافذة.
 * الأمثلة المستهدفة: 0 ، 125 ، 1.2K ، 15.8K
 */
export function formatPopularity(value?: number | null): string {
  const n =
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  if (n < 1000) return String(n);
  const thousands = n / 1000;
  return `${thousands >= 10 ? Math.round(thousands) : thousands.toFixed(1).replace(/\.0$/, '')}K`;
}

/** إجماليpopularity مستخدم (مستعلم خفيف من دالة RPC آمنة في الخادم). */
export async function fetchPopularity(userId: string): Promise<number | null> {
  if (!supabaseConfigured || !userId) return null;
  const { data, error } = await supabase.rpc('aani_user_popularity', {
    p_user_id: userId,
  });
  if (error) {
    console.warn('[gifts] تعذر جلب الشعبية:', error);
    return null;
  }
  return typeof data === 'number' ? data : 0;
}

/**
 * أرصدة المستخدم الحالي: المصادر الثلاثة مع الإجمالي المتوافق `balance`.
 *
 * `balance` = free_balance + legacy_balance + paid_balance، ويبقى هو الإجمالي
 * الذي تقرأه المسارات القديمة. القراءة عبر RLS لصاحب الصف وحده، ولا كتابة هنا.
 */
export async function fetchMyWalletBalances(userId: string): Promise<WalletBalances> {
  const empty: WalletBalances = {
    free_balance: 0,
    legacy_balance: 0,
    paid_balance: 0,
    balance: 0,
  };
  if (!supabaseConfigured || !userId) return empty;
  const { data, error } = await supabase
    .from('user_wallets')
    .select('free_balance, legacy_balance, paid_balance, balance')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.warn('[gifts] تعذر جلب أرصدة المحفظة:', error);
    return empty;
  }
  if (!data) return empty;
  const row = data as Partial<Record<keyof WalletBalances, unknown>>;
  const amount = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return {
    free_balance: amount(row.free_balance),
    legacy_balance: amount(row.legacy_balance),
    paid_balance: amount(row.paid_balance),
    balance: amount(row.balance),
  };
}

/** الرصيد الإجمالي المتوافق (free + legacy + paid) للمسارات القديمة. */
export async function fetchMyBalance(userId: string): Promise<number> {
  return (await fetchMyWalletBalances(userId)).balance;
}

/**
 * أرصدة العرض في واجهة وسم الشعبية: الرصيد الحقيقي، أو null عند تعذّر القراءة.
 *
 * السبب: `fetchMyBalance` تعيد 0 عند فشل القراءة، و0 ليست «لا رصيد» بل «رقم
 * لم يُقرأ». الواجهة التي تعرض 0 عند الفشل تُظهر رصيداً وهمياً. هنا يُفصل
 * الحالان: صف محفظة للقراءة (وإن كان صفراً) أو null (لا عرض للرقم).
 * لا كتابة ولا منح هنا: قراءة RLS لصاحب الصف وحده.
 */
export async function fetchMyWalletBalancesForDisplay(
  userId: string,
): Promise<WalletBalances | null> {
  if (!supabaseConfigured || !userId) return null;
  const { data, error } = await supabase
    .from('user_wallets')
    .select('free_balance, legacy_balance, paid_balance, balance')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.warn('[gifts] تعذر جلب رصيد العرض:', error);
    return null;
  }
  if (!data) {
    // لا صف محفظة بعد: لا عملات ممنوحة (وهذا ليس فشل قراءة).
    return { free_balance: 0, legacy_balance: 0, paid_balance: 0, balance: 0 };
  }
  const row = data as Partial<Record<keyof WalletBalances, unknown>>;
  const amount = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return {
    free_balance: amount(row.free_balance),
    legacy_balance: amount(row.legacy_balance),
    paid_balance: amount(row.paid_balance),
    balance: amount(row.balance),
  };
}

/** كتالوج الهدايا النشطة للعرض عند اختيار هدية للإرسال. */
export async function fetchGiftCatalog(): Promise<Gift[]> {
  if (!supabaseConfigured) return [];
  const { data, error } = await supabase
    .from('gifts')
    .select('id, name, price, popularity_points, image_url, is_active, created_at')
    .eq('is_active', true)
    .order('price', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) {
    console.warn('[gifts] تعذر جلب كتالوج الهدايا:', error);
    return [];
  }
  return (data ?? []) as Gift[];
}

/**
 * الهدايا المستلمة لمستخدم مع ترحيل (pagination).
 * تُجلب فقط عند فتح النافذة السفلية، وليس عند فتح صفحة الملف الشخصي.
 */
export async function fetchReceivedGifts({
  userId,
  page,
  pageSize = GIFT_PAGE_SIZE,
}: {
  userId: string;
  page: number;
  pageSize?: number;
}): Promise<{ items: ReceivedGift[]; hasMore: boolean }> {
  if (!supabaseConfigured || !userId) return { items: [], hasMore: false };

  const from = page * pageSize;
  // جلب عنصر إضافي لمعرفة وجود صفحة تالية
  const { data, error } = await supabase
    .from('gift_transactions')
    .select(
      'id, gift_id, sender_id, recipient_id, price_paid, popularity_points, created_at'
    )
    .eq('recipient_id', userId)
    .order('created_at', { ascending: false })
    .range(from, from + pageSize);

  if (error) {
    console.warn('[gifts] تعذر جلب الهدايا المستلمة:', error);
    return { items: [], hasMore: false };
  }

  const rows = (data ?? []) as GiftTransaction[];
  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, -1) : rows;

  const giftIds = Array.from(new Set(pageRows.map(row => row.gift_id)));
  const senderIds = Array.from(new Set(pageRows.map(row => row.sender_id)));

  const [giftsResult, sendersResult] = await Promise.all([
    giftIds.length
      ? supabase
          .from('gifts')
          .select('id, name, image_url, popularity_points')
          .in('id', giftIds)
      : Promise.resolve({ data: [] as unknown[], error: null }),
    senderIds.length
      ? supabase
          .from('profiles')
          .select('id, username, full_name, display_name, avatar_url')
          .in('id', senderIds)
      : Promise.resolve({ data: [] as unknown[], error: null }),
  ]);

  const giftsById = new Map(
    ((giftsResult.data ?? []) as Gift[]).map(gift => [gift.id, gift])
  );
  const sendersById = new Map(
    ((sendersResult.data ?? []) as Profile[]).map(sender => [sender.id, sender])
  );

  const items: ReceivedGift[] = pageRows.map(row => ({
    ...row,
    gift: giftsById.get(row.gift_id) ?? null,
    sender: sendersById.get(row.sender_id) ?? null,
  }));

  return { items, hasMore };
}

/**
 * هدية مميزة (الأعلى قيمة في نقاط الشعبية) مستلمة من قبل مستخدم.
 * يُستخدم لعرض رسم الهدية فقط في منتصف نافذة وسم الشعبية، دون بيانات مرسل.
 */
export type FeaturedReceivedGift = {
  /** معرف معاملة gift_transactions. */
  id: string;
  gift_id: string;
  popularity_points: number;
  created_at: string;
  /** بيانات الرسم من جدول gifts (id, name, image_url) فقط. */
  gift: Pick<Gift, 'id' | 'name' | 'image_url'> | null;
};

/**
 * جلب الهدية الأعلى قيمة (popularity_points) مستلمة من قبل مستخدم.
 * الترتيب: popularity_points DESC, created_at DESC, id DESC, LIMIT 1.
 * ثم جلب بيانات الرسم (id, name, image_url) من gifts.
 * يُرجع null عند عدم وجود هدية أو فشل الاستعلام. لا يقرأ بيانات المرسل.
 */
export async function fetchFeaturedReceivedGift(
  userId: string,
): Promise<FeaturedReceivedGift | null> {
  if (!supabaseConfigured || !userId) return null;
  try {
    const { data: txData, error: txError } = await supabase
      .from('gift_transactions')
      .select('id, gift_id, popularity_points, created_at')
      .eq('recipient_id', userId)
      .order('popularity_points', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1);
    if (txError) {
      console.warn('[gifts] تعذر جلب الهدية المميزة:', txError);
      return null;
    }
    const row = ((txData ?? []) as Array<{
      id: string;
      gift_id: string;
      popularity_points: number;
      created_at: string;
    }>)[0];
    if (!row) return null;

    let gift: Pick<Gift, 'id' | 'name' | 'image_url'> | null = null;
    try {
      const { data: giftData, error: giftError } = await supabase
        .from('gifts')
        .select('id, name, image_url')
        .eq('id', row.gift_id)
        .maybeSingle();
      if (giftError) {
        console.warn('[gifts] تعذر جلب رسم الهدية المميزة:', giftError);
      } else if (giftData) {
        gift = giftData as Pick<Gift, 'id' | 'name' | 'image_url'>;
      }
    } catch (giftErr) {
      console.warn('[gifts] تعذر جلب رسم الهدية المميزة:', giftErr);
    }

    return {
      id: row.id,
      gift_id: row.gift_id,
      popularity_points: row.popularity_points,
      created_at: row.created_at,
      gift,
    };
  } catch (error) {
    console.warn('[gifts] تعذر جلب الهدية المميزة:', error);
    return null;
  }
}

/** إرسال هدية عبر دالة RPC آمنة في الخادم (التحقق من الرصيد والصلاحية والخصم ضمن معاملة واحدة). */
export async function sendGift(
  senderId: string,
  recipientId: string,
  giftId: string,
  idempotencyKey?: string
): Promise<SendGiftResult> {
  // منع إهداء النفس من côté العميل (الخادم يرفض أيضاً).
  if (senderId && recipientId && senderId === recipientId) {
    return { ok: false, inconclusive: false, error: 'لا يمكن إهداء نفسك.' };
  }
  if (!supabaseConfigured) {
    // لا اتصال بقاعدة البيانات: نتيجة غير محسومة (لا رفض نهائي).
    return { ok: false, inconclusive: true, error: 'اتصال قاعدة البيانات غير متاح.' };
  }
  const key =
    idempotencyKey ??
    (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : null);
  try {
    const { data, error } = await supabase.rpc('aani_send_gift', {
      p_sender_id: senderId,
      p_recipient_id: recipientId,
      p_gift_id: giftId,
      p_idempotency_key: key,
    });
    // interpretSendResponse يميّز الرفض المؤكد (كود معروف) عن الخطأ غير المحسوم
    // (نقل/شبكة/كود مجهول/استجابة فارغة أو غير صالحة).
    return interpretSendResponse(error, data);
  } catch (error) {
    // خطأ نقل/اتصال/مهلة زمنية/انقطاع شبكة (الطلب رُفض قبل وصوله للخادم غالباً):
    // النتيجة غير محسومة، نحتفظ بنفس المفتاح لإعادة المحاولة دون خصم مزدوج.
    return {
      ok: false,
      inconclusive: true,
      error: error instanceof Error ? error.message : 'تعذّر الاتصال بالخادم. أعد المحاولة.',
    };
  }
}

/** نتيجة عملية شحن المحفظة عبر الدالة aani_wallet_top_up. */
export type TopUpResult = {
  ok: boolean;
  duplicate?: boolean;
  transaction_id?: string;
  amount?: number;
  balance?: number;
  payment_reference?: string;
  payment_provider?: string;
  error?: string;
  /**
   * نتيجة غير محسومة (نقل/شبكة/مهلة): لا تُعتبر رفضاً نهائياً ولا نجاحاً مؤكداً،
   * وتُحتفظ بمرجع الدفع لإعادة المحاولة بدون إضافة رصيد مكررة.
   */
  inconclusive?: boolean;
};

/** شحن رصيد المحفظة بعد التحقق من نجاح الدفع من جهة الخادم.
 *
 * ملاحظة الأمان (مهم):
 *   هذه الدالة معطلة إلى حين تكامل مزود دفع فعّال من جهة الخادم.
 *   لا تستدعي أي مسار RPC لإضافة الرصيد، ولا تُضيف أي عملات بناءً على مدخلات
 *   يرسلها العميل (مبلغ، مرجع دفع، مزود دفع). يُعتبر مرجع الدفع وحده غير
 *   كافٍ كدليل على نجاح الدفع؛ يلزم التحقق الفعلي من مزود الدفع المعتمد.
 *
 * قبل النشر على الإنتاج يجب:
 *   1. اختيار مزود دفع فعّال (مثلاً Stripe / Razorpay / PayPal).
 *   2. إضافة مسار خادم موثوق يتحقق من نجاح الدفع مع المزود باستخدام مرجع الدفع.
 *   3. تفعيل هذه الدالة لمنح الرصيد فقط بعد التحقق الخادمي.
 */
export async function topUpWallet(
  userId: string,
  amount: number,
  paymentReference: string,
  paymentProvider: string
): Promise<TopUpResult> {
  // الشحن معطل إلى حين تكامل مزود دفع فعّال من جهة الخادم.
  // لا يُستدعى أي RPC لإضافة الرصيد، ولا يُضاف أي رصيد وهمي.
  return {
    ok: false,
    inconclusive: false,
    error: 'خدمة شحن الرصيد غير متاحة حالياً. يرجى الانتظار حتى اكتمال تكامل مزود الدفع.',
  };
}
