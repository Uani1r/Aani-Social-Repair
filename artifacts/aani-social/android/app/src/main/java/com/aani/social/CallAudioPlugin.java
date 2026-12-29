package com.aani.social;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * جسر مسار صوت المكالمة على Android: سماعة الأذن الداخلية مقابل مكبر الصوت.
 *
 * لا يُستعمل مستوى صوت عنصر HTML بديلاً عن المسار: التحويل هنا على مدير الصوت
 * نفسه (MODE_IN_COMMUNICATION + setCommunicationDevice على Android 12+،
 * وsetSpeakerphoneOn قبلها)، ولا يُعلن النجاح إلا بعد التأكد من المسار الفعلي.
 * يُطلب Audio Focus بخصائص مكالمة صوتية، ويُحرَّر في reset عند انتهاء المكالمة
 * مع إعادة الوضع والمسار الافتراضيين فلا يتسرب مسار مكالمة إلى التالية.
 *
 * مسارات WebRTC والميكروفون لا تُمسّ: هذا يغيّر مخرج الصوت فقط.
 */
@CapacitorPlugin(name = "CallAudio")
public class CallAudioPlugin extends Plugin {

    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private AudioManager.OnAudioFocusChangeListener legacyFocusListener;
    private boolean routeApplied = false;

    private AudioManager manager() {
        if (audioManager == null) {
            audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        }
        return audioManager;
    }

    @PluginMethod
    public void setRoute(PluginCall call) {
        String route = call.getString("route", "earpiece");
        boolean speakerOn = "speaker".equals(route);
        if (!applyRoute(speakerOn)) {
            rollbackRoute();
            call.reject("audio_route_failed", "تعذر تحويل مخرج الصوت");
            return;
        }
        JSObject result = new JSObject();
        result.put("route", speakerOn ? "speaker" : "earpiece");
        call.resolve(result);
    }

    @PluginMethod
    public void reset(PluginCall call) {
        release();
        call.resolve();
    }

    private boolean applyRoute(boolean speakerOn) {
        final AudioManager audioManager = manager();
        if (audioManager == null) {
            return false;
        }
        try {
            if (!requestAudioFocus(audioManager)) {
                return false;
            }
            audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                AudioDeviceInfo target = findOutputDevice(
                    audioManager,
                    speakerOn ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                );
                if (target == null) {
                    return false;
                }
                if (!audioManager.setCommunicationDevice(target)) {
                    return false;
                }
                AudioDeviceInfo current = audioManager.getCommunicationDevice();
                if (current == null || current.getType() != target.getType()) {
                    return false;
                }
                routeApplied = true;
                return true;
            }

            // ما قبل Android 12: المسار عبر setSpeakerphoneOn ثم التحقق من الحالة.
            audioManager.setSpeakerphoneOn(speakerOn);
            if (audioManager.isSpeakerphoneOn() != speakerOn) {
                return false;
            }
            routeApplied = true;
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private AudioDeviceInfo findOutputDevice(AudioManager audioManager, int type) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return null;
        }
        for (AudioDeviceInfo device : audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            if (device.getType() == type && device.isSink()) {
                return device;
            }
        }
        return null;
    }

    private boolean requestAudioFocus(AudioManager audioManager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest != null) {
                return true;
            }
            AudioAttributes attributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attributes)
                .setAcceptsDelayedFocusGain(false)
                .setOnAudioFocusChangeListener(focusChange -> { /* الصوت يبقى على مسار المكالمة */ })
                .build();
            int result = audioManager.requestAudioFocus(focusRequest);
            if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                focusRequest = null;
                return false;
            }
            return true;
        }
        if (legacyFocusListener != null) {
            return true;
        }
        legacyFocusListener = focusChange -> { /* الصوت يبقى على مسار المكالمة */ };
        int result = audioManager.requestAudioFocus(
            legacyFocusListener,
            AudioManager.STREAM_VOICE_CALL,
            AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
        );
        if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            legacyFocusListener = null;
            return false;
        }
        return true;
    }

    private void releaseFocus(AudioManager audioManager) {
        if (audioManager == null) {
            focusRequest = null;
            legacyFocusListener = null;
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest != null) {
                audioManager.abandonAudioFocusRequest(focusRequest);
                focusRequest = null;
            }
        }
        if (legacyFocusListener != null) {
            audioManager.abandonAudioFocus(legacyFocusListener);
            legacyFocusListener = null;
        }
    }

    /** إعادة المسار والوضع ثم تحرير التركيز الصوتي (يُستدعى عند الفشل أيضاً). */
    private void rollbackRoute() {
        final AudioManager audioManager = manager();
        if (audioManager != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    audioManager.clearCommunicationDevice();
                } else {
                    audioManager.setSpeakerphoneOn(false);
                }
                audioManager.setMode(AudioManager.MODE_NORMAL);
            } catch (Exception ignored) {
                // الإنهاء لا يفشل أبداً
            }
        }
        releaseFocus(audioManager);
        routeApplied = false;
    }

    /** تحرير موارد الصوت عند انتهاء المكالمة أو تدمير الصفحة؛ آمن عند التكرار. */
    private void release() {
        if (!routeApplied && focusRequest == null && legacyFocusListener == null) {
            return;
        }
        rollbackRoute();
    }

    @Override
    public void handleOnDestroy() {
        release();
        super.handleOnDestroy();
    }
}
