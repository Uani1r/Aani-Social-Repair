/**
 * عميل مكافأة الإعلان — تهيئة AdMob وموافقة UMP/ATT، ثم إعلان مكافأة
 * أصلي، ثم نجاح من تأكيد الخادم وحده.
 *
 * - لا يمنح أي عملات: المنح في `aani_ad_reward_grant` (service_role) بعد
 *   تحقق SSV من Google فقط.
 * - لا طلب إعلان قبل تهيئة AdMob واكتمال الموافقة المطلوبة
 *   (`canRequestAds`)، ولا تهيئة مكررة (وعد واحد مشترك).
 * - ATT على iOS يُطلَب مرة واحدة عند `notDetermined`، ورفض التتبع لا يمنع
 *   الإعلان غير المخصص ولا يُعدّ فشلاً للمسار.
 * - الجلسة (custom_data الموقّع) تأتي من `ad-reward-session`، ولا يأتي
 *   user_id من العميل.
 * - نجاح الواجهة يُعرض فقط بعد قراءة صف مطالبة مؤكَّد بقيمة 5.
 * - إن لم تكن مكتبة AdMob الأصلية متاحة على الجهاز، فالمسار يعيد «غير متوفر»
 *   ولا يمنح شيئاً ولا يدّعي مشاهدة إعلان.
 * - لا تجهيز مسبق لجلسة المكافأة: الخادم يسمح بجلسة مفتوحة واحدة لكل مستخدم،
 *   وتجهيزها قبل النقر يحتلها ويُبطلها بانتهاء صلاحيتها (10 دقائق)، فيصل الإعلان
 *   بجلسة قديمة يرفضها SSV. لذلك تُنشأ الجلسة عند النقر مرة واحدة، ويُمنع
 *   الطلب المتزامن أو المكرر في متحكّم الضغط (`adRewardUi`).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

import {
  AD_REWARD_SESSION_FUNCTION,
  AdConsentError,
  AdConsentOperationTimeoutError,
  adRewardErrorCode,
  adRewardPlatformHeaders,
  createAdInitializationLifecycle,
  createAdRewardSettlementGate,
  createSharedConsentGate,
  createSingleFlightOperation,
  describeAdConsentDiagnostic,
  interpretAdRewardClaim,
  isPrivacyOptionsRequired,
  parseAdRewardSession,
  readAdConsentDiagnostic,
  runAdConsentFlow,
  runAdRewardFlow,
  usesAndroidConsentGate,
  waitConsentOperation,
  waitForConfirmedReward,
  type AdConsentDiagnostic,
  type AdRewardFlowSession,
  type AdRewardPhase,
  type AdRewardOutcome,
  type ConsentRead,
} from '@/lib/adRewardRules';
import { supabase, supabaseConfigured } from '@/lib/supabase';

/** اسم الدالة ثابت واحد في `adRewardRules` ويُعاد تصديره هنا للتوافق. */
export { AD_REWARD_SESSION_FUNCTION };

/** مفتاح العميل: يبقى معطلاً ما لم يُفعَّل صراحةً في بيئة البناء. */
export const AD_REWARDS_ENABLED =
  import.meta.env.VITE_AD_REWARDS_ENABLED === 'true';

/**
 * مراحل مسار «اكسب مجاناً» تُعرَّف في `adRewardRules` (مصدر واحد) وتُعاد هنا
 * للتوافق مع مستورديها (الزر و`adRewardUi`).
 */
export type { AdRewardPhase };

type RewardedAdOptions = {
  adId: string;
  ssv: { userId: string; customData: string };
};

type AdMobConsentInfo = {
  status?: string;
  isConsentFormAvailable?: boolean;
  canRequestAds?: boolean;
  privacyOptionsRequirementStatus?: string;
};

type TrackingAuthorizationStatus = { status?: string };

