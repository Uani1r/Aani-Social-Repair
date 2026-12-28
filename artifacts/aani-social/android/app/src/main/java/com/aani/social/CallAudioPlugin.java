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
                return true;
            }

            // ما قبل Android 12: المسار عبر setSpeakerphoneOn ثم التحقق من الحالة.
            audioManager.setSpeakerphoneOn(speakerOn);
            if (audioManager.isSpeakerphoneOn() != speakerOn) {
                return false;
            }
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private AudioDeviceInfo findOutputDevice(AudioManager audioManager, int type) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return null;
        }
        AudioDeviceInfo fallback = null;
        for (AudioDeviceInfo device : audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            if (device.getType() != type) {
                continue;
            }
            if (device.isSink()) {
                return device;
            }
            fallback = fallback == null ? device : fallback;
        }
        return fallback;
    }

    private boolean requestAudioFocus(AudioManager audioManager) {
        if (focusRequest != null) {
            return true;
        }
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attributes)
                .setAcceptsDelayedFocusGain(false)
                .setOnAudioFocusChangeListener(focusChange -> { /* الصوت يبقى على مسار المكالمة */ })
                .build();
            result = audioManager.requestAudioFocus(focusRequest);
        } else {
            result = audioManager.requestAudioFocus(
                focusChange -> { /* الصوت يبقى على مسار المكالمة */ },
                AudioManager.STREAM_VOICE_CALL,
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
            );
        }
        boolean granted = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        if (!granted && focusRequest != null) {
            focusRequest = null;
        }
        return granted;
    }

    private void releaseFocus(AudioManager audioManager) {
        if (focusRequest != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            audioManager.abandonAudioFocusRequest(focusRequest);
        } else {
            audioManager.abandonAudioFocus(null);
        }
        focusRequest = null;
    }

    /** تحرير موارد الصوت عند انتهاء المكالمة أو تدمير الصفحة. */
    private void release() {
        final AudioManager audioManager = manager();
        if (audioManager == null) {
            return;
        }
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
        releaseFocus(audioManager);
    }

    @Override
    public void handleOnDestroy() {
        release();
        super.handleOnDestroy();
    }
}
