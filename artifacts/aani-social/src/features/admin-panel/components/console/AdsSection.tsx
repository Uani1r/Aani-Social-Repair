/**
 * القسم 10 — إدارة الإعلانات.
 *
 * تحكم مركزي واحد للإعلانات العادية (الصفحة الرئيسية، Reels، Stories):
 * مفتاح عام، ومفتاح مستقل لكل موضع، وسقف يومي وفاصل إدراج لكل موضع.
 *
 * - كل قراءة وكتابة عبر RPC خادم يتحقق من `admin.ads.manage` ويسجّل التدقيق.
 * - لا علاقة لهذا القسم بـ«اكسب مجاناً» ولا بإعلانات المكافأة ولا بمنح العملات.
 * - حالة المزوّد تُعرض كما هي من بيئة البناء: بلا معرّفات لا إعلان ولا ادّعاء.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import { Capacitor } from '@capacitor/core';

import { isWebAdConfigured, isWebRewardedConfigured, type AdPlacement } from '@/lib/ads';
import {
  adsDiagnostics,
  describeAdPlacementState,
  describePopularityBannerState,
  type AdsDiagnosticPlatform,
} from '@/lib/ads/diagnostics';
import { readPopularityBannerUnitFor } from '@/lib/ads/popularityBanner';
import { isWebPopularityAdConfigured } from '@/lib/ads/providerWeb';
import { readNativeUnit } from '@/lib/ads/providerNative';
import { formatAdminDate } from '../../console/format';
import { adminAdsSettings, adminAdsUpdateSettings, type AdminAdsPlacementSetting, type AdminAdsSettings } from '../../services/rpc';
import { ConsoleButton, EmptyState, LoadingLine, Notice, ResultLine, StatusPill } from './ui';

const PLACEMENT_LABELS: Record<string, string> = {
  home_feed: 'الصفحة الرئيسية',
  reels: 'Reels',
  stories: 'Stories',
};

/** اسم المنصة الفعلية كما تُقرأ من Capacitor.getPlatform(). */
const PLATFORM_LABELS: Record<AdsDiagnosticPlatform, string> = {
  android: 'Android (AdMob)',
  ios: 'iOS (AdMob)',
  web: 'الويب (Google Ad Manager)',
};

type DraftPlacement = AdminAdsPlacementSetting;