type AdMobPlugin = {
  initialize(): Promise<void>;
  requestConsentInfo(): Promise<AdMobConsentInfo>;
  /**
   * عرض النموذج: يعيد قيم UMP بعده — عقد الجسر (`AdmobConsentDefinitions`)
   * وفيه `showConsentForm(): Promise<AdmobConsentInfo>`. ولا يوجد على الجسر
   * `getConsentInfo`، فطلب قراءة ثانية يرفض على Android دائماً.
   */
  showConsentForm(): Promise<AdMobConsentInfo>;
  showPrivacyOptionsForm(): Promise<void>;
  trackingAuthorizationStatus(): Promise<TrackingAuthorizationStatus>;
  requestTrackingAuthorization(): Promise<void>;
  prepareRewardVideoAd(options: RewardedAdOptions): Promise<{ adUnitId: string }>;
  showRewardVideoAd(): Promise<{ amount: number; type: string }>;
};

/**
 * الجسر الأصلي الموافق لاسم وحدة AdMob في Capacitor 8.
 * `@capacitor-community/admob@8.5.1` مثبّتة ومسجَّلة في مشروعي Android (Gradle)
 * وiOS (SPM)، والتحقق الفعلي من `Capacitor.isPluginAvailable('AdMob')` يتم في
 * وقت التشغيل على الجهاز.
 */
const AdMob = registerPlugin<AdMobPlugin>('AdMob');

/** هل جسر AdMob الأصلي موجود على هذا الجهاز؟ (لا يشترط مفتاح التشغيل) */
function isAdMobBridgeAvailable(): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    return Capacitor.isPluginAvailable('AdMob');
  } catch {
    return false;
  }
}

/** هل التكامل الأصلي متاح والمفتاح مفعّل؟ */
export function isAdRewardAvailable(): boolean {
  if (!AD_REWARDS_ENABLED) return false;
  return isAdMobBridgeAvailable();
}

function readTrackingStatus(value: TrackingAuthorizationStatus | undefined): string {
  const raw = value?.status;
  return typeof raw === 'string' ? raw : '';
}

/**
 * التهيئة والموافقة: يُنفَّذ الترتيب في `runAdConsentFlow` (نقي ومُختبر):
 * معلومات الموافقة → النموذج عند توفره → `canRequestAds` → التهيئة مرة واحدة
 * → ATT على iOS وحده وبحالة notDetermined. التهيئة مشتركة فلا تكرار ولا تزامن.
 *
 * Android وحده يقرأ الموافقة ببوّابة: القرار الصريح (منح أو رفض) وحده يُحفظ،
 * والفشل المؤقت (معلومات/نموذج/تهيئة) لا يُحفظ فتُعاد المحاولة،
 * و`reset` بعد خيارات الخصوصية يُبطل القرار وأي قراءة معلّقة معه — فلا يبقى
 * رفض قديم يمنع الإعلان حتى إعادة تشغيل التطبيق.
 *
 * iOS والويب يبقيان على سلوكهما السابق تماماً: وعد واحد مشترك يُحفظ حتى الفشل،
 * وبلا إعادة ضبط. لذلك البوّابة لا تُستخدم هناك (`usesAndroidConsentGate`).
 */
const androidConsentGate = createSharedConsentGate(() => runConsentFlow());

/** مسار iOS والويب: وعد واحد مشترك كما كان (يُحفظ حتى الفشل، وبلا إعادة ضبط). */
let legacyConsentFlow: Promise<boolean> | null = null;

/**
 * عملية UMP واحدة في المرة: لا نداء ثانٍ فوق عملية أصلية ما زالت تعمل بعد مهلة.
 * النتيجة لا تُحفظ بعد انتهاء العملية (قد تتغير بعد النموذج/خيارات الخصوصية)،
 * ونداء لاحق بعد انتهاء العملية يبدأ عملية جديدة.
 */
const requestConsentInfoShared = createSingleFlightOperation(() => AdMob.requestConsentInfo());
const showConsentFormShared = createSingleFlightOperation(() => AdMob.showConsentForm());
const showPrivacyOptionsFormShared = createSingleFlightOperation(
  () => AdMob.showPrivacyOptionsForm(),
);

/** تهيئة AdMob مرة واحدة مشتركة (وثائق 8.5.1: بعد canRequestAds). */
const initializeAdMob = createAdInitializationLifecycle(() => AdMob.initialize());

/** آخر قراءة موافقة: منح صريح، أو رفض صريح، أو فشل مؤقت. */
let lastConsentRead: ConsentRead = 'failed';

/** تشخيص آخر قراءة: سطر آمن بلا بيانات شخصية (المرحلة والقيم الحقيقية). */
let lastConsentDiagnostic = '';

