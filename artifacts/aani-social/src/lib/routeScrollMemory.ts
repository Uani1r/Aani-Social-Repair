/**
 * ذاكرة مواضع التنقل والتمرير داخل جلسة التطبيق.
 *
 * تحفظ:
 * - المسارات التي زارها المستخدم.
 * - موضع تمرير كل مسار.
 *
 * التخزين في sessionStorage حتى تبقى البيانات بعد إعادة تحميل التطبيق
 * ضمن الجلسة نفسها، مع إبقاء Map كذاكرة سريعة.
 *
 * لا تحتفظ هذه الوحدة بمكونات React مركبة في الخلفية، ولا تتدخل
 * في تشغيل الفيديو أو الصوت.
 */

const SESSION_STORAGE_KEY = 'aani.route-scroll-memory.v1';
const OWNER_STORAGE_KEY = 'aani.route-scroll-memory.owner.v1';
const HISTORY_STATE_KEY = 'aaniRouteMemory';
const MAX_STORED_ROUTES = 120;

const scrollPositions = new Map<string, number>();
const visitedRoutes = new Set<string>();

const SCROLL_WRITE_THROTTLE_MS = 100;
const pendingScrollWrites = new Map<string, number>();
let scrollWriteTimer = 0;

type RouteRecord = Record<string, number>;
type VisitedRecord = Record<string, true>;

type PersistedRouteMemory = {
  version: 1;
  positions: RouteRecord;
  visited: VisitedRecord;
};

type HistoryState = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function emptyMemory(): PersistedRouteMemory {
  return {
    version: 1,
    positions: {},
    visited: {},
  };
}


function flushPendingScrollWrites(): void {
  if (typeof window !== 'undefined' && scrollWriteTimer) {
    window.clearTimeout(scrollWriteTimer);
    scrollWriteTimer = 0;
  }

  if (pendingScrollWrites.size === 0) return;

  const memory = readPersistedMemory();
  for (const [key, value] of pendingScrollWrites) {
    memory.positions[key] = value;
  }
  writePersistedMemory(memory);
  pendingScrollWrites.clear();
}

function readPersistedMemory(): PersistedRouteMemory {
  if (typeof window === 'undefined') return emptyMemory();

  try {
    const raw = window.sessionStorage?.getItem(SESSION_STORAGE_KEY);
    if (!raw) return emptyMemory();

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1) return emptyMemory();

    const positions: RouteRecord = {};
    const visited: VisitedRecord = {};

    if (isRecord(parsed.positions)) {
      for (const [key, value] of Object.entries(parsed.positions)) {
        if (
          key.length > 0
          && typeof value === 'number'
          && Number.isFinite(value)
          && value >= 0
        ) {
          positions[key] = Math.min(value, 10_000_000);
        }
      }
    }

    if (isRecord(parsed.visited)) {
      for (const [key, value] of Object.entries(parsed.visited)) {
        if (key.length > 0 && value === true) visited[key] = true;
      }
    }

    return { version: 1, positions, visited };
  } catch {
    // التخزين غير متاح أو بياناته غير صالحة؛ لا نعطل التنقل.
    return emptyMemory();
  }
}

function writePersistedMemory(memory: PersistedRouteMemory): void {
  if (typeof window === 'undefined') return;

  try {
    const positionEntries = Object.entries(memory.positions);
    const visitedEntries = Object.entries(memory.visited);

    const limited: PersistedRouteMemory = {
      version: 1,
      positions: Object.fromEntries(
        positionEntries.slice(-MAX_STORED_ROUTES),
      ),
      visited: Object.fromEntries(
        visitedEntries.slice(-MAX_STORED_ROUTES),
      ) as VisitedRecord,
    };

    window.sessionStorage?.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify(limited),
    );
  } catch {
    // امتلاء التخزين أو تعطيله لا يمنع استمرار التطبيق.
  }
}

function readHistoryState(): HistoryState | null {
  if (typeof window === 'undefined') return null;

  const state: unknown = window.history?.state;
  return isRecord(state) ? state : null;
}

function writeHistoryVisitedRoute(key: string, visited: boolean): void {
  if (
    typeof window === 'undefined'
    || typeof window.history?.replaceState !== 'function'
  ) {
    return;
  }

  const base = readHistoryState() ?? {};
  const current = isRecord(base[HISTORY_STATE_KEY])
    ? base[HISTORY_STATE_KEY] as Record<string, true>
    : {};

  const next: Record<string, true> = { ...current };

  if (visited) {
    next[key] = true;
  } else {
    delete next[key];
  }

  try {
    // دمج الحالة الجديدة مع كل الحقول الأخرى وعدم إسقاطها.
    window.history.replaceState(
      { ...base, [HISTORY_STATE_KEY]: next },
      '',
    );
  } catch {
    // تبقى الذاكرة في sessionStorage وMap.
  }
}

