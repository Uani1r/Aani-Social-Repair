/**
 * Release stub for the debug native-ad timing module: same exported API, with
 * no timestamps, no entries and no logging. Selected by `vite.config.ts` unless
 * the explicit build flag enables the real module.
 */

import type { AdPlacement } from './types';

export const AD_TIMING_ENABLED = false;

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

export function nativeAdSnapshotState(input: {
  platform: string | null | undefined;
  requested: boolean;
  loaded: boolean;
}): NativeAdSnapshotState {
  if (input.platform !== 'android' || !input.requested) return 'unsupported';
  return input.loaded ? 'enabled_loaded' : 'not_ready';
}

export function createNativeAdTiming(_input: {
  placement: AdPlacement;
  now?: () => number;
}): NativeAdTiming {
  return {
    mark() {
      // No timing log in Release.
    },
    markSnapshot() {
      // No snapshot log in Release.
    },
    entries() {
      return [];
    },
    elapsedMs() {
      return 0;
    },
  };
}
