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
  type LanguagePreference,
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
import { setLanguage, useTranslation } from '@/i18n';

type NotificationCategory = keyof UserPreferences['notifications'];

export type ProfileSettingsPreferenceScreen = 'notifications' | 'appearance' | 'language' | 'media-quality' | 'font-style';

const NOTIFICATION_PERMISSION_KEYS: Record<NativePermissionState, string> = {
  granted: 'settings.permissionGranted',
  denied: 'settings.permissionDenied',
  prompt: 'settings.permissionPrompt',
  'prompt-with-rationale': 'settings.permissionPromptWithRationale',
};

/**
 * حالة إذن النظام للإشعارات تُعرض هنا داخل قسم الإشعارات الموجود (لا بطاقة
 * ولا زر فعيل): لا يُعرض نجاح قبل منح إذن النظام، ولا تُطلب نافذة الإذن من
 * هذا الصف — طلب الإذن نفسه من نظام الهاتف عند أول دخول ناجح وحده.
 */
function NotificationPermissionState() {
  const { t } = useTranslation();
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
          {t('settings.permissionLabel')}
        </span>
        <span className="profile-settings-description">
          {status ? t(NOTIFICATION_PERMISSION_KEYS[status]) : t('settings.permissionChecking')}
        </span>
      </div>
    </div>
  );
}

