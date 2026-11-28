import {
  DIAGNOSTICS_DB_INDEX,
  DIAGNOSTICS_DB_NAME,
  DIAGNOSTICS_DB_STORE,
  DIAGNOSTICS_DB_VERSION,
  DIAGNOSTICS_HISTORY_KEY,
  DIAGNOSTICS_HISTORY_LIMIT,
  DIAGNOSTICS_RETENTION_DAYS,
} from './diagnostics.config';
import type { HistoryEntry, StageId, SwEvent } from './diagnostics.types';

/**
 * تخزين الأداة: سجل محلي مضغوط في localStorage، وأحداث عامل الخدمة في
 * IndexedDB (لأن عامل الخدمة لا يصل إلى localStorage).
 *
 * كل دالة تعمل بلا استثناء: أي فشل في التخزين يعيد قيمة فارغة، ولا يوقف الفحص.
 */

export type JsonStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
};

export function browserStorage(): JsonStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isStageIdOrNull(value: unknown): value is StageId | null {
  return value === null || typeof value === 'string';
}

function isHistoryEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== 'string' || !entry.id) return false;
  if (typeof entry.startedAt !== 'string' || !entry.startedAt) return false;
  if (entry.verdict !== 'PASS' && entry.verdict !== 'FAIL' && entry.verdict !== 'INCONCLUSIVE') return false;
  if (typeof entry.durationMs !== 'number') return false;
  if (typeof entry.diagnosticId !== 'string') return false;
  if (!Array.isArray(entry.causeCodes)) return false;
  if (!isStageIdOrNull(entry.firstFailure)) return false;
  return true;
}

/** يحذف ما تجاوز مدة الاحتفاظ ويقصّ القائمة إلى الحد الأقصى. */
export function pruneHistory(entries: HistoryEntry[], nowMs: number): HistoryEntry[] {
  const oldestAllowed = nowMs - DIAGNOSTICS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const kept = entries.filter(entry => {
    const at = Date.parse(entry.startedAt);
    return Number.isFinite(at) ? at >= oldestAllowed : false;
  });
  return kept.slice(0, DIAGNOSTICS_HISTORY_LIMIT);
}

export function readHistory(
  storage: JsonStorage | null = browserStorage(),
  nowMs: number = Date.now(),
): HistoryEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(DIAGNOSTICS_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return pruneHistory(parsed.filter(isHistoryEntry), nowMs);
  } catch {
    return [];
  }
}

export function appendHistory(
  entry: HistoryEntry,
  storage: JsonStorage | null = browserStorage(),
  nowMs: number = Date.now(),
): HistoryEntry[] {
  const existing = readHistory(storage, nowMs).filter(item => item.id !== entry.id);
  const next = pruneHistory([entry, ...existing], nowMs);
  if (storage) {
    try {
      storage.setItem(DIAGNOSTICS_HISTORY_KEY, JSON.stringify(next));
    } catch {
      /* التخزين ممتلئ أو محجوب — النتيجة تبقى في الذاكرة فقط */
    }
  }
  return next;
}

export function clearHistory(storage: JsonStorage | null = browserStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem?.(DIAGNOSTICS_HISTORY_KEY);
  } catch {
    /* لا شيء */
  }
}

/* ------------------------------------------------------------------ */
/* IndexedDB: أحداث عامل الخدمة                                         */
/* ------------------------------------------------------------------ */

export function openDiagnosticDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const request = indexedDB.open(DIAGNOSTICS_DB_NAME, DIAGNOSTICS_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DIAGNOSTICS_DB_STORE)) {
          const store = db.createObjectStore(DIAGNOSTICS_DB_STORE, { keyPath: 'id', autoIncrement: true });
          store.createIndex(DIAGNOSTICS_DB_INDEX, 'diagnosticId', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

const SW_EVENT_STAGES = ['push_received', 'notification_shown', 'notification_show_failed', 'notification_clicked'];

function toSwEvent(value: unknown): SwEvent | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.diagnosticId !== 'string' || !row.diagnosticId) return null;
  if (typeof row.stage !== 'string' || !SW_EVENT_STAGES.includes(row.stage)) return null;
  if (typeof row.at !== 'number') return null;
  return {
    diagnosticId: row.diagnosticId,
    stage: row.stage as SwEvent['stage'],
    at: row.at,
    detail: typeof row.detail === 'string' ? row.detail : '',
    tag: typeof row.tag === 'string' ? row.tag : '',
  };
}

/** يقرأ أحداث اختبار واحد كما سجّلها عامل الخدمة (حتى والتطبيق مغلق). */
export async function readSwEvents(diagnosticId: string): Promise<SwEvent[]> {
  if (!diagnosticId) return [];
  const db = await openDiagnosticDb();
  if (!db) return [];
  try {
    return await new Promise<SwEvent[]>(resolve => {
      try {
        const transaction = db.transaction(DIAGNOSTICS_DB_STORE, 'readonly');
        const store = transaction.objectStore(DIAGNOSTICS_DB_STORE);
        const index = store.index(DIAGNOSTICS_DB_INDEX);
        const request = index.getAll(diagnosticId);
        request.onsuccess = () => {
          const rows = Array.isArray(request.result) ? request.result : [];
          const events: SwEvent[] = [];
          for (const row of rows) {
            const event = toSwEvent(row);
            if (event) events.push(event);
          }
          events.sort((left, right) => left.at - right.at);
          resolve(events);
        };
        request.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  } finally {
    try {
      db.close();
    } catch {
      /* لا شيء */
    }
  }
}

/** يحذف أحداثاً تجاوزت مدة الاحتفاظ. لا يمسّ شيئاً خارج قاعدة الأداة. */
export async function pruneSwEvents(nowMs: number = Date.now()): Promise<number> {
  const db = await openDiagnosticDb();
  if (!db) return 0;
  const oldestAllowed = nowMs - DIAGNOSTICS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  try {
    return await new Promise<number>(resolve => {
      try {
        const transaction = db.transaction(DIAGNOSTICS_DB_STORE, 'readwrite');
        const store = transaction.objectStore(DIAGNOSTICS_DB_STORE);
        const request = store.getAll();
        let removed = 0;
        request.onsuccess = () => {
          const rows = Array.isArray(request.result) ? request.result : [];
          for (const row of rows) {
            const candidate = row as { id?: unknown; at?: unknown };
            if (typeof candidate.at === 'number' && candidate.at < oldestAllowed && candidate.id !== undefined) {
              store.delete(candidate.id as IDBValidKey);
              removed += 1;
            }
          }
        };
        transaction.oncomplete = () => resolve(removed);
        transaction.onerror = () => resolve(removed);
      } catch {
        resolve(0);
      }
    });
  } finally {
    try {
      db.close();
    } catch {
      /* لا شيء */
    }
  }
}
