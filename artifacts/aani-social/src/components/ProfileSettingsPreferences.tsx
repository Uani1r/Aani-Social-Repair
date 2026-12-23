import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { BellRing } from 'lucide-react';

import { readNativePermissionStatus } from '@/lib/nativePushPermission';
import type { NativePermissionState } from '@/lib/pushNative';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import {
  profilePreferencesPatch,
  readLocalUserPreferences,
  saveLocalUserPreferences,
  userPreferencesFromProfile,
  type UserPreferences,
} from '@/lib/userPreferences';
import {
  DEFAULT_FONT_SIZE,
  FONT_PREFERENCES,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  fontPreferenceOption,
  normalizeFontSize,
  readLocalFontSize,
  readStoredLocalFontPreference,
  resetFontSettings,
  resolveFontPreference,
  saveFontSettings,
  toDatabaseFontPreference,
  type FontPreference,
} from '@/lib/fontPreferences';
import type { Profile } from '@/lib/types';

type NotificationCategory = keyof UserPreferences['notifications'];

export type ProfileSettingsPreferenceScreen = 'notifications' | 'appearance' | 'language' | 'media-quality' | 'font-style';

const NOTIFICATION_PERMISSION_LABELS: Record<NativePermissionState, string> = {
  granted: 'مسموح من إعدادات النظام',
  denied: 'مرفوض من إعدادات النظام',
  prompt: 'لم يُطلب إذن النظام بعد',
  'prompt-with-rationale': 'سيُطلب إذن النظام عند الحاجة',
};

/**
 * حالة إذن النظام للإشعارات تُعرض هنا داخل قسم الإشعارات الموجود (لا بطاقة
 * ولا زر فعيل): لا يُعرض نجاح قبل منح إذن النظام، ولا تُطلب نافذة الإذن من
 * هذا الصف — طلب الإذن نفسه من نظام الهاتف عند أول دخول ناجح وحده.
 */
function NotificationPermissionState() {
  const [status, setStatus] = useState<NativePermissionState | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void readNativePermissionStatus().then(next => {
        if (active) setStatus(next);
      });
    };
    refresh();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', refresh);
    let removeAppState: (() => void) | null = null;
    void (async () => {
      try {
        const { App } = await import('@capacitor/app');
        if (!active) return;
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          if (active && isActive) refresh();
        });
        if (!active) {
          void handle.remove();
          return;
        }
        removeAppState = () => { void handle.remove(); };
      } catch {
        // بلا Capacitor (الويب): يبقى visibilitychange وfocus كافيين.
      }
    })();
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', refresh);
      removeAppState?.();
      removeAppState = null;
    };
  }, []);

  return (
    <div className="profile-settings-row profile-settings-privacy no-notifications-device-status">
      <div className="profile-settings-copy">
        <span className="profile-settings-label">
          <BellRing size={15} aria-hidden="true" style={{ verticalAlign: 'middle', marginInlineEnd: 6 }} />
          إذن الإشعارات
        </span>
        <span className="profile-settings-description">
          {status ? NOTIFICATION_PERMISSION_LABELS[status] : 'جارٍ التحقق من إذن النظام…'}
        </span>
      </div>
    </div>
  );
}

const notificationOptions: { key: NotificationCategory; label: string; description: string }[] = [
  { key: 'messages', label: 'الرسائل', description: 'إشعارات الرسائل الجديدة' },
  { key: 'followers', label: 'المتابعون الجدد', description: 'طلبات ومتابعات الحساب الجديدة' },
  { key: 'interactions', label: 'التفاعلات', description: 'الإعجابات والتعليقات والإشارات' },
  { key: 'stories', label: 'الستوريات', description: 'التفاعلات ومشاهدات القصص' },
];

function PreferenceChoice({
  label,
  description,
  checked,
  onSelect,
}: {
  label: string;
  description: string;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className="profile-settings-choice"
    >
      <span className="profile-settings-copy">
        <span className="profile-settings-label">{label}</span>
        <span className="profile-settings-description">{description}</span>
      </span>
      <span className={`profile-settings-radio${checked ? ' is-selected' : ''}`} aria-hidden="true"><span /></span>
    </button>
  );
}

