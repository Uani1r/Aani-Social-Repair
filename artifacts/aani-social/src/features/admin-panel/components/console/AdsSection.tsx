/**
 * القسم 10 — إدارة الإعلانات.
 *
 * تحكم مركزي واحد للإعلانات العادية (الصفحة الرئيسية، Reels، Stories):
 * مفتاح عام، ومفتاح مستقل لكل موضع، وسقف يومي وفاصل إدراج لكل موضع.
 *
 * - كل قراءة وكتابة عبر RPC خادم يتحقق من `admin.ads.manage` ويسجّل التدقيق.
 * - لا علاقة لهذا القسم بـ«اكسب مجاناً» ولا بإعلانات المكافأة ولا بمنح العملات.
 */

import { useCallback, useEffect, useState } from 'react';

import { formatAdminDate } from '../../console/format';
import {
  adminAdsSettings,
  adminAdsUpdateSettings,
  type AdminAdsPlacementSetting,
  type AdminAdsSettings,
} from '../../services/rpc';
import { ConsoleButton, EmptyState, LoadingLine, Notice, ResultLine, Toggle } from './ui';

const PLACEMENT_ORDER = ['home_feed', 'reels', 'stories'] as const;

const PLACEMENT_TITLES: Record<string, string> = {
  home_feed: 'إعلانات الواجهة الرئيسية',
  reels: 'إعلانات الريلز (Reels)',
  stories: 'إعلانات القصة (Stories)',
};

const placementRank = (placement: string): number => {
  const index = PLACEMENT_ORDER.indexOf(placement as (typeof PLACEMENT_ORDER)[number]);
  return index === -1 ? PLACEMENT_ORDER.length : index;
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
    // ترتيب المواضع ثابت: home_feed ثم reels ثم stories، لا ترتيب مفاتيح الاستجابة.
    setDraft(
      [...next.placements].sort(
        (left, right) => placementRank(left.placement) - placementRank(right.placement),
      ),
    );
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

      <div className="aani-console-card" data-testid="ads-card-global">
        <h3 className="aani-console-card__title">التحكم العام</h3>
        <div className="aani-console-inline" data-testid="ads-global-enabled">
          <Toggle
            checked={globalEnabled}
            onChange={setGlobalEnabled}
            label="تشغيل الإعلانات العامة"
            disabled={saving}
          />
          <span>تشغيل الإعلانات العامة</span>
        </div>
      </div>

      {draft.map((item) => {
        const placementDisabled = saving || !globalEnabled;
        const title = PLACEMENT_TITLES[item.placement] ?? item.placement;
        return (
          <div
            className="aani-console-card"
            key={item.placement}
            data-testid={`ads-card-${item.placement}`}
            style={globalEnabled ? undefined : { opacity: 0.45 }}
          >
            <h3 className="aani-console-card__title">{title}</h3>
            <div className="aani-console-inline" data-testid={`ads-enabled-${item.placement}`}>
              <Toggle
                checked={item.enabled}
                onChange={(next) => updatePlacement(item.placement, { enabled: next })}
                label={`تشغيل إعلانات ${title}`}
                disabled={placementDisabled}
              />
              <span>تشغيل إعلانات الموضع</span>
            </div>

            <label className="aani-console-field">
              <span className="aani-console-field__label">
                أقصى عدد إعلانات لكل مستخدم يومياً (من 0 إلى 50)
              </span>
              <input
                className="aani-console-input"
                type="number"
                min={0}
                max={50}
                value={item.maxPerDay}
                disabled={placementDisabled}
                onChange={(event) => updatePlacement(item.placement, {
                  maxPerDay: Number(event.target.value),
                })}
                data-testid={`ads-max-${item.placement}`}
              />
            </label>

            <label className="aani-console-field">
              <span className="aani-console-field__label">
                إدراج إعلان بعد عدد العناصر (من 1 إلى 50)
              </span>
              <input
                className="aani-console-input"
                type="number"
                min={1}
                max={50}
                value={item.insertAfterItems}
                disabled={placementDisabled}
                onChange={(event) => updatePlacement(item.placement, {
                  insertAfterItems: Number(event.target.value),
                })}
                data-testid={`ads-after-${item.placement}`}
              />
            </label>

            <label className="aani-console-field">
              <span className="aani-console-field__label">
                أقل فاصل بين إعلانين بالعناصر (من 1 إلى 50)
              </span>
              <input
                className="aani-console-input"
                type="number"
                min={1}
                max={50}
                value={item.minIntervalItems}
                disabled={placementDisabled}
                onChange={(event) => updatePlacement(item.placement, {
                  minIntervalItems: Number(event.target.value),
                })}
                data-testid={`ads-interval-${item.placement}`}
              />
            </label>
          </div>
        );
      })}

      <div className="aani-console-pagination">
        <ConsoleButton disabled={saving || loading} onClick={() => void save()}>
          {saving ? 'جارٍ الحفظ…' : 'حفظ إعدادات الإعلانات'}
        </ConsoleButton>
      </div>
      {savedAt ? (
        <ResultLine>حُفظت الإعدادات وأُعيدت قراءتها من الخادم: {formatAdminDate(savedAt)}</ResultLine>
      ) : null}

      {!settings && !loading && !error ? <EmptyState>لا إعدادات مقروءة.</EmptyState> : null}
    </div>
  );
}
