import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, MapPin, RefreshCw } from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useLocation } from 'wouter';
import { toast } from 'sonner';

import Avatar from '@/components/Avatar';
import UserIdentity from '@/components/UserIdentity';
import { ListSkeleton } from '@/components/Skeletons';
import { Switch } from '@/components/ui/switch';
import { useOverlayBack } from '@/hooks/useOverlayBack';
import { releaseOverlayBackForNavigation } from '@/lib/overlayBack';
import { registerRealtimeReconnect } from '@/lib/realtimeReconnect';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { displayName, type Profile } from '@/lib/types';
import {
  LOCATION_GENERIC_MESSAGE,
  LOCATION_REQUEST_LABEL,
  LOCATION_RETRY_LABEL,
  initialLocationPhase,
  runNearbyLocationRequest,
} from '@/lib/nearbyLocationFlow';
import {
  readCachedRegion,
  writeCachedRegion,
  type NearbyLocationStatus,
  type AdminDivision,
  type NearbyRegion,
  type NearbyCoords,
  type NearbyPerson,
  requestCurrentLocation,
  saveMyLocation,
  getMyLocation,
  resolveAdminDivision,
  fetchNearbyPeople,
  fetchGovernorates,
  fetchDistricts,
  fetchSubDistricts,
  regionDisplayName,
} from '@/lib/nearbyLocation';

type NearbyUsersSheetProps = {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
  currentProfile: Profile | null;
  /** مزامنة ملف المستخدم بعد تغيير مفتاح الظهور */
  onProfileUpdate: (next: Profile) => void;
};

/** حالة تحميل القائمة. */
type PeopleState =
  | { status: 'loading'; people: NearbyPerson[]; errorText: '' }
  | { status: 'ready'; people: NearbyPerson[]; errorText: '' }
  | { status: 'empty'; people: []; errorText: '' }
  | { status: 'error'; people: NearbyPerson[]; errorText: string };

// فحص دوري صامت أثناء فتح الشاشة والتبويب ظاهر.
const REFRESH_INTERVAL_MS = 6000;
// جمع تحديثات Realtime المتقاربة في طلب واحد.
const REALTIME_DEBOUNCE_MS = 600;
// أقل مدة بين محاولتي إعادة بناء قناة Realtime.
const CHANNEL_REBUILD_COOLDOWN_MS = 5000;

/**
 * شاشة «الأشخاص القريبون».
 *
 * determinism:
 *   - الموقع يُحدَّد عبر Geolocation API ويُحفظ في جدول مستقل
 *     (public.user_nearby_locations) بعيداً عن profiles.city/location.
 *   - لا يُشترط وجود مدينة في الملف الشخصي، ولا يُعدّل أي ملف شخصي.
 *   - المفتاح (is_nearby_visible) يُحدّث متفائلاً مع التراجع عند الفشل،
 *     ويمنع النقر المتزامن أثناء الحفظ.
 *   - شريط التنقل العلوي يسمح التنقل بين المحافظة/القضاء/الناحية مع
 *     تمييز المستوى النشط وإمكانية الرجوع للمستوى الأعلى.
 *   - Realtime على الملفات الشخصية + فحص دوري صامت كل 6 ثوانٍ لتحديث
 *     القائمة عند تغير الموقع/الظهور/التعطيل، مع تجاهل نتائج الطلبات القديمة.
 */