/** تفاصيل آخر قراءة (المرحلة والقيم) والخطأ الأصلي، لتمريرهما إلى تشخيص الإعلانات. */
let lastConsentDiagnosticInfo: AdConsentDiagnostic | null = null;
let lastConsentError: unknown;

/**
 * نتيجة الموافقة أو رمي خطأ التشخيص عند الفشل المؤقت.
 *
 * الرفض الصريح (`denied`) يعود false بلا رمي (فلا يُعامل فشل SDK كرفض)، والفشل
 * المؤقت يرمي `AdConsentError` بمرحلته الحقيقية وقيم UMP وخطئه الأصلي.
 */
function settleConsentRead(allowed: boolean): boolean {
  if (allowed) return true;
  if (lastConsentRead === 'denied') return false;
  const diagnostic = lastConsentDiagnosticInfo
    ?? readAdConsentDiagnostic('decision', undefined);
  throw new AdConsentError(diagnostic, lastConsentError);
}

export function ensureAdConsent(): Promise<boolean> {
  if (usesAndroidConsentGate(Capacitor.getPlatform())) {
    return androidConsentGate.ensure().then(settleConsentRead);
  }
  if (!legacyConsentFlow) {
    legacyConsentFlow = runConsentFlow()
      .then(() => lastConsentRead === 'granted')
      .catch(() => false);
  }
  return legacyConsentFlow.then(settleConsentRead);
}

/**
 * قراءة الموافقة مع نتيجتها وتشخيصها — لمسار «اكسب مجاناً» وحده الذي يميّز
 * الرفض الصريح من الفشل المؤقت. سائر المواضع تكفيها `ensureAdConsent`.
 *
 * البوّابة المشتركة هي نفسها لكل المواضع: لا منطق موافقة ثانٍ لهذا المسار.
 */
export async function readAdConsent(): Promise<{
  read: ConsentRead;
  diagnostic: string;
}> {
  if (!isAdMobBridgeAvailable()) {
    lastConsentRead = 'failed';
    lastConsentDiagnosticInfo = readAdConsentDiagnostic('bridge', undefined);
    lastConsentDiagnostic = describeAdConsentDiagnostic(lastConsentDiagnosticInfo);
    lastConsentError = undefined;
    return { read: 'failed', diagnostic: lastConsentDiagnostic };
  }
  try {
    await ensureAdConsent();
  } catch {
    // الفشل المؤقت يرمي AdConsentError بعد حفظ تشخيصه؛ النتيجة أدناه.
  }
  if (lastConsentRead === 'granted') return { read: 'granted', diagnostic: '' };
  // منح سابق لا يفسّر منعاً الآن (بعد خيارات الخصوصية لم تُقرأ الموافقة بعد):
  // هذا فشل مؤقت لا رفض.
  return { read: lastConsentRead, diagnostic: lastConsentDiagnostic };
}

/** Snapshot متزامن لقرار معروف فقط؛ لا يطلب معلومات ولا يفتح نموذج UMP. */
export function readSavedAdConsent(): ConsentRead {
  return lastConsentRead;
}

/** قراءة موافقة واحدة: منح صريح، رفض صريح، أو فشل مؤقت (يُعاد لاحقاً). */
async function runConsentFlow(): Promise<ConsentRead> {
  if (!isAdMobBridgeAvailable()) {
    lastConsentRead = 'failed';
    lastConsentDiagnosticInfo = readAdConsentDiagnostic('bridge', undefined);
    lastConsentDiagnostic = describeAdConsentDiagnostic(lastConsentDiagnosticInfo);
    lastConsentError = undefined;
    return 'failed';
  }
  try {
    const result = await runAdConsentFlow({
      platform: Capacitor.getPlatform(),
      initialize: () => initializeAdMob.initialize(),
      requestConsentInfo: () => requestConsentInfoShared(),
      // قيم النموذج المُعادة هي قراءة ما بعده (عقد الجسر، ولا قراءة ثانية).
      showConsentForm: () => showConsentFormShared(),
      trackingStatus: async () => readTrackingStatus(
        await AdMob.trackingAuthorizationStatus(),
      ),
      requestTracking: () => AdMob.requestTrackingAuthorization(),
    });
    if (
      result.error instanceof AdConsentOperationTimeoutError
      && result.error.operation === 'initialize'
    ) {
      initializeAdMob.markWaitTimedOut();
    }
    lastConsentRead = result.outcome;
    lastConsentDiagnosticInfo = result.diagnostic;
    lastConsentDiagnostic = describeAdConsentDiagnostic(result.diagnostic);
    lastConsentError = result.error;
    // تشخيص مؤقت للجهاز (بلا بيانات شخصية) يُقرأ في سجل WebView ورسالة الفشل.
    if (result.outcome !== 'granted') {
      console.info('[ads][ump]', lastConsentDiagnostic);
    }
    return result.outcome;
  } catch (error) {
    // انتهاء غير متوقع خارج الترتيب: فشل مؤقت لا رفض.
    lastConsentRead = 'failed';
    lastConsentDiagnosticInfo = readAdConsentDiagnostic('decision', undefined, error);
    lastConsentDiagnostic = describeAdConsentDiagnostic(lastConsentDiagnosticInfo);
    lastConsentError = error;
    return 'failed';
  }
}

