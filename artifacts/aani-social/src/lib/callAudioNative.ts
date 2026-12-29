import { Capacitor, registerPlugin } from '@capacitor/core';

import type { CallAudioNativeBridge, CallAudioRoute } from '@/lib/callAudioRoute';

/**
 * جسر مسار صوت المكالمة الأصلي (Capacitor): AudioManager على Android
 * وAVAudioSession على iOS. لا يُستدعى على الويب: هناك يعود null فيُستخدم
 * بديل setSinkId، وبلا أي دعم فعلي لا تُعلن حالة سبيكر.
 */
type CallAudioPlugin = {
  setRoute: (options: { route: CallAudioRoute }) => Promise<void>;
  reset: () => Promise<void>;
};

const CallAudio = registerPlugin<CallAudioPlugin>('CallAudio');

export async function createNativeCallAudioBridge(): Promise<CallAudioNativeBridge | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const platform = Capacitor.getPlatform();
  if (platform !== 'android' && platform !== 'ios') return null;
  return {
    setRoute: async route => {
      await CallAudio.setRoute({ route });
    },
    reset: async () => {
      await CallAudio.reset();
    },
  };
}