export default function ProfileSettingsPreferences({
  currentUserId,
  profile,
  onProfileUpdate,
  screen,
}: {
  currentUserId: string;
  profile: Profile;
  onProfileUpdate: (next: Profile) => void;
  screen: ProfileSettingsPreferenceScreen;
}) {
  const [preferences, setPreferences] = useState(() => userPreferencesFromProfile(profile, readLocalUserPreferences(currentUserId)));
  const [fontPreference, setFontPreference] = useState<FontPreference>(() => resolveFontPreference(profile.font_preference, readStoredLocalFontPreference()));
  const [fontSize, setFontSize] = useState<number>(() => readLocalFontSize());
  const [sizeControlOpen, setSizeControlOpen] = useState(false);
  const { setTheme } = useTheme();
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  // عند فتح شاشة الخطوط: استرجاع المحفوظ محلياً — لا قيمة حساب قديمة تسبقه،
  // والاختيار والSlider مؤقتان حتى زر «حفظ وتطبيق» (ترك الشاشة يعيد المحفوظ).
  useEffect(() => {
    if (screen !== 'font-style') return;
    setFontPreference(resolveFontPreference(profile.font_preference, readStoredLocalFontPreference()));
    setFontSize(readLocalFontSize());
    setSizeControlOpen(false);
  }, [screen]);

  const savePreferences = (next: UserPreferences) => {
    const locked: UserPreferences = { ...next, appearance: 'dark' };
    setPreferences(locked);
    saveLocalUserPreferences(currentUserId, locked);
    setTheme('dark');
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next.language === 'ar' ? 'ar' : 'en';
      document.documentElement.dir = next.language === 'ar' ? 'rtl' : 'ltr';
    }
    onProfileUpdate({ ...profile, ...profilePreferencesPatch(locked) });

    saveQueueRef.current = saveQueueRef.current.then(async () => {
      if (!supabaseConfigured) throw new Error('إعدادات Supabase غير مكتملة.');
      const { error } = await supabase
        .from('profiles')
        .update(profilePreferencesPatch(locked))
        .eq('id', currentUserId);
      if (error) throw error;
    }).catch(error => {
      console.error('[profile settings] تعذرت مزامنة التفضيلات:', error);
      toast.error('حُفظ التفضيل على هذا الجهاز، لكن تعذرت مزامنته مع Supabase. تحقق من تطبيق ترحيل التفضيلات.');
    });
  };

  // المزامنة مع الحساب للخطوط التي يقبلها قيد قاعدة البيانات الحالي فقط؛
  // Alexandria (اختيار محلي فقط) وGeeza Pro/SF/Vazirmatn/Readex/Noto Naskh/Mono
  // تبقى محلية على الجهاز بلا تحديث لـprofiles.font_preference.
  const syncFontPreferenceToProfile = (nextFontPreference: FontPreference) => {
    const databaseValue = toDatabaseFontPreference(nextFontPreference);
    if (!databaseValue) return;
    onProfileUpdate({ ...profile, font_preference: databaseValue });

    saveQueueRef.current = saveQueueRef.current.then(async () => {
      if (!supabaseConfigured) throw new Error('إعدادات Supabase غير مكتملة.');
      const { error } = await supabase
        .from('profiles')
        .update({ font_preference: databaseValue })
        .eq('id', currentUserId);
      if (error) throw error;
    }).catch(error => {
      console.error('[profile settings] تعذرت مزامنة الخط:', error);
      toast.error('حُفظ الخط محلياً وطُبّق، لكن تعذرت مزامنته مع الحساب. الاختيار المحلي يبقى المعتمد على هذا الجهاز.');
    });
  };

  const unpersistedFontMessage = (rollbackFailed: boolean | undefined, reset: boolean) => {
    if (rollbackFailed) {
      return reset
        ? 'استُعيد الخط الافتراضي وحجم النص لهذه الجلسة، لكن تعذّر حفظهما أو استرجاع القيم السابقة على هذا الجهاز.'
        : 'طُبّق الخط وحجم النص لهذه الجلسة، لكن تعذّر حفظهما أو استرجاع القيم السابقة على هذا الجهاز.';
    }
    return reset
      ? 'استُعيد الخط الافتراضي وحجم النص لهذه الجلسة فقط، وتعذّر حفظه على هذا الجهاز.'
      : 'طُبّق الخط وحجم النص لهذه الجلسة فقط، وتعذّر حفظه على هذا الجهاز.';
  };

  const saveAndApplyFontSettings = () => {
    const saved = saveFontSettings(fontPreference, fontSize);
    setFontPreference(saved.fontId);
    setFontSize(saved.fontSize);
    if (saved.persisted) {
      toast.success('تم حفظ الخط وحجم النص وتطبيقهما على التطبيق بالكامل.');
      syncFontPreferenceToProfile(saved.fontId);
    } else {
      // فشل localStorage: التطبيق جرى لهذه الجلسة فقط؛ لا رسالة نجاح توحي بالحفظ.
      toast.warning(unpersistedFontMessage(saved.rollbackFailed, false));
    }
  };

  const restoreDefaultFontSettings = () => {
    const restored = resetFontSettings();
    setFontPreference(restored.fontId);
    setFontSize(restored.fontSize);
    if (restored.persisted) {
      toast.success(`تمت استعادة الخط الافتراضي وحجم النص ${DEFAULT_FONT_SIZE}px.`);
      syncFontPreferenceToProfile(restored.fontId);
    } else {
      toast.warning(unpersistedFontMessage(restored.rollbackFailed, true));
    }
  };

  if (screen === 'font-style') {
    const selectedFont = fontPreferenceOption(fontPreference);
    const previewStyle = {
      '--font-preview-family': selectedFont.family,
      // font-scale: off — معاينة الحجم المطلق المختار (لا تُضاعف بمقياس الصفحة)
      fontSize: `${fontSize}px`,
    } as CSSProperties;
    return (
      <div className="profile-settings-font-preferences font-settings-panel px-4 pb-6 pt-2">
        <h3 className="font-settings-heading">الخطوط وحجم النص</h3>
        <p className="profile-settings-note">اختر الخط وحجم النص لمعاينة فورية؛ لا يُطبّق على التطبيق ولا يُحفظ إلا عند الضغط على «حفظ وتطبيق».</p>
        <div className="font-grid" id="fontGrid" role="radiogroup" aria-label="نوع الخط">
          {FONT_PREFERENCES.map((font, index) => {
            const active = fontPreference === font.id;
            return (
              <button
                key={font.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={`الخط ${index + 1}`}
                data-font-id={font.id}
                onClick={() => setFontPreference(font.id)}
                className={`font-option-btn${active ? ' active' : ''}`}
              >
                <span className={`font-option-preview ${font.previewClass}`} aria-hidden="true">آني</span>
              </button>
            );
          })}
        </div>
        <div className="size-preview-text font-choice-preview font-preview-live" dir="rtl" aria-live="polite" style={previewStyle}>
          آني
        </div>
        <button
          type="button"
          className="font-size-toggle"
          id="toggleSizeBtn"
          aria-expanded={sizeControlOpen}
          aria-controls="sizeControlBox"
          onClick={() => setSizeControlOpen(open => !open)}
        >
          <span>حجم النص الافتراضي</span>
          <span className="font-size-value" id="currentSizeBadge">{fontSize}px</span>
        </button>
        {sizeControlOpen ? (
          <div className="size-control-box" id="sizeControlBox">
            <div className="size-range-labels" dir="rtl">
              <span>صغير (12px)</span>
              <strong className="font-size-value" id="sliderValueLabel">{fontSize}px</strong>
              <span>كبير (24px)</span>
            </div>
            <input
              type="range"
              id="fontSizeSlider"
              className="size-slider"
              min={MIN_FONT_SIZE}
              max={MAX_FONT_SIZE}
              step={1}
              value={fontSize}
              onChange={event => setFontSize(normalizeFontSize(event.target.value))}
              aria-label="حجم النص"
              aria-valuemin={MIN_FONT_SIZE}
              aria-valuemax={MAX_FONT_SIZE}
              aria-valuenow={fontSize}
              aria-valuetext={`${fontSize} بكسل`}
            />
            <div className="size-preview-text font-preview-live" id="sizePreviewText" dir="rtl" style={previewStyle}>
              آني
            </div>
          </div>
        ) : null}
        <button
          type="button"
          id="saveFontSettingsBtn"
          className="save-settings-btn"
          onClick={saveAndApplyFontSettings}
        >
          حفظ وتطبيق على التطبيق بالكامل
        </button>
        <button
          type="button"
          className="profile-settings-action reset-settings-btn mt-3 w-full"
          onClick={restoreDefaultFontSettings}
        >
          استعادة الإعدادات الافتراضية ({DEFAULT_FONT_SIZE}px)
        </button>
        <p className="profile-settings-note mt-2">الخط الافتراضي هو الخيار الأول في القائمة — حجم النص الافتراضي {DEFAULT_FONT_SIZE}px.</p>
      </div>
    );
  }

  if (screen === 'notifications') {
    return (
      <div className="profile-settings-preferences px-4 pb-6 pt-2">
        <p className="profile-settings-note">تتحكم هذه المفاتيح في الإشعارات التي تظهر داخل قائمة الإشعارات، وتُزامَن مع حسابك.</p>
        <NotificationPermissionState />
        {notificationOptions.map(option => {
          const enabled = preferences.notifications[option.key];
          return (
            <div key={option.key} className="profile-settings-row profile-settings-privacy">
              <div className="profile-settings-copy">
                <span className="profile-settings-label">{option.label}</span>
                <span className="profile-settings-description">{option.description}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label={option.label}
                onClick={() => savePreferences({
                  ...preferences,
                  notifications: { ...preferences.notifications, [option.key]: !enabled },
                })}
                className={`profile-settings-switch${enabled ? ' is-enabled' : ''}`}
              >
                <span />
              </button>
            </div>
          );
        })}
      </div>
    );
  }

  if (screen === 'appearance') {
    return (
      <div className="profile-settings-preferences px-4 pb-6 pt-2">
        <p className="profile-settings-note">الوضع الداكن هو مظهر التطبيق الوحيد حالياً ولا يمكن تغييره.</p>
        <div role="radiogroup" aria-label="المظهر">
          <PreferenceChoice label="داكن" description="الوضع الداكن مفعّل دائماً" checked onSelect={() => savePreferences({ ...preferences, appearance: 'dark' })} />
        </div>
      </div>
    );
  }

  if (screen === 'language') {
    return (
      <div className="profile-settings-preferences px-4 pb-6 pt-2">
        <p className="profile-settings-note">يتغير اتجاه الواجهة ولغتها المعلنة فوراً ويُحفظ الاختيار في حسابك؛ بعض النصوص ما زالت بالعربية.</p>
        <div role="radiogroup" aria-label="اللغة">
          <PreferenceChoice label="العربية" description="من اليمين إلى اليسار" checked={preferences.language === 'ar'} onSelect={() => savePreferences({ ...preferences, language: 'ar' })} />
          <PreferenceChoice label="English" description="Left to right" checked={preferences.language === 'en'} onSelect={() => savePreferences({ ...preferences, language: 'en' })} />
        </div>
      </div>
    );
  }

  return (
    <div className="profile-settings-preferences px-4 pb-6 pt-2">
      <p className="profile-settings-note">تُحفظ جودة الرفع في حسابك وتُستخدم تلقائياً عند رفع الصور. لا يُضغط الفيديو.</p>
      <div role="radiogroup" aria-label="جودة الوسائط">
        <PreferenceChoice label="جودة HD" description="الحفاظ على جودة الصور" checked={preferences.mediaQuality === 'hd'} onSelect={() => savePreferences({ ...preferences, mediaQuality: 'hd' })} />
        <PreferenceChoice label="توفير البيانات" description="ضغط الصور قبل رفعها" checked={preferences.mediaQuality === 'data-saving'} onSelect={() => savePreferences({ ...preferences, mediaQuality: 'data-saving' })} />
      </div>
    </div>
  );
}