/**
 * مسار خيارات الخصوصية لاحقاً: يُعرض النموذج فقط عندما تطلب UMP ذلك.
 * يعيد true إذا عُرض النموذج فعلاً.
 *
 * Android وحده: بعد النموذج يُمسح القرار المحفوظ، فالمستخدم قد يمنح الآن ما
 * رفضه سابقاً، والطلب التالي يقرأ `canRequestAds` من جديد ولا يبقى محروماً حتى
 * إعادة التشغيل. iOS والويب: لا مسح، فالسلوك السابق كما هو.
 */
export async function showAdPrivacyOptions(): Promise<boolean> {
  if (!isAdMobBridgeAvailable()) return false;
  try {
    // القراءة عبر single-flight ومهلة مستقلة: لا نداء UMP ثانٍ فوق عملية معلّقة.
    const info = await waitConsentOperation(
      {},
      'requestConsentInfo',
      requestConsentInfoShared(),
    );
    if (!isPrivacyOptionsRequired(info)) return false;
    await waitConsentOperation(
      {},
      'showPrivacyOptionsForm',
      showPrivacyOptionsFormShared(),
    );
    if (usesAndroidConsentGate(Capacitor.getPlatform())) {
      androidConsentGate.reset();
      // قرار قديم أو تشخيصه لا يُعرض بعد نموذج خيارات الخصوصية.
      lastConsentRead = 'failed';
      lastConsentDiagnostic = '';
      lastConsentDiagnosticInfo = null;
      lastConsentError = undefined;
    }
    return true;
  } catch {
    return false;
  }
}

/** هل يجب إظهار مدخل خيارات الخصوصية الآن؟ (UMP: required) */
export async function isAdPrivacyOptionsRequired(): Promise<boolean> {
  if (!isAdMobBridgeAvailable()) return false;
  try {
    const info = await waitConsentOperation(
      {},
      'requestConsentInfo',
      requestConsentInfoShared(),
    );
    return isPrivacyOptionsRequired(info);
  } catch {
    return false;
  }
}

/** خطوة الجلسة: نجاح بجلسة كاملة، أو فشل برمز آمن (بلا رسالة خادم خام). */
type AdRewardSessionStep =
  | { ok: true; session: AdRewardFlowSession }
  | { ok: false; code?: string };

async function requestSession(): Promise<AdRewardSessionStep> {
  if (!supabaseConfigured) return { ok: false, code: 'session_unavailable' };
  // المنصة صريحة من التطبيق الأصلي: لا يُختار من User-Agent وحده (Safari عليه
  // يبدو كتطبيق iOS). الوحدة والقيمة والهوية تبقى من الخادم وحده.
  const headers = adRewardPlatformHeaders(Capacitor.getPlatform());
  if (!headers) return { ok: false, code: 'platform_unresolved' };
  try {
    const { data, error } = await supabase.functions.invoke(
      AD_REWARD_SESSION_FUNCTION,
      { body: {}, headers },
    );
    if (error) return { ok: false, code: 'session_unavailable' };
    const session = parseAdRewardSession(data);
    // جسم ناقص أو قيمة مكافأة غير 5: لا جلسة ولا إعلان.
    return session
      ? { ok: true, session }
      : { ok: false, code: 'session_invalid' };
  } catch {
    return { ok: false, code: 'session_unavailable' };
  }
}