export default function NearbyUsersSheet({
  open,
  onClose,
  currentUserId,
  currentProfile,
  onProfileUpdate,
}: NearbyUsersSheetProps) {
  // زر الرجوع (الهاتف/المتصفح) يغلق الشاشة ويعيدك لنفس المكان
  useOverlayBack(open, onClose);
  const [, navigate] = useLocation();

  // ---------- مراجع ----------
  const cityRef = useRef<NearbyRegion | null>(null);
  const hasPeopleRef = useRef(false);
  const requestSeqRef = useRef(0);
  const debounceRef = useRef<number | null>(null);
  const locationLockRef = useRef(false);

  // ---------- حالة تحديد الموقع ----------
  const [locationStatus, setLocationStatus] = useState<NearbyLocationStatus>('idle');
  // رسالة عربية واحدة لسبب الفشل (رفض/تعذر GPS/مهلة/فشل الحفظ).
  const [locationError, setLocationError] = useState('');
  // اختيار المنطقة يدوياً بدل انتظار الموقع.
  const [manualMode, setManualMode] = useState(false);
  const [coords, setCoords] = useState<NearbyCoords | null>(null);
  const [region, setRegion] = useState<NearbyRegion | null>(null);
  // المنطقة المطبقة فعلياً في الجلب (قد تختلف عن region المعروضة أثناء التنقل اليدوي)
  const [activeRegion, setActiveRegion] = useState<NearbyRegion | null>(null);
  // مستوى التنقل الحالي في شريط المناطق
  const [navLevel, setNavLevel] = useState<'governorate' | 'district' | 'sub_district' | null>(null);
  // المحافظات المتاحة لاختيار يدوي
  const [governorates, setGovernorates] = useState<AdminDivision[]>([]);
  const [districts, setDistricts] = useState<AdminDivision[]>([]);
  const [subDistricts, setSubDistricts] = useState<AdminDivision[]>([]);

  // ---------- حالة الظهور ----------
  const [nearbyVisible, setNearbyVisible] = useState(() => currentProfile?.is_nearby_visible !== false);
  const [togglingVisible, setTogglingVisible] = useState(false);

  // ---------- حالة القائمة ----------
  const [peopleState, setPeopleState] = useState<PeopleState>({
    status: 'loading',
    people: [],
    errorText: '',
  });

  // مزامنة المفتاح مع الملف الشخصي إذا تغيّر من مكان آخر
  useEffect(() => {
    if (togglingVisible) return;
    setNearbyVisible(currentProfile?.is_nearby_visible !== false);
  }, [currentProfile?.is_nearby_visible, togglingVisible]);

  const commitPeople = useCallback((people: NearbyPerson[]) => {
    hasPeopleRef.current = people.length > 0;
    // تحديث مباشر للقائمة دون إعادة الشاشة إلى loading — فلا يهتز التمرير
    setPeopleState({ status: 'ready', people, errorText: '' });
  }, []);

  const setError = useCallback((message: string, keep: boolean = false) => {
    setPeopleState((previous) => {
      if (keep && previous.status === 'ready') return previous;
      return {
        status: 'error',
        people: previous.status === 'ready' ? previous.people : [],
        errorText: message,
      };
    });
  }, []);

  // ---------- جلب القائمة ----------
  const refresh = useCallback(async () => {
    if (!supabaseConfigured) {
      setError('إعدادات الاتصال بقاعدة البيانات غير مكتملة.', true);
      return;
    }

    const region = cityRef.current;
    if (!region) return; // لا منطقة → لا جلب (لا يُطلب من المستخدم مدينة)

    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    try {
      const { data, error } = await fetchNearbyPeople({
        governorateId: region.governorate?.id ?? null,
        districtId: region.district?.id ?? null,
        subDistrictId: region.subDistrict?.id ?? null,
        limit: 50,
      });
      if (error) throw new Error(error);
      if (seq !== requestSeqRef.current) return;

      if (data.length === 0) {
        setPeopleState({ status: 'empty', people: [], errorText: '' });
      } else {
        commitPeople(data);
      }
    } catch (error) {
      if (seq !== requestSeqRef.current) return;
      console.warn('[nearby] تعذر تحديث قائمة الأشخاص القريبين:', error);
      if (!hasPeopleRef.current) {
        setPeopleState({
          status: 'error',
          people: [],
          errorText: 'تعذر تحميل الأشخاص القريبين. تحقق من الاتصال ثم أعد المحاولة.',
        });
      }
    }
  }, [commitPeople, setError]);

  const scheduleRefresh = useCallback(() => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      void refresh();
    }, REALTIME_DEBOUNCE_MS);
  }, [refresh]);

  // ---------- تحميل المحافظات للاختيار اليدوي ----------
  const loadGovernorates = useCallback(async () => {
    const { data, error } = await fetchGovernorates();
    if (!error && data) setGovernorates(data);
  }, []);

  // ---------- استعادة الموقع / تحديد الموقع ----------
  // تسلسل:
  //   1. كاش region محلي (فوري)
  //   2. آخر موقع محفوظ في الجدول المستقل (aani_my_nearby_location)
  //   3. طلب إذن Geolocation → حفظ → تحديد區域
  // 실패 مؤقت لا يمسح الموقع المحفوظ.
  useEffect(() => {
    if (!open) return undefined;
    let active = true;

    const init = async () => {
      // (1) كاش فوري
      const cached = readCachedRegion(currentUserId);
      if (cached) {
        setRegion(cached);
        setActiveRegion(cached);
        cityRef.current = cached;
        if (typeof cached.latitude === 'number' && typeof cached.longitude === 'number') {
          setCoords({
            latitude: cached.latitude,
            longitude: cached.longitude,
            accuracy: cached.accuracy,
            timestamp: cached.timestamp || 0,
          });
        }
        setLocationStatus('located');
        setPeopleState((previous) =>
          previous.status === 'ready' ? previous : { status: 'loading', people: [], errorText: '' },
        );
        void refresh();
        void loadGovernorates();
        return;
      }

      // (2) آخر موقع محفوظ في المصدر المستقل
      setLocationStatus('locating');
      setPeopleState({ status: 'loading', people: [], errorText: '' });
      const { data: saved, error: savedError } = await getMyLocation();
      if (!active) return;
      if (savedError || !saved) {
        // (3) لا موقع محفوظ: لا حالة انتظار وهمية. يبقى الطلب مربوطاً بضغطة
        // المستخدم على «السماح بتحديد موقعي»، فلا يُطلب الإذن من useEffect.
        setLocationStatus(initialLocationPhase(null) === 'saved' ? 'located' : 'idle');
        setLocationError('');
        return;
      }

      setCoords(saved);
      const emptyRegion: NearbyRegion = { governorate: null, district: null, subDistrict: null };
      setRegion(emptyRegion);
      setActiveRegion(emptyRegion);
      cityRef.current = emptyRegion;
      setLocationStatus('located');

      // تحديد المنطقة الإدارية من الإحداثيات
      const { data: division, error: divError } = await resolveAdminDivision(saved.latitude, saved.longitude);
      if (!active) return;
      if (divError || !division) {
        // الإحداثيات محفوظة والمنطقة غير مؤكدة → عرض على أساس الإحداثيات مع خيار يدوي
        void refresh();
        void loadGovernorates();
        return;
      }

      setRegion(division);
      setActiveRegion(division);
      cityRef.current = division;
      writeCachedRegion(currentUserId, { ...division, ...saved });
      await saveMyLocation({
        latitude: saved.latitude,
        longitude: saved.longitude,
        accuracy: saved.accuracy,
        governorateId: division.governorate?.id ?? null,
        districtId: division.district?.id ?? null,
        subDistrictId: division.subDistrict?.id ?? null,
      });
      void refresh();
      void loadGovernorates();
    };

    void init();

    return () => {
      active = false;
    };
  }, [open, currentUserId, refresh, loadGovernorates]);

  // ---------- طلب الإذن وتحديد الموقع (من ضغطة المستخدم فقط) ----------
  const handleRequestLocation = useCallback(async () => {
    if (locationLockRef.current || !supabaseConfigured) return;
    locationLockRef.current = true;
    setManualMode(false);
    setLocationError('');
    setLocationStatus('requesting');

    try {
      // طلب فعلي مرتبط بالضغطة، ثم حفظ الإحداثيات — لا تُعتبر محددة قبل
      // نجاح الحفظ، ولا يُكتب في الكاش موقع لم يُحفظ.
      const outcome = await runNearbyLocationRequest({
        request: requestCurrentLocation,
        save: async (position) =>
          saveMyLocation({
            latitude: position.latitude,
            longitude: position.longitude,
            accuracy: position.accuracy,
          }),
      });

      if (outcome.status !== 'located') {
        setLocationStatus(outcome.status);
        setLocationError(outcome.message);
        return;
      }

      const position = outcome.coords;
      setCoords(position);
      setLocationStatus('locating');

      // تحديد المنطقة الإدارية من الإحداثيات المحفوظة
      const { data: division, error: divError } = await resolveAdminDivision(position.latitude, position.longitude);
      if (divError || !division) {
        const emptyRegion: NearbyRegion = { governorate: null, district: null, subDistrict: null };
        setRegion(emptyRegion);
        setActiveRegion(emptyRegion);
        cityRef.current = emptyRegion;
        setLocationStatus('located');
        writeCachedRegion(currentUserId, { governorate: null, district: null, subDistrict: null, ...position });
        void refresh();
        void loadGovernorates();
        return;
      }

      setRegion(division);
      setActiveRegion(division);
      cityRef.current = division;
      setLocationStatus('located');
      writeCachedRegion(currentUserId, { ...division, ...position });
      // تحديث المنطقة على الموقع المحفوظ (فشله لا يلغي نجاح حفظ الإحداثيات).
      try {
        await saveMyLocation({
          latitude: position.latitude,
          longitude: position.longitude,
          accuracy: position.accuracy,
          governorateId: division.governorate?.id ?? null,
          districtId: division.district?.id ?? null,
          subDistrictId: division.subDistrict?.id ?? null,
        });
      } catch (error) {
        console.warn('[nearby] تعذر تحديث المنطقة على الموقع المحفوظ:', error);
      }
      void refresh();
      void loadGovernorates();
    } catch (error) {
      console.error('[nearby] تعذر تحديد الموقع:', error);
      setLocationStatus('failed');
      setLocationError(LOCATION_GENERIC_MESSAGE);
    } finally {
      locationLockRef.current = false;
    }
  }, [supabaseConfigured, currentUserId, loadGovernorates, refresh]);

  const handleRetryLocation = useCallback(() => {
    setLocationError('');
    void handleRequestLocation();
  }, [handleRequestLocation]);

  const handleManualRegion = useCallback(() => {
    setManualMode(true);
    setLocationError('');
    void loadGovernorates();
  }, [loadGovernorates]);

  // ---------- التنقل بين المستويات الإدارية ----------
  const handleSelectGovernorate = useCallback((gov: AdminDivision) => {
    const next: NearbyRegion = { governorate: gov, district: null, subDistrict: null };
    setRegion(next);
    setActiveRegion(next);
    cityRef.current = next;
    setNavLevel('governorate');
    writeCachedRegion(currentUserId, { ...next, ...(coords || {}) });
    void refresh();
  }, [currentUserId, coords]);

  const handleSelectDistrict = useCallback((dist: AdminDivision) => {
    if (!activeRegion?.governorate) return;
    const next: NearbyRegion = { governorate: activeRegion.governorate, district: dist, subDistrict: null };
    setRegion(next);
    setActiveRegion(next);
    cityRef.current = next;
    setNavLevel('district');
    writeCachedRegion(currentUserId, { ...next, ...(coords || {}) });
    void refresh();
  }, [activeRegion, currentUserId, coords]);

  const handleSelectSubDistrict = useCallback((sub: AdminDivision) => {
    if (!activeRegion?.district) return;
    const next: NearbyRegion = {
      governorate: activeRegion.governorate,
      district: activeRegion.district,
      subDistrict: sub,
    };
    setRegion(next);
    setActiveRegion(next);
    cityRef.current = next;
    setNavLevel('sub_district');
    writeCachedRegion(currentUserId, { ...next, ...(coords || {}) });
    void refresh();
  }, [activeRegion, currentUserId, coords]);

  const handleGoUp = useCallback(() => {
    let next: NearbyRegion | null;
    if (navLevel === 'sub_district') {
      setNavLevel('district');
      next = {
        governorate: activeRegion?.governorate ?? null,
        district: activeRegion?.district ?? null,
        subDistrict: null,
      };
    } else if (navLevel === 'district') {
      setNavLevel('governorate');
      next = { governorate: activeRegion?.governorate ?? null, district: null, subDistrict: null };
    } else {
      setNavLevel(null);
      next = null;
    }
    setActiveRegion(next);
    cityRef.current = next;
    void refresh();
  }, [navLevel, activeRegion, refresh]);

  // ---------- الأقضية / النواحي للمستوى النشط ----------
  useEffect(() => {
    if (!activeRegion?.governorate) {
      setDistricts([]);
      setSubDistricts([]);
      return;
    }
    const governorate = activeRegion.governorate;
    if (!governorate) return;
    void (async () => {
      const { data } = await fetchDistricts(governorate.id);
      setDistricts(data || []);
    })();
  }, [activeRegion?.governorate]);

  useEffect(() => {
    if (!activeRegion?.district) {
      setSubDistricts([]);
      return;
    }
    const district = activeRegion.district;
    if (!district) return;
    void (async () => {
      const { data } = await fetchSubDistricts(district.id);
      setSubDistricts(data || []);
    })();
  }, [activeRegion?.district]);

  // ---------- التحديث التلقائي: Realtime + فحص دوري صامت + عودة التبويب ----------
  useEffect(() => {
    if (!open || !supabaseConfigured) return undefined;

    let disposed = false;
    let channel: RealtimeChannel | null = null;
    let lastRebuildAt = 0;

    const buildChannel = () => {
      if (disposed) return;
      channel = supabase
        .channel(`aani-nearby-${currentUserId}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'profiles' },
          () => scheduleRefresh(),
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'profiles' },
          () => scheduleRefresh(),
        )
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') rebuildChannel();
        });
    };

    const rebuildChannel = () => {
      if (disposed) return;
      const channelState: string = channel ? channel.state : '';
      if (channelState === 'joined' || channelState === 'joining') return;
      const now = Date.now();
      if (now - lastRebuildAt < CHANNEL_REBUILD_COOLDOWN_MS) return;
      lastRebuildAt = now;
      if (channel) void supabase.removeChannel(channel);
      channel = null;
      buildChannel();
    };

    buildChannel();

    const offReconnect = registerRealtimeReconnect(() => {
      rebuildChannel();
      void refresh();
    });

    const isVisible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
    const interval = window.setInterval(() => {
      if (!isVisible()) return;
      void refresh();
    }, REFRESH_INTERVAL_MS);

    return () => {
      disposed = true;
      offReconnect();
      window.clearInterval(interval);
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      if (channel) void supabase.removeChannel(channel);
    };
  }, [open, currentUserId, refresh, scheduleRefresh]);

  // ---------- مفتاح الظهور (متفائل مع التراجع، منع النقر المتزامن) ----------
  const handleToggleNearbyVisible = async (next: boolean) => {
    if (togglingVisible || !supabaseConfigured || !currentProfile) return;
    const previous = nearbyVisible;

    setNearbyVisible(next);
    setTogglingVisible(true);

    const { error } = await supabase
      .from('profiles')
      .update({ is_nearby_visible: next })
      .eq('id', currentUserId);
    setTogglingVisible(false);

    if (error) {
      setNearbyVisible(previous);
      toast.error(
        next
          ? 'تعذر تشغيل الظهور في الأشخاص القريبين. حاول مرة أخرى.'
          : 'تعذر إيقاف الظهور في الأشخاص القريبين. حاول مرة أخرى.',
      );
      return;
    }

    onProfileUpdate({ ...currentProfile, is_nearby_visible: next });
    toast.success(
      next
        ? 'أصبح ملفك ظاهراً في قائمة الأشخاص القريبين في منطقتك.'
        : 'تم إخفاء ملفك من قائمة الأشخاص القريبين عند الجميع.',
    );
  };

  // فتح الملف الشخصي
  const openProfile = (personId: string) => {
    releaseOverlayBackForNavigation();
    onClose();
    navigate(`/profile/${encodeURIComponent(personId)}`);
  };

  if (!open) return null;

  const activeLabel = regionDisplayName(activeRegion) || 'لم يتم تحديد منطقة';
  const peopleCount =
    peopleState.status === 'ready' ? peopleState.people.length : 0;
  const isLocatingOrRequesting = locationStatus === 'locating' || locationStatus === 'requesting';

  return createPortal(
    <div
      className="nearby-users-screen"
      role="dialog"
      aria-modal="true"
      aria-label="الأشخاص القريبون"
      dir="rtl"
    >
      <header className="nearby-users-header">
        <button
          type="button"
          onClick={onClose}
          aria-label="رجوع"
          className="nearby-users-back"
        >
          <ArrowRight size={24} />
        </button>
        <h1 className="nearby-users-title">الأشخاص القريبون</h1>

        <div className="nearby-users-toggle">
          <span className="nearby-users-toggle-label">الظهور</span>
          <Switch
            dir="ltr"
            className="nearby-users-switch"
            checked={nearbyVisible}
            disabled={togglingVisible || !supabaseConfigured}
            onCheckedChange={(value) => void handleToggleNearbyVisible(value)}
            aria-label="الظهور في قائمة الأشخاص القريبين"
          />
        </div>

        <div className="nearby-users-region">
          <MapPin size={12} aria-hidden="true" />
          <span className="nearby-users-region-name" title={activeLabel}>
            {activeLabel}
          </span>
          {isLocatingOrRequesting && (
            <RefreshCw size={12} className="nearby-users-region-spinner" aria-label="جاري تحديد الموقع" />
          )}
        </div>
      </header>

      {/* ---------- شريط التنقل بين المناطق ---------- */}
      <nav className="nearby-users-region-bar" aria-label="التنقل بين المناطق الإدارية">
        <button
          type="button"
          onClick={handleGoUp}
          disabled={navLevel === null}
          aria-label="الرجوع للمستوى الأعلى"
          className="nearby-users-region-up"
        >
          <ArrowRight size={18} />
        </button>

        <div className="nearby-users-region-path">
          {activeRegion?.governorate && (
            <button
              type="button"
              onClick={() => handleSelectGovernorate(activeRegion.governorate!)}
              aria-current={navLevel === 'governorate' ? 'true' : undefined}
              className={`nearby-users-region-chip ${navLevel === 'governorate' ? 'nearby-users-region-chip--active' : ''}`}
            >
              كل {activeRegion.governorate.nameAr}
            </button>
          )}
          {activeRegion?.district && (
            <>
              <span className="nearby-users-region-separator">›</span>
              <button
                type="button"
                onClick={() => handleSelectDistrict(activeRegion.district!)}
                aria-current={navLevel === 'district' ? 'true' : undefined}
                className={`nearby-users-region-chip ${navLevel === 'district' ? 'nearby-users-region-chip--active' : ''}`}
              >
                {activeRegion.district.nameAr}
              </button>
            </>
          )}
          {activeRegion?.subDistrict && (
            <>
              <span className="nearby-users-region-separator">›</span>
              <button
                type="button"
                onClick={() => handleSelectSubDistrict(activeRegion.subDistrict!)}
                aria-current={navLevel === 'sub_district' ? 'true' : undefined}
                className={`nearby-users-region-chip ${navLevel === 'sub_district' ? 'nearby-users-region-chip--active' : ''}`}
              >
                {activeRegion.subDistrict.nameAr}
              </button>
            </>
          )}
        </div>

        <span className="nearby-users-region-count">{peopleCount} شخص</span>

        <button
          type="button"
          onClick={handleManualRegion}
          className="nearby-users-region-manual"
          aria-label="تحديد المنطقة يدوياً"
        >
          تحديد يدوياً
        </button>
      </nav>

      {/* ---------- أخطية الأقضية / النواحي للمستوى النشط ---------- */}
      {navLevel === 'governorate' && districts.length > 0 && (
        <div className="nearby-users-level-list">
          <span className="nearby-users-level-title">أقضية المنطقة:</span>
          <div className="nearby-users-level-options">
            {districts.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => handleSelectDistrict(d)}
                className="nearby-users-level-option"
              >
                {d.nameAr}
              </button>
            ))}
          </div>
        </div>
      )}

      {navLevel === 'district' && subDistricts.length > 0 && (
        <div className="nearby-users-level-list">
          <span className="nearby-users-level-title">نواحي القضاء:</span>
          <div className="nearby-users-level-options">
            {subDistricts.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => handleSelectSubDistrict(s)}
                className="nearby-users-level-option"
              >
                {s.nameAr}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="nearby-users-list">
        {/* حالات تحديد الموقع: طلب صريح بضغطة، بلا انتظار وهمي */}
        {isLocatingOrRequesting && !hasPeopleRef.current && (
          <div className="nearby-users-note">
            <RefreshCw size={26} />
            <p>{locationStatus === 'requesting' ? 'جاري طلب إذن الموقع…' : 'جاري تحديد الموقع…'}</p>
          </div>
        )}

        {!isLocatingOrRequesting
          && !manualMode
          && (locationStatus === 'idle' || locationStatus === 'denied' || locationStatus === 'failed') && (
          <div className="nearby-users-note">
            <MapPin size={26} />
            <p role={locationStatus === 'idle' ? undefined : 'alert'}>
              {locationError || 'لرؤية من حولك، اسمح بالوصول إلى موقعك.'}
            </p>
            <button
              type="button"
              className="nearby-users-retry"
              disabled={!supabaseConfigured}
              onClick={() => {
                if (locationStatus === 'idle') void handleRequestLocation();
                else handleRetryLocation();
              }}
            >
              {locationStatus === 'idle' ? LOCATION_REQUEST_LABEL : LOCATION_RETRY_LABEL}
            </button>
            <button
              type="button"
              className="nearby-users-retry"
              onClick={handleManualRegion}
            >
              تحديد المنطقة يدوياً
            </button>
          </div>
        )}

        {manualMode && (
          <div className="nearby-users-note">
            <p>اختر محافظتك لعرض الأشخاص القريبين.</p>
            {governorates.length > 0 ? (
              <div className="nearby-users-level-options">
                {governorates.map((gov) => (
                  <button
                    key={gov.id}
                    type="button"
                    onClick={() => handleSelectGovernorate(gov)}
                    className="nearby-users-level-option"
                  >
                    {gov.nameAr}
                  </button>
                ))}
              </div>
            ) : (
              <p>جارٍ تحميل المحافظات…</p>
            )}
          </div>
        )}

        {peopleState.status === 'loading' && !hasPeopleRef.current && (
          <ListSkeleton count={8} avatarClass="h-12 w-12" className="px-4 py-2" />
        )}

        {peopleState.status === 'error' && !hasPeopleRef.current && (
          <p role="alert" className="nearby-users-error">{peopleState.errorText}</p>
        )}

        {peopleState.status === 'empty' && (
          <div className="nearby-users-note">
            <MapPin size={26} />
            <p>لا يوجد أشخاص في هذه المنطقة حالياً.</p>
          </div>
        )}

        {peopleState.status === 'ready' && peopleState.people.length > 0 && (
          <ul>
            {peopleState.people.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  className="nearby-users-row"
                  onClick={() => openProfile(person.id)}
                >
                  <Avatar profile={person} large />
                  <UserIdentity
                    name={displayName(person)}
                    username={person.username}
                    className="min-w-0 flex-1"
                    nameClassName="text-sm font-semibold text-white"
                    usernameClassName="text-xs text-zinc-400"
                  />
                  {(person.governorate_name_ar || person.district_name_ar || person.sub_district_name_ar) && (
                    <span className="nearby-users-chip">
                      <MapPin size={11} />
                      {person.governorate_name_ar || person.district_name_ar || person.sub_district_name_ar}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}