export default function AdsSection() {
  const [settings, setSettings] = useState<AdminAdsSettings | null>(null);
  const [globalEnabled, setGlobalEnabled] = useState(false);
  const [draft, setDraft] = useState<DraftPlacement[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const apply = useCallback((next: AdminAdsSettings) => {
    setSettings(next);
    setGlobalEnabled(next.globalEnabled);
    setDraft(next.placements);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await adminAdsSettings();
    if (result.ok) apply(result.data);
    else setError(result.error);
    setLoading(false);
  }, [apply]);

  useEffect(() => {
    void load();
  }, [load]);

  const updatePlacement = (placement: string, patch: Partial<DraftPlacement>) => {
    setDraft((prev) => prev.map((item) => (
      item.placement === placement ? { ...item, ...patch } : item
    )));
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await adminAdsUpdateSettings({
      globalEnabled,
      placements: draft.map((item) => ({
        placement: item.placement,
        enabled: item.enabled,
        maxPerDay: item.maxPerDay,
        insertAfterItems: item.insertAfterItems,
        minIntervalItems: item.minIntervalItems,
      })),
    });
    if (result.ok) {
      // تُعرض الحالة الفعلية المقروءة من الخادم بعد الحفظ، لا مسودة الواجهة.
      apply(result.data);
      setSavedAt(new Date().toISOString());
    } else {
      setError(result.error);
    }
    setSaving(false);
  };

  // منصة Capacitor الفعلية: android وios منفصلتان — لا قيمة «native» واحدة
  // تجمع المنصتين، فلا يُعرض Reels «مدعوماً» على iOS بحكم Android.
  const platform: AdsDiagnosticPlatform = Capacitor.isNativePlatform()
    ? (Capacitor.getPlatform() === 'ios' ? 'ios' : 'android')
    : 'web';

  // إعدادات التشخيص من قراءة الإدارة نفسها: المفتاح العام ومفتاح كل موضع.
  const diagnosticSettings = useMemo(
    () =>
      settings
        ? {
            globalEnabled: settings.globalEnabled,
            placementEnabled: (placement: AdPlacement) =>
              settings.placements.some(
                (item) => item.placement === placement && item.enabled,
              ),
          }
        : null,
    [settings],
  );

  // حالة كل موضع من إعداداته ووحدته وحدها: لا موضع يُعلن سليماً بفحص موضع آخر،
  // ولا تُعرض «مفعّل» إذا كانت وحدته غير مضبوطة. لا معرّفات ولا أسرار هنا.
  const diagnostics = useMemo(
    () =>
      adsDiagnostics({
        platform,
        settings: diagnosticSettings,
        webUnitFor: (placement) => isWebAdConfigured(placement),
        // وحدة منصة هذا التشخيص وحدها: لا معرّف Android يُحسب لإعلان iOS.
        nativeUnitFor: (placement, nativePlatform) =>
          readNativeUnit(placement, nativePlatform),
        // بانر الشعبية: وحدة كل منصة وحدها (Android ثم القديم لـAndroid وحده،
        // وiOS وحدته، والويب وحدة GAM مع شبكة GAM) — لا متغيّر Android للجميع.
        popularityBannerUnitFor: (bannerPlatform) =>
          readPopularityBannerUnitFor(bannerPlatform),
        popularityBannerWebConfigured: isWebPopularityAdConfigured(),
        rewardedWebConfigured: isWebRewardedConfigured(),
      }),
    [platform, diagnosticSettings],
  );

  return (
    <div className="aani-console-section">
      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          آخر تحديث: {settings?.updatedAt ? formatAdminDate(settings.updatedAt) : 'غير متاح'}
        </span>
        <ConsoleButton disabled={loading || saving} onClick={() => void load()}>
          {loading ? 'جارٍ القراءة…' : 'إعادة القراءة'}
        </ConsoleButton>
      </div>

      {loading && !settings ? <LoadingLine text="جارٍ قراءة إعدادات الإعلانات من الخادم…" /> : null}
      {error ? <Notice tone="strong">رفض الخادم العملية: {error}</Notice> : null}

      <div className="aani-console-card">
        <h3 className="aani-console-card__title">التحكم العام</h3>
        <label className="aani-console-inline">
          <input
            type="checkbox"
            checked={globalEnabled}
            disabled={saving}
            onChange={(event) => setGlobalEnabled(event.target.checked)}
            data-testid="ads-global-enabled"
          />
          <span>تشغيل الإعلانات العامة</span>
        </label>
        <Notice>
          إيقافه يُخفي الإعلانات العادية من الصفحة الرئيسية وReels وStories على الويب
          والتطبيقين، ولا يوقف «اكسب مجاناً» ولا إعلانات المكافأة ولا منح العملات.
        </Notice>
      </div>

      {draft.map((item) => (
        <div className="aani-console-card" key={item.placement}>
          <h3 className="aani-console-card__title">
            إعدادات {PLACEMENT_LABELS[item.placement] ?? item.placement}
          </h3>
          <label className="aani-console-inline">
            <input
              type="checkbox"
              checked={item.enabled}
              disabled={saving}
              onChange={(event) => updatePlacement(item.placement, { enabled: event.target.checked })}
              data-testid={`ads-enabled-${item.placement}`}
            />
            <span>تشغيل إعلانات هذا الموضع</span>
          </label>

          <label className="aani-console-inline">
            <span>أقصى عدد إعلانات لكل مستخدم يومياً (0–50)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={item.maxPerDay}
              disabled={saving}
              onChange={(event) => updatePlacement(item.placement, {
                maxPerDay: Number(event.target.value),
              })}
              data-testid={`ads-max-${item.placement}`}
            />
          </label>

          <label className="aani-console-inline">
            <span>إدراج إعلان بعد عدد العناصر (1–50)</span>
            <input
              type="number"
              min={1}
              max={50}
              value={item.insertAfterItems}
              disabled={saving}
              onChange={(event) => updatePlacement(item.placement, {
                insertAfterItems: Number(event.target.value),
              })}
              data-testid={`ads-after-${item.placement}`}
            />
          </label>

          <label className="aani-console-inline">
            <span>أقل فاصل بين إعلانين بالعناصر (1–50)</span>
            <input
              type="number"
              min={1}
              max={50}
              value={item.minIntervalItems}
              disabled={saving}
              onChange={(event) => updatePlacement(item.placement, {
                minIntervalItems: Number(event.target.value),
              })}
              data-testid={`ads-interval-${item.placement}`}
            />
          </label>
        </div>
      ))}

      <div className="aani-console-pagination">
        <ConsoleButton disabled={saving || loading} onClick={() => void save()}>
          {saving ? 'جارٍ الحفظ…' : 'حفظ إعدادات الإعلانات'}
        </ConsoleButton>
      </div>
      {savedAt ? (
        <ResultLine>حُفظت الإعدادات وأُعيدت قراءتها من الخادم: {formatAdminDate(savedAt)}</ResultLine>
      ) : null}

      <div className="aani-console-card">
        <h3 className="aani-console-card__title">حالة النظام لكل موضع</h3>
        <div className="aani-console-inline">
          <StatusPill>التحكم العام: {diagnostics.globalEnabled ? 'مفعّل' : 'موقوف'}</StatusPill>
          <span data-testid="ads-status-rewarded-web">
            <StatusPill>
              مكافأة الويب: {diagnostics.rewardedWeb === 'configured'
                ? 'وحدة مضبوطة'
                : 'وحدة غير مضبوطة'}
            </StatusPill>
          </span>
          <span data-testid="ads-status-rewarded-native">
            <StatusPill>
              مكافأة الأجهزة: {diagnostics.rewardedNative === 'server_verification_required'
                ? 'تحتاج تحققاً خادمياً (SSV)'
                : 'غير مدعومة على الويب'}
            </StatusPill>
          </span>
          <span data-testid="ads-status-popularity-banner">
            <StatusPill>
              بانر الشعبية ({diagnostics.popularityBanner.format}):{' '}
              {describePopularityBannerState(diagnostics.popularityBanner)}
            </StatusPill>
          </span>
        </div>
        <Notice>
          المنصة الحالية: {PLATFORM_LABELS[diagnostics.platform]} — وحدات المواضع تُقرأ
          من بيئة البناء بلا طباعة معرّفاتها. «مفعّل» لا تُعرض إلا إذا كانت وحدة هذا
          الموضع نفسه مضبوطة، وReels Native داخل التسلسل على Android وحده (iOS غير
          مدعوم في هذا الإصدار).
        </Notice>
        <Notice>
          مكافأة الويب تُقرأ من إعداد المكافأة العام، ومكافأة الأجهزة لا تُثبت جهوزيتها
          من العميل: حكمها في الخادم (جلسة ad-reward-session وSSV)، فلا يُعلن Android
          جاهزاً لأن إعداد مكافأة الويب موجود.
        </Notice>
        <Notice>
          بانر وسم الشعبية: على Android وiOS إعلان AdMob أصلي (NativeAdFeed — Small
          120px) بوحدة كل منصة وحدها، وعلى الويب GAM بانر أفقي 320×50 عبر GPT يحتاج
          VITE_ADS_WEB_NETWORK_CODE وVITE_ADS_WEB_UNIT_POPULARITY_BANNER معاً. غياب
          وحدة منصة = «وحدة غير مضبوطة» عليها وحدها بلا مساحة محجوزة، ونجاح البناء لا
          يُعدّ إثباتاً لظهور الإعلان.
        </Notice>
        <Notice>
          تسجيل الظهور والحد اليومي خادميان (يوم العراق Asia/Baghdad)، والعميل لا يعدّل العدّاد
          ولا يتجاوز السقف.
        </Notice>
      </div>

      {diagnostics.placements.map((item) => (
        <div
          className="aani-console-card"
          key={`status-${item.placement}`}
          data-testid={`ads-status-${item.placement}`}
        >
          <h3 className="aani-console-card__title">
            {PLACEMENT_LABELS[item.placement] ?? item.placement}
          </h3>
          <div className="aani-console-inline">
            <StatusPill>{item.provider === 'gam' ? 'ويب GAM' : 'أصلي AdMob'}</StatusPill>
            <StatusPill>{PLATFORM_LABELS[item.platform]}</StatusPill>
            <StatusPill>{describeAdPlacementState(item)}</StatusPill>
          </div>
          <Notice>
            صيغة الموضع على هذه المنصة: {item.format}. الحالة هنا
            من إعدادات هذا الموضع ووحدته وحدها، لا من فحص موضع آخر، ولا تُعرض «مفعّل» بلا
            وحدة مضبوطة.
          </Notice>
        </div>
      ))}

      {!settings && !loading && !error ? <EmptyState>لا إعدادات مقروءة.</EmptyState> : null}
    </div>
  );
}
