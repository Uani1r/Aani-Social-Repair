/**
 * تشخيص زمني آمن لمسارات Native Feed — نسخة Debug وحدها.
 *
 * - يُفعَّل بعلامة البناء الصريحة نفسها (`__AD_FAILURE_DIAGNOSTICS__`) في
 *   `vite.config.ts`، لا بشرط DEV، وفي Release يُستبدل ببديل `nativeAdTimingRelease`
 *   بلا نصوص ولا تسجيل.
 * - يبقى نظيفاً من الأسرار والبيانات الشخصية: لا معرّفات جلسة/حجز ولا مفاتيح
 *   وحدة ولا نصوص حرة؛ الموضع والمرحلة والمدة وتفصيل ثابت قصير (ok/denied/...).
 */

import type { AdPlacement } from './types';

declare const __AD_FAILURE_DIAGNOSTICS__: boolean | undefined;

function readTimingFlag(): boolean {
  return typeof __AD_FAILURE_DIAGNOSTICS__ !== 'undefined'
    && __AD_FAILURE_DIAGNOSTICS__ === true;
}

/** هل التشخيص الزمني مفعَّل عند تحميل الوحدة؟ (للمكوّنات) */
export const AD_TIMING_ENABLED: boolean = readTimingFlag();

export type NativeAdTimingStage =
  | 'prepare_start'
  | 'consent_complete'
  | 'manager_ready'
  | 'reservation_complete'
  | 'sdk_load_start'
  | 'native_ad_loaded'
  | 'first_visual_impression'
  | 'scroll_snapshot';

export type NativeAdSnapshotState = 'unsupported' | 'not_ready' | 'enabled_loaded' | 'unknown';

export interface NativeAdTimingEntry {
  stage: NativeAdTimingStage;
  elapsedMs: number;
  /** تفصيل ثابت قصير من مجموعة مغلقة؛ لا نص حر ولا معرّف. */
  detail?: string;
  snapshot?: NativeAdSnapshotState;
  at: number;
}

export interface NativeAdTiming {
  mark(stage: Exclude<NativeAdTimingStage, 'scroll_snapshot'>, detail?: string): void;
  markSnapshot(state: NativeAdSnapshotState): void;
  entries(): readonly NativeAdTimingEntry[];
  elapsedMs(): number;
}

const ALLOWED_DETAILS: ReadonlySet<string> = new Set<string>([
  'start',
  'ok',
  'denied',
  'failed',
]);

function safeDetail(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().toLowerCase();
  return ALLOWED_DETAILS.has(text) ? text : undefined;
}

/**
 * حالة لقطة التمرير كما تسمح معرفتنا بعرضها: Android وحده مع
 * `androidScrollSnapshot` مفعَّل (وبلا `visibleArea`). واجهة الإضافة 8.5.1 لا
 * تعرض حدثاً/API في JavaScript يثبت اكتمال التقاط الصورة، فلا نُسجّل «جاهزية»
 * لمجرد التفعيل ووصول `nativeAdLoaded`: `enabled_loaded` تعني أن الخيار مفعَّل
 * والإعلان محمَّل، وليست ادعاءً بأن صورة اللقطة جاهزة.
 */
export function nativeAdSnapshotState(input: {
  platform: string | null | undefined;
  requested: boolean;
  loaded: boolean;
}): NativeAdSnapshotState {
  if (input.platform !== 'android' || !input.requested) return 'unsupported';
  return input.loaded ? 'enabled_loaded' : 'not_ready';
}

export function createNativeAdTiming(input: {
  placement: AdPlacement;
  now?: () => number;
}): NativeAdTiming {
  const now = input.now ?? Date.now;
  const startedAt = now();
  const list: NativeAdTimingEntry[] = [];
  const push = (
    stage: NativeAdTimingStage,
    detail?: string,
    snapshot?: NativeAdSnapshotState,
  ): void => {
    if (!readTimingFlag()) return;
    const at = now();
    const elapsedMs = Math.max(0, Math.round(at - startedAt));
    const entry: NativeAdTimingEntry = {
      stage,
      elapsedMs,
      at,
      ...(detail ? { detail } : {}),
      ...(snapshot ? { snapshot } : {}),
    };
    list.push(entry);
    if (list.length > 32) list.splice(0, list.length - 32);
    try {
      console.debug('[ads] timing', {
        placement: input.placement,
        stage,
        elapsedMs,
        ...(detail ? { detail } : {}),
        ...(snapshot ? { snapshot } : {}),
      });
    } catch {
      // تعذّر التسجيل لا يمسّ دورة الإعلان.
    }
  };
  return {
    mark(stage, detail) {
      push(stage, safeDetail(detail));
    },
    markSnapshot(state) {
      push('scroll_snapshot', undefined, state);
    },
    entries() {
      return [...list];
    },
    elapsedMs() {
      return Math.max(0, Math.round(now() - startedAt));
    },
  };
}