const notificationOptions: { key: NotificationCategory; labelKey: string; descriptionKey: string }[] = [
  { key: 'messages', labelKey: 'settings.messages', descriptionKey: 'settings.messagesDescription' },
  { key: 'followers', labelKey: 'settings.followers', descriptionKey: 'settings.followersDescription' },
  { key: 'interactions', labelKey: 'settings.interactions', descriptionKey: 'settings.interactionsDescription' },
  { key: 'stories', labelKey: 'settings.stories', descriptionKey: 'settings.storiesDescription' },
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
  const { t } = useTranslation();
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
    onProfileUpdate({ ...profile, ...profilePreferencesPatch(locked) });

    saveQueueRef.current = saveQueueRef.current.then(async () => {
      if (!supabaseConfigured) throw new Error('Supabase is not configured.');
      const { error } = await supabase
        .from('profiles')
        .update(profilePreferencesPatch(locked))
        .eq('id', currentUserId);
      if (error) throw error;
    }).catch(error => {
      console.error('[profile settings] تعذرت مزامنة التفضيلات:', error);
      toast.error(t('settings.preferencesSyncFailed'));
    });
  };

  // تبديل اللغة: فوري بلا Reload وبلا خروج، ويُحدَّث حقل language_preference
  // وحده في الحساب (لا بقية التفضيلات)، مع الحفاظ على الاختيار المحلي عند فشل المزامنة.
  const saveLanguage = (language: LanguagePreference) => {
    const next: UserPreferences = { ...preferences, language };
    setPreferences(next);
    saveLocalUserPreferences(currentUserId, next);
    setLanguage(language, { persist: true });
    onProfileUpdate({ ...profile, language_preference: language });

    saveQueueRef.current = saveQueueRef.current.then(async () => {
      if (!supabaseConfigured) throw new Error('Supabase is not configured.');
      const { error } = await supabase
        .from('profiles')
        .update({ language_preference: language })
        .eq('id', currentUserId);
      if (error) throw error;
      toast.success(t('settings.languageSaved'));
    }).catch(error => {
      console.error('[profile settings] تعذرت مزامنة اللغة:', error);
      toast.error(t('settings.languageSyncFailed'));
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
      if (!supabaseConfigured) throw new Error('Supabase is not configured.');
      const { error } = await supabase
        .from('profiles')
        .update({ font_preference: databaseValue })
        .eq('id', currentUserId);
      if (error) throw error;
    }).catch(error => {
      console.error('[profile settings] تعذرت مزامنة الخط:', error);
      toast.error(t('settings.fontSyncFailed'));
    });
  };

  const unpersistedFontMessage = (rollbackFailed: boolean | undefined, reset: boolean) => {
    if (rollbackFailed) {
      return reset ? t('settings.fontSaveFailedResetNotice') : t('settings.fontSaveFailedNotice');
    }
    return reset ? t('settings.fontSaveFailedResetSessionNotice') : t('settings.fontSaveFailedSessionNotice');
  };

  const saveAndApplyFontSettings = () => {
    const saved = saveFontSettings(fontPreference, fontSize);
    setFontPreference(saved.fontId);
    setFontSize(saved.fontSize);
    if (saved.persisted) {
      toast.success(t('settings.fontSavedToast'));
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
      toast.success(t('settings.fontResetToast', { size: DEFAULT_FONT_SIZE }));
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
        <h3 className="font-settings-heading">{t('settings.fontTitle')}</h3>
        <p className="profile-settings-note">{t('settings.fontNote')}</p>
        <div className="font-grid" id="fontGrid" role="radiogroup" aria-label={t('settings.fontGroupLabel')}>
          {FONT_PREFERENCES.map((font, index) => {
            const active = fontPreference === font.id;
            return (
              <button
                key={font.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={t('settings.fontOptionLabel', { index: index + 1 })}
                data-font-id={font.id}
                onClick={() => setFontPreference(font.id)}
                className={`font-option-btn${active ? ' active' : ''}`}
              >
                <span className={`font-option-preview ${font.previewClass}`} aria-hidden="true">{t('settings.fontPreviewWord')}</span>
              </button>
            );
          })}
        </div>
        <div className="size-preview-text font-choice-preview font-preview-live" dir="rtl" aria-live="polite" style={previewStyle}>
          {t('settings.fontPreviewWord')}
        </div>
        <button
          type="button"
          className="font-size-toggle"
          id="toggleSizeBtn"
          aria-expanded={sizeControlOpen}
          aria-controls="sizeControlBox"
          onClick={() => setSizeControlOpen(open => !open)}
        >
          <span>{t('settings.fontSizeDefault')}</span>
          <span className="font-size-value" id="currentSizeBadge">{fontSize}px</span>
        </button>
        {sizeControlOpen ? (
          <div className="size-control-box" id="sizeControlBox">
            <div className="size-range-labels" dir="rtl">
              <span>{t('settings.fontSizeSmall')}</span>
              <strong className="font-size-value" id="sliderValueLabel">{fontSize}px</strong>
              <span>{t('settings.fontSizeLarge')}</span>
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
              aria-label={t('settings.fontSizeLabel')}
              aria-valuemin={MIN_FONT_SIZE}
              aria-valuemax={MAX_FONT_SIZE}
              aria-valuenow={fontSize}
              aria-valuetext={t('settings.fontSizeUnit', { size: fontSize })}
            />
            <div className="size-preview-text font-preview-live" id="sizePreviewText" dir="rtl" style={previewStyle}>
              {t('settings.fontPreviewWord')}
            </div>
          </div>
        ) : null}
        <button
          type="button"
          id="saveFontSettingsBtn"
          className="save-settings-btn"
          onClick={saveAndApplyFontSettings}
        >
          {t('settings.saveFontApply')}
        </button>
        <button
          type="button"
          className="profile-settings-action reset-settings-btn mt-3 w-full"
          onClick={restoreDefaultFontSettings}
        >
          {t('settings.restoreDefaults', { size: DEFAULT_FONT_SIZE })}
        </button>
        <p className="profile-settings-note mt-2">{t('settings.fontDefaultNote', { size: DEFAULT_FONT_SIZE })}</p>
      </div>
    );
  }

  if (screen === 'notifications') {
    return (
      <div className="profile-settings-preferences px-4 pb-6 pt-2">
        <p className="profile-settings-note">{t('settings.notificationsNote')}</p>
        <NotificationPermissionState />
        {notificationOptions.map(option => {
          const enabled = preferences.notifications[option.key];
          return (
            <div key={option.key} className="profile-settings-row profile-settings-privacy">
              <div className="profile-settings-copy">
                <span className="profile-settings-label">{t(option.labelKey)}</span>
                <span className="profile-settings-description">{t(option.descriptionKey)}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label={t(option.labelKey)}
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
        <p className="profile-settings-note">{t('settings.appearanceNote')}</p>
        <div role="radiogroup" aria-label={t('settings.appearanceLabel')}>
          <PreferenceChoice label={t('settings.darkMode')} description={t('settings.darkModeDescription')} checked onSelect={() => savePreferences({ ...preferences, appearance: 'dark' })} />
        </div>
      </div>
    );
  }

  if (screen === 'language') {
    return (
      <div className="profile-settings-preferences px-4 pb-6 pt-2">
        <p className="profile-settings-note">{t('settings.languageNote')}</p>
        <div role="radiogroup" aria-label={t('settings.languageLabel')}>
          <PreferenceChoice label={t('settings.arabicLabel')} description={t('settings.arabicDescription')} checked={preferences.language === 'ar'} onSelect={() => saveLanguage('ar')} />
          <PreferenceChoice label={t('settings.kurdishLabel')} description={t('settings.kurdishDescription')} checked={preferences.language === 'ckb'} onSelect={() => saveLanguage('ckb')} />
          <PreferenceChoice label={t('settings.englishLabel')} description={t('settings.englishDescription')} checked={preferences.language === 'en'} onSelect={() => saveLanguage('en')} />
        </div>
      </div>
    );
  }

  return (
    <div className="profile-settings-preferences px-4 pb-6 pt-2">
      <p className="profile-settings-note">{t('settings.mediaQualityNote')}</p>
      <div role="radiogroup" aria-label={t('settings.mediaQualityLabel')}>
        <PreferenceChoice label={t('settings.hdQuality')} description={t('settings.hdQualityDescription')} checked={preferences.mediaQuality === 'hd'} onSelect={() => savePreferences({ ...preferences, mediaQuality: 'hd' })} />
        <PreferenceChoice label={t('settings.dataSaver')} description={t('settings.dataSaverDescription')} checked={preferences.mediaQuality === 'data-saving'} onSelect={() => savePreferences({ ...preferences, mediaQuality: 'data-saving' })} />
      </div>
    </div>
  );
}
