/**
 * مسار صوت المكالمة (سبيكر / سماعة الأذن) — قرار وتحكم بلا React ولا شبكة.
 *
 * القاعدة: حالة `speakerOn` في الواجهة تعكس مسار الصوت الفعلي وحده. لا يُعلن
 * نجاح التحويل إلا بعد أن يؤكده النظام (أو المتصفح عبر setSinkId)، ولا يُعتمد
 * رفع `audio.volume` بديلاً عن تغيير المسار.
 *
 *   * بداية المكالمة: المسار سماعة الأذن الداخلية والسبيكر مغلق.
 *   * الضغط على زر السبيكر: تحويل فعلي إلى مكبر الصوت، ثم تحديث الحالة.
 *   * الضغط مرة أخرى: عودة إلى سماعة الأذن.
 *   * فشل التحويل: تبقى الحالة السابقة كما هي، ويُعرض سبب الفشل للمستخدم.
 *   * أثناء التحويل: الضغط المتكرر يُهمل (لا تحويلان متداخلان).
 *   * نهاية المكالمة: تُحرَّر موارد الصوت ويُعاد المسار إلى سماعة الأذن، فلا
 *     يتسرب مسار مكالمة إلى المكالمة التالية.
 */

export type CallAudioRoute = 'earpiece' | 'speaker';

export type CallAudioNativeBridge = {
  /** يطبّق المسار في النظام (Android AudioManager / iOS AVAudioSession). */
  setRoute: (route: CallAudioRoute) => Promise<void>;
  /** يحرّر الموارد ويعيد المسار الافتراضي (Audio Focus، جلسة الصوت). */
  reset: () => Promise<void>;
};

export type CallAudioRouterDeps = {
  /** الجسر الأصلي (Capacitor) إن كنا داخل تطبيق الهاتف. */
  native: CallAudioNativeBridge | null;
  /**
   * بديل المتصفح: يعيد true فقط إذا نجح تغيير مخرج الصوت فعلاً (setSinkId).
   * غيابه أو نجاحه المغشوش يعني أن المسار لم يتغير.
   */
  web?: (speakerOn: boolean) => Promise<boolean>;
  onError?: (error: unknown) => void;
};

export type CallAudioRouter = {
  /** المسار الحالي المؤكد. */
  currentRoute: () => CallAudioRoute;
  /** هل هناك تحويل جارٍ الآن؟ (لمنع الضغط المتكرر) */
  isBusy: () => boolean;
  /** بداية المكالمة: سماعة الأذن افتراضياً. */
  start: () => Promise<CallAudioRoute>;
  /** الضغط على زر السبيكر: يعيد المسار الجديد، أو null إن لم يتغير. */
  toggle: () => Promise<CallAudioRoute | null>;
  /** طلب مسار محدد؛ يعيد المسار الجديد أو null عند الفشل. */
  setRoute: (route: CallAudioRoute) => Promise<CallAudioRoute | null>;
  /** نهاية المكالمة: تحرير الموارد وإعادة المسار الافتراضي. */
  stop: () => Promise<void>;
};

export function createCallAudioRouter(deps: CallAudioRouterDeps): CallAudioRouter {
  let route: CallAudioRoute = 'earpiece';
  let busy = false;

  /** تطبيق المسار فعلياً. يعيد true فقط عند تأكيد النظام. */
  async function apply(target: CallAudioRoute): Promise<boolean> {
    try {
      if (deps.native) {
        await deps.native.setRoute(target);
        route = target;
        return true;
      }
      if (deps.web) {
        const changed = await deps.web(target === 'speaker');
        if (!changed) return false;
        route = target;
        return true;
      }
      return false;
    } catch (error) {
      deps.onError?.(error);
      return false;
    }
  }

  async function setRoute(target: CallAudioRoute): Promise<CallAudioRoute | null> {
    if (busy) return null;
    busy = true;
    try {
      const applied = await apply(target);
      return applied ? route : null;
    } finally {
      busy = false;
    }
  }

  return {
    currentRoute: () => route,
    isBusy: () => busy,
    async start(): Promise<CallAudioRoute> {
      route = 'earpiece';
      // المسار الافتراضي يُطلب من النظام بلا انتظار رمي: فشله لا يمنع المكالمة.
      if (!busy) {
        busy = true;
        try {
          await apply('earpiece');
        } finally {
          busy = false;
        }
      }
      return route;
    },
    toggle(): Promise<CallAudioRoute | null> {
      return setRoute(route === 'speaker' ? 'earpiece' : 'speaker');
    },
    setRoute,
    async stop(): Promise<void> {
      busy = true;
      try {
        if (deps.native) await deps.native.reset();
        else if (deps.web) await deps.web(false);
      } catch (error) {
        deps.onError?.(error);
      } finally {
        route = 'earpiece';
        busy = false;
      }
    },
  };
}

/**
 * بديل المتصفح: يستخدم setSinkId على عنصر الصوت حين يدعمه المتصفح ويعيد
 * مخرجاً باسم مكبر صوت. بلا دعم فعلي يعيد false (فلا تُعلن حالة سبيكر).
 */
export function createWebSpeakerRouter(
  getAudioElement: () => (HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> }) | null,
  enumerateOutputs?: () => Promise<Array<{ kind?: string; deviceId?: string; label?: string }>>,
): (speakerOn: boolean) => Promise<boolean> {
  return async (speakerOn: boolean): Promise<boolean> => {
    const element = getAudioElement();
    if (!element || typeof element.setSinkId !== 'function') return false;
    let sinkId = '';
    if (speakerOn) {
      if (!enumerateOutputs) return false;
      let outputs: Array<{ kind?: string; deviceId?: string; label?: string }> = [];
      try {
        outputs = await enumerateOutputs();
      } catch {
        return false;
      }
      const speaker = outputs.find(device =>
        device.kind === 'audiooutput' && /(speaker|loudspeaker|مكبر)/i.test(device.label || ''));
      if (!speaker?.deviceId) return false;
      sinkId = speaker.deviceId;
    }
    try {
      await element.setSinkId(sinkId);
      return true;
    } catch {
      return false;
    }
  };
}
