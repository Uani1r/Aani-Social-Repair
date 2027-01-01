import { supabase } from "./supabase";
// إعادة الاتصال بقنوات Supabase Realtime تلقائياً عند عودة المستخدم
// للتطبيق بعد تجميد المتصفح (visibilitychange) أو عودة الشبكة (online).
// callbacks مستقلة: خطأ أحدها لا يمنع تنفيذ بقية callbacks.
type ReconnectListener = () => void | Promise<void>;
interface ListenerEntry {
  listener: ReconnectListener;
  active: boolean;
}
const listeners = new Set<ListenerEntry>();
let bound = false;
let lastAttemptAt = 0;
const MIN_ATTEMPT_INTERVAL_MS = 4000;
function attemptReconnect(): void {
  const now = Date.now();
  if (now - lastAttemptAt < MIN_ATTEMPT_INTERVAL_MS) {
    return;
  }
  lastAttemptAt = now;
  try {
    const realtime = supabase.realtime;
    // لا نستدعي disconnect() قبل connect():
    // disconnect() قد يضع عميل Realtime في حالة disconnecting،
    // فيفشل connect() المتزامن ويظل الاتصال متوقفاً.
    // connect() وحدها تتعامل مع الاتصال القائم وتعيد الاتصال عند الحاجة.
    if (!realtime.isConnected()) {
      realtime.connect();
    }
  } catch {
    // إعادة الاتصال صامتة؛ لا نعرض أخطاء للمستخدم.
  }
  // نستخدم snapshot حتى لا تتأثر دورة التنفيذ بتغييرات Set
  // التي قد تحدث أثناء استدعاء أحد المستمعين.
  const currentListeners = Array.from(listeners);
  for (const entry of currentListeners) {
    // قد يكون الاشتراك أُلغي بعد أخذ snapshot وقبل تنفيذ دوره.
    if (!entry.active || !listeners.has(entry)) {
      continue;
    }
    try {
      const result = entry.listener();
      // دعم callbacks التي تعيد Promise مع عزل رفضها.
      if (result && typeof result.then === "function") {
        void Promise.resolve(result).catch(() => {
          // لا نسمح لرفض callback بالتأثير على بقية المستمعين.
        });
      }
    } catch {
      // لا نسمح لخطأ callback متزامن بالتأثير على بقية المستمعين.
    }
  }
}
function handleVisibilityChange(): void {
  if (document.visibilityState === "visible") {
    attemptReconnect();
  }
}
function handleOnline(): void {
  attemptReconnect();
}
function bindGlobalListeners(): void {
  if (
    bound ||
    typeof document === "undefined" ||
    typeof window === "undefined"
  ) {
    return;
  }
  bound = true;
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("online", handleOnline);
}
function unbindGlobalListeners(): void {
  if (!bound) {
    return;
  }
  if (typeof document !== "undefined") {
    document.removeEventListener(
      "visibilitychange",
      handleVisibilityChange,
    );
  }
  if (typeof window !== "undefined") {
    window.removeEventListener("online", handleOnline);
  }
  bound = false;
}
export function registerRealtimeReconnect(
  listener: ReconnectListener,
): () => void {
  const entry: ListenerEntry = {
    listener,
    active: true,
  };
  listeners.add(entry);
  bindGlobalListeners();
  let unregistered = false;
  return () => {
    if (unregistered) {
      return;
    }
    unregistered = true;
    entry.active = false;
    listeners.delete(entry);
    // لا نُبقي مستمعات المتصفح مسجلة بعد انتهاء آخر اشتراك.
    if (listeners.size === 0) {
      unbindGlobalListeners();
    }
  };
}
