package com.aani.social;

import android.content.Context;
import android.content.Intent;
import android.location.LocationManager;
import android.provider.Settings;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.location.LocationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;
import com.google.android.gms.location.Priority;

/**
 * جسر موقع Android الأصلي لشاشة «الأشخاص القريبون».
 *
 * يقرأ حالة خدمة الموقع الفعلية من النظام، وعند إيقافها يعرض نافذة Android
 * النظامية عبر SettingsClient + LocationSettingsRequest + ResolvableApiException،
 * وإن تعذّر عرضها يفتح صفحة إعدادات الموقع الرسمية مباشرة. لا يفعّل GPS بنفسه
 * ولا يمنح إذناً: ينتظر نتيجة النظام ثم يعيد قراءة الحالة الفعلية.
 */
@CapacitorPlugin(name = "AaniLocationSettings")
public class AaniLocationSettingsPlugin extends Plugin {

    private ActivityResultLauncher<IntentSenderRequest> resolutionLauncher;
    private ActivityResultLauncher<Intent> settingsLauncher;
    private PluginCall pendingCall;

    @Override
    public void load() {
        resolutionLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> finishServiceRequest("system-dialog")
        );
        settingsLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> finishServiceRequest("settings")
        );
    }

    @PluginMethod
    public void checkLocationService(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(serviceState()));
    }

    @PluginMethod
    public void requestLocationSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pendingCall != null) {
                call.reject("Location settings request already in progress");
                return;
            }
            if (isLocationEnabled()) {
                JSObject result = serviceState();
                result.put("via", "already-enabled");
                call.resolve(result);
                return;
            }

            pendingCall = call;
            LocationSettingsRequest request = new LocationSettingsRequest.Builder()
                .addLocationRequest(new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 10_000L).build())
                .setNeedBle(false)
                .build();

            try {
                LocationServices.getSettingsClient(getActivity())
                    .checkLocationSettings(request)
                    .addOnSuccessListener(getActivity(), response -> finishServiceRequest("already-enabled"))
                    .addOnFailureListener(getActivity(), error -> {
                        if (error instanceof ResolvableApiException) {
                            try {
                                resolutionLauncher.launch(
                                    new IntentSenderRequest.Builder(((ResolvableApiException) error).getResolution()).build()
                                );
                                return;
                            } catch (Exception ignored) {
                                // تعذّر عرض نافذة النظام: نعود إلى صفحة الإعدادات الرسمية.
                            }
                        }
                        openSettingsScreen();
                    });
            } catch (Exception error) {
                openSettingsScreen();
            }
        });
    }

    private void openSettingsScreen() {
        try {
            settingsLauncher.launch(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
        } catch (Exception error) {
            finishServiceRequest("unavailable");
        }
    }

    private void finishServiceRequest(String via) {
        PluginCall call = pendingCall;
        pendingCall = null;
        if (call == null) {
            return;
        }
        JSObject result = serviceState();
        result.put("via", via);
        call.resolve(result);
    }

    private JSObject serviceState() {
        JSObject result = new JSObject();
        result.put("enabled", isLocationEnabled());
        return result;
    }

    private boolean isLocationEnabled() {
        LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        return manager != null && LocationManagerCompat.isLocationEnabled(manager);
    }

    @Override
    public void handleOnDestroy() {
        if (pendingCall != null) {
            pendingCall.reject("Location settings closed");
            pendingCall = null;
        }
    }
}