export function saveRouteScrollPosition(key: string, value: number): void {
  if (!key || !Number.isFinite(value) || value < 0) return;

  const safeValue = Math.min(value, 10_000_000);
  scrollPositions.set(key, safeValue);
  pendingScrollWrites.set(key, safeValue);

  if (typeof window === 'undefined') return;
  if (scrollWriteTimer) return;

  scrollWriteTimer = window.setTimeout(() => {
    scrollWriteTimer = 0;
    flushPendingScrollWrites();
  }, SCROLL_WRITE_THROTTLE_MS);
}

export function readRouteScrollPosition(key: string): number {
  if (scrollPositions.has(key)) {
    return scrollPositions.get(key) ?? 0;
  }

  const saved = readPersistedMemory().positions[key];
  if (typeof saved !== 'number' || !Number.isFinite(saved)) return 0;

  scrollPositions.set(key, saved);
  return saved;
}

export function hasVisitedRoute(key: string): boolean {
  return visitedRoutes.has(key) || readPersistedMemory().visited[key] === true;
}

export function mayHaveVisitedRoute(key: string): boolean {
  if (hasVisitedRoute(key)) return true;

  const state = readHistoryState();
  const visited = state?.[HISTORY_STATE_KEY];

  return Boolean(isRecord(visited) && visited[key] === true);
}

export function markRouteVisited(key: string): void {
  if (!key) return;

  visitedRoutes.add(key);

  const memory = readPersistedMemory();
  memory.visited[key] = true;
  writePersistedMemory(memory);

  writeHistoryVisitedRoute(key, true);
}

/**
 * تصفير مسار واحد فقط دون التأثير في بقية المسارات.
 * يستخدم مثلاً عندما يُطلب بدء الرئيسية من الأعلى بعد تحديث المحتوى.
 */
export function clearRouteScrollPosition(key: string): void {
  scrollPositions.delete(key);
  pendingScrollWrites.delete(key);
  visitedRoutes.delete(key);

  const memory = readPersistedMemory();
  delete memory.positions[key];
  delete memory.visited[key];
  writePersistedMemory(memory);

  writeHistoryVisitedRoute(key, false);
}

/**
 * مسح الذاكرة عند تسجيل الخروج أو تبديل الحساب.
 * لا يحذف أي حقول أخرى من history.state.
 */
export function clearRouteScrollMemory(): void {
  scrollPositions.clear();
  visitedRoutes.clear();
  pendingScrollWrites.clear();
  if (typeof window !== 'undefined' && scrollWriteTimer) {
    window.clearTimeout(scrollWriteTimer);
    scrollWriteTimer = 0;
  }

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // لا نعطل تسجيل الخروج إذا تعذر الوصول إلى التخزين.
    }
  }

  if (
    typeof window === 'undefined'
    || typeof window.history?.replaceState !== 'function'
  ) {
    return;
  }

  const base = readHistoryState();
  if (!base || !(HISTORY_STATE_KEY in base)) return;

  const next = { ...base };
  delete next[HISTORY_STATE_KEY];

  try {
    window.history.replaceState(next, '');
  } catch {
    // لا نعطل تسجيل الخروج بسبب تعذر تحديث history.state.
  }
}

/**
 * يربط ذاكرة المسارات بالحساب الحالي. عند تبديل الحساب تُمسح المواضع
 * والزيارات السابقة قبل قراءة أي موضع، فلا يستعيد حسابٌ موضع حسابٍ آخر.
 * أول تركيب في الجلسة لا يمسح شيئاً (يبقى الموضع عبر إعادة التحميل لنفس الحساب).
 */
export function setRouteScrollMemoryOwner(ownerId: string): void {
  if (typeof window === 'undefined') return;

  const nextOwner = ownerId || '';
  try {
    const previousOwner = window.sessionStorage?.getItem(OWNER_STORAGE_KEY) ?? null;
    if (previousOwner !== null && previousOwner !== nextOwner) {
      clearRouteScrollMemory();
    }
    if (nextOwner) {
      window.sessionStorage?.setItem(OWNER_STORAGE_KEY, nextOwner);
    } else {
      window.sessionStorage?.removeItem(OWNER_STORAGE_KEY);
    }
  } catch {
    // تعذر الوصول إلى التخزين لا يعطل التنقل.
  }
}

export function flushRouteScrollMemory(): void {
  flushPendingScrollWrites();
}