/** قراءة صف المطالبة لهذه الجلسة (RLS: صاحب الصف وحده). */
async function readClaim(sessionId: string): Promise<AdRewardOutcome> {
  if (!supabaseConfigured) return { kind: 'pending' };
  const { data, error } = await supabase
    .from('aani_ad_reward_claims')
    .select('status, reward_amount')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error || !data) return { kind: 'pending' };
  return interpretAdRewardClaim(data);
}

const wait = (ms: number) => new Promise<void>((resolve) => {
  setTimeout(resolve, ms);
});

/** بوّابة تسوية واحدة: الإبلاغ المكرر عن الجلسة نفسها لا يكرر المكافأة. */
const settlementGate = createAdRewardSettlementGate();

/**
 * تجهيز آمن قبل النقر — بلا جلسة خادمية مسبقة.
 *
 * يقرأ الموافقة ويهيّئ AdMob عبر بوّاباتهما المشتركة وحدها (وعد واحد محفوظ)،
 * فلا ينشئ جلسة مكافأة ولا يحمّل إعلاناً. بذلك لا تُحتجز الجلسة المفتوحة
 * الواحدة مسبقاً ولا تنتهي صلاحيتها قبل النقر، ويُختصر انتظار الموافقة
 * والتهيئة في أول محاولة. غياب المفتاح أو الجسر = لا تجهيز.
 */
export async function warmUpAdReward(): Promise<boolean> {
  if (!AD_REWARDS_ENABLED) return false;
  if (!isAdRewardAvailable()) return false;
  try {
    const consent = await readAdConsent();
    return consent.read === 'granted';
  } catch {
    return false;
  }
}

/**
 * المسار الكامل لزر «اكسب مجاناً».
 * لا يغيّر أي رصيد في العميل، ولا يعرض نجاحاً قبل تأكيد الخادم.
 *
 * الخطوات تُحقن في `runAdRewardFlow` النقي: الموافقة ← الجلسة ← التحميل (مع
 * إعادة محاولة آمنة واحدة قبل العرض) ← العرض مرة واحدة ← التحقق الخادمي.
 * `onPhase` (اختياري): يُبلَّغ عنه قبل كل مرحلة انتظار.
 */
export async function earnAdReward(input: {
  userId: string;
  onPhase?: (phase: AdRewardPhase) => void;
}): Promise<AdRewardOutcome> {
  if (!input.userId) return { kind: 'unauthenticated' };
  if (!AD_REWARDS_ENABLED) return { kind: 'disabled' };
  // جسر AdMob غير متاح على الجهاز: لا طلب ولا ادعاء مشاهدة (رمز آمن).
  if (!isAdRewardAvailable()) return { kind: 'unavailable', code: 'bridge_unavailable' };

  return runAdRewardFlow({
    consent: () => readAdConsent(),
    session: () => requestSession(),
    prepare: async (session) => {
      try {
        await AdMob.prepareRewardVideoAd({
          adId: session.adUnitId,
          ssv: { userId: input.userId, customData: session.customData },
        });
        return { ok: true };
      } catch (error) {
        // رمز الفشل الحقيقي من الجسر (لا رسالة عامة ولا رسالة خام).
        return { ok: false, code: adRewardErrorCode(error) };
      }
    },
    show: async () => {
      try {
        const reward = await AdMob.showRewardVideoAd();
        // callback العميل لا يمنح: يُقبل فقط كإشارة لمحاولة قراءة التأكيد.
        return { ok: true, amount: Number(reward?.amount) };
      } catch (error) {
        return { ok: false, code: adRewardErrorCode(error) };
      }
    },
    readClaim: (session) => waitForConfirmedReward({
      read: () => readClaim(session.sessionId),
      wait,
      // نافذة أولى أسرع (8 × 400ms) ثم 1000ms: تأكيد SSV يصل عادةً خلال
      // ثوانٍ، فلا يبقى المستخدم 21 ثانية، والشرط الخادمي كما هو.
      attempts: 20,
      intervalMs: 1000,
      fastAttempts: 8,
      fastIntervalMs: 400,
    }),
    onPhase: input.onPhase,
    settle: (sessionId) => settlementGate.claim(sessionId),
  });
}
