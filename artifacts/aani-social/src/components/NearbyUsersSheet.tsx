import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, ChevronLeft, Loader2, MapPin, Search, X } from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useLocation } from 'wouter';
import { toast } from 'sonner';

import Avatar from '@/components/Avatar';
import UserIdentity from '@/components/UserIdentity';
import { ListSkeleton } from '@/components/Skeletons';
import { useOverlayBack } from '@/hooks/useOverlayBack';
import { releaseOverlayBackForNavigation } from '@/lib/overlayBack';
import { registerRealtimeReconnect } from '@/lib/realtimeReconnect';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { displayName, type Profile } from '@/lib/types';
import {
  LOCATION_GENERIC_MESSAGE,
  LOCATION_SERVICE_DISABLED_MESSAGE,
  resolveNearbyOpenPlan,
  runNearbyLocationRequest,
} from '@/lib/nearbyLocationFlow';
import {
  createAndroidLocationServiceBridge,
  ensureAndroidLocationService,
} from '@/lib/nearbyLocationAndroid';
import {
  divisionNamesFor,
  fetchDistricts,
  fetchGovernorates,
  fetchNearbyPeople,
  getMyLocationState,
  readCachedRegion,
  requestCurrentLocation,
  resolveAdminDivision,
  saveMyLocation,
  saveNearbyVisibility,
  writeCachedRegion,
  type AdminDivision,
  type NearbyCoords,
  type NearbyPerson,
  type NearbyRegion,
} from '@/lib/nearbyLocation';
import {
  EMPTY_REGION,
  LOCATION_PICKER_ROOT,
  UNSUPPORTED_MESSAGE,
  areaLabel,
  canGoUp,
  filterDivisions,
  generalRegion,
  governorateOnlyRegion,
  locationFreshness,
  parentRegion,
  peopleCountLabel,
  personAreaLabel,
  phaseMessage,
  pickerAfterGovernorate,
  pickerAllLabel,
  pickerAllRegion,
  pickerParentView,
  pickerTitle,
  pickerViewForRegion,
  regionForDistrict,
  regionKey,
  regionQuery,
  resetGeneralRegion,
  resolveNearbyVisible,
  type LocationPickerView,
  type NearbyPhase,
} from '@/lib/nearbyLocationPolicy';

type NearbyUsersSheetProps = {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
  currentProfile: Profile | null;
  /** مزامنة ملف المستخدم بعد تغيير مفتاح الظهور */
  onProfileUpdate: (next: Profile) => void;
  /** فتح من السياق المحفوظ بعد الرجوع من ملف شخصي */
  restoreSession?: boolean;
};

type PeopleState =
  | { status: 'loading'; people: NearbyPerson[]; errorText: '' }
  | { status: 'ready'; people: NearbyPerson[]; errorText: '' }
  | { status: 'empty'; people: []; errorText: '' }
  | { status: 'error'; people: NearbyPerson[]; errorText: string };

type NearbySessionState = {
  region: NearbyRegion;
  phase: NearbyPhase;
  phaseError: string;
  peopleState: PeopleState;
  nearbyVisible: boolean;
  pickerOpen: boolean;
  pickerView: LocationPickerView;
  pickerSearch: string;
  governorates: AdminDivision[];
  districts: AdminDivision[];
  pickerLoading: boolean;
  pickerError: string;
  scrollTop: number;
};

// سياق جلسة القائمة لكل حساب: المنطقة والقائمة ومفتاح الظهور وواجهة الاختيار
// وموضع التمرير، لتعود الشاشة كما هي عند الرجوع من ملف فتح من القائمة.
const nearbySessionByUser = new Map<string, NearbySessionState>();

function NearbyVisibilitySwitch({
  checked,
  disabled,
  label,
  onCheckedChange,
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  onCheckedChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      dir="ltr"
      className="nearby-users-switch"
      onClick={() => onCheckedChange(!checked)}
    >
      <span className="nearby-users-switch__thumb" aria-hidden="true" />
    </button>
  );
}

// فحص دوري صامت أثناء فتح الشاشة والتبويب ظاهر — بلا أي طلب موقع أو إذن.
const REFRESH_INTERVAL_MS = 8000;
const REALTIME_DEBOUNCE_MS = 600;
const CHANNEL_REBUILD_COOLDOWN_MS = 5000;
const REBUILD_BASE_DELAY_MS = 1000;
const REBUILD_MAX_DELAY_MS = 30000;
const REBUILD_JITTER_RATIO = 0.2;

/**
 * شاشة «الأشخاص القريبون» — RTL، خلفية سوداء، صفوف بلا بطاقات.
 *
 * دورة البيانات:
 *   geolocation → aani_upsert_nearby_location (الخادم يحسب التقسيم) →
 *   منطقة محفوظة → aani_nearby_people_by_location(معرّفات التقسيم).
 *
 * الموقع يُطلب **تلقائياً** عند الفتح إن لم يوجد موقع حديث موثوق، مرة واحدة
 * لكل فتح؛ التحديث الدوري وRealtime لا يطلبان موقعاً ولا إذناً.
 */
export default function NearbyUsersSheet({
  open,
  onClose,
  currentUserId,
  currentProfile,
  onProfileUpdate,
  restoreSession = false,
}: NearbyUsersSheetProps) {
  const [restoredSession] = useState<NearbySessionState | undefined>(() => {
    if (restoreSession) return nearbySessionByUser.get(currentUserId);
    nearbySessionByUser.delete(currentUserId);
    return undefined;
  });
  useOverlayBack(open, onClose, {
    restoreData: { type: 'nearby-users' },
    replaceHistory: Boolean(restoredSession),
  });
  const [, navigate] = useLocation();

  const requestSeqRef = useRef(0);
  const lifecycleSeqRef = useRef(0);
  const locateGuardRef = useRef(false);
  const resetGuardRef = useRef(false);
  const locateOwnerRef = useRef(0);
  const resetOwnerRef = useRef(0);
  const toggleOwnerRef = useRef(0);
  const togglePreviousVisibleRef = useRef<boolean | null>(null);
  const seqRef = useRef(0);
  const autoLocateTriedRef = useRef(Boolean(restoredSession));
  const skipInitialOpenRef = useRef(Boolean(restoredSession));
  const regionRef = useRef<NearbyRegion>(restoredSession?.region ?? EMPTY_REGION);
  const rowsRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<NearbyPhase>(restoredSession?.phase ?? 'idle');
  const [phaseError, setPhaseError] = useState(restoredSession?.phaseError ?? '');
  const [region, setRegion] = useState<NearbyRegion>(restoredSession?.region ?? EMPTY_REGION);

  // الحالة من قيمة منطقية محفوظة وحدها؛ غياب الملف المؤقت لا يُطفئ الظهور.
  const [nearbyVisible, setNearbyVisible] = useState(() =>
    restoredSession
      ? restoredSession.nearbyVisible
      : resolveNearbyVisible(currentProfile?.is_nearby_visible, false),
  );
  const [togglingVisible, setTogglingVisible] = useState(false);

  const [peopleState, setPeopleState] = useState<PeopleState>(() =>
    restoredSession
      ? restoredSession.peopleState
      : { status: 'loading', people: [], errorText: '' },
  );

  // ---------- واجهة اختيار الموقع ----------
  const [pickerOpen, setPickerOpen] = useState(restoredSession?.pickerOpen ?? false);
  const [pickerView, setPickerView] = useState<LocationPickerView>(
    restoredSession?.pickerView ?? LOCATION_PICKER_ROOT,
  );
  const [pickerSearch, setPickerSearch] = useState(restoredSession?.pickerSearch ?? '');
  const [governorates, setGovernorates] = useState<AdminDivision[]>(restoredSession?.governorates ?? []);
  const [districts, setDistricts] = useState<AdminDivision[]>(restoredSession?.districts ?? []);
  const [pickerLoading, setPickerLoading] = useState(restoredSession?.pickerLoading ?? false);
  const [pickerError, setPickerError] = useState(restoredSession?.pickerError ?? '');
  const [resettingLocation, setResettingLocation] = useState(false);

  useEffect(() => {
    if (togglingVisible) return;
    // لا قيمة مؤقتة مطفأة: الغياب لا يُغيّر الحالة المعروفة.
    if (typeof currentProfile?.is_nearby_visible !== 'boolean') return;
    setNearbyVisible(currentProfile.is_nearby_visible);
  }, [currentProfile?.is_nearby_visible, togglingVisible]);

  const applyRegion = useCallback((next: NearbyRegion) => {
    regionRef.current = next;
    setRegion(next);
  }, []);

  // لقطة جلسة القائمة: تُحفظ قبل فتح ملف شخصي وتتحدث مع كل تمرير.
  const saveSession = useCallback((scrollTop: number) => {
    nearbySessionByUser.set(currentUserId, {
      region: regionRef.current,
      phase,
      phaseError,
      peopleState,
      nearbyVisible,
      pickerOpen,
      pickerView,
      pickerSearch,
      governorates,
      districts,
      pickerLoading,
      pickerError,
      scrollTop,
    });
  }, [
    currentUserId,
    phase,
    phaseError,
    peopleState,
    nearbyVisible,
    pickerOpen,
    pickerView,
    pickerSearch,
    governorates,
    districts,
    pickerLoading,
    pickerError,
  ]);

  // استعادة موضع تمرير القائمة بعد إعادة فتحها من السياق المحفوظ.
  useLayoutEffect(() => {
    if (!restoredSession || restoredSession.scrollTop <= 0) return undefined;
    let cancelled = false;
    let frame = 0;
    let attempts = 0;
    const apply = () => {
      if (cancelled) return;
      const rows = rowsRef.current;
      if (rows) rows.scrollTop = restoredSession.scrollTop;
      attempts += 1;
      if (attempts < 12 && (!rows || Math.abs(rows.scrollTop - restoredSession.scrollTop) > 1)) {
        frame = window.requestAnimationFrame(apply);
      }
    };
    apply();
    return () => {
      cancelled = true;
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [restoredSession]);

  // ---------- جلب القائمة ----------
  const refresh = useCallback(async () => {
    if (seqRef.current !== lifecycleSeqRef.current) return;
    if (!supabaseConfigured) {
      setPeopleState({ status: 'error', people: [], errorText: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' });
      return;
    }

    const query = regionQuery(regionRef.current);
    if (!query.governorateId) {
      // لا منطقة موثوقة بعد: لا جلب بلا فلترة (فلا نتائج من كل العراق).
      setPeopleState({ status: 'empty', people: [], errorText: '' });
      return;
    }

    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const key = regionKey(regionRef.current);

    const { data, error } = await fetchNearbyPeople({ ...query, limit: 100 });
    // نتيجة طلب قديم (تغيّرت المنطقة أو بدأ طلب أحدث) لا تُعرض.
    if (seq !== requestSeqRef.current || key !== regionKey(regionRef.current)) return;

    if (error) {
      console.warn('[nearby] تعذر تحديث القائمة:', error);
      setPeopleState((previous) =>
        previous.status === 'ready'
          ? previous
          : {
              status: 'error',
              people: [],
              errorText: 'تعذر تحميل الأشخاص القريبين. تحقق من الاتصال ثم أعد المحاولة.',
            },
      );
      return;
    }

    if (data.length === 0) setPeopleState({ status: 'empty', people: [], errorText: '' });
    else setPeopleState({ status: 'ready', people: data, errorText: '' });
  }, []);

  // ---------- تحديد الموقع (تلقائي مرة واحدة لكل فتح) ----------
  // على Android الأصلي فقط: يضمن تشغيل خدمة الموقع عبر نافذة النظام قبل طلب
  // الإحداثيات؛ على الويب/iOS يعيد enabled=true بلا أي نداء أصلي.
  const ensureLocationService = useCallback(async () => {
    const bridge = createAndroidLocationServiceBridge();
    return ensureAndroidLocationService(bridge);
  }, []);

  const locate = useCallback(async () => {
    if (!supabaseConfigured) return;
    if (seqRef.current !== lifecycleSeqRef.current) return;
    // قفل عالق من دورة سابقة: إلغاؤه للسماح بالعملية الجديدة.
    if (locateOwnerRef.current !== 0 && locateOwnerRef.current !== seqRef.current) {
      locateOwnerRef.current = 0;
      locateGuardRef.current = false;
    }
    if (locateGuardRef.current) return;
    locateGuardRef.current = true;
    locateOwnerRef.current = seqRef.current;
    const locateSeq = seqRef.current;
    setPhaseError('');

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setPhase('unsupported');
      setPhaseError(UNSUPPORTED_MESSAGE);
      if (locateOwnerRef.current === locateSeq) {
        locateOwnerRef.current = 0;
        locateGuardRef.current = false;
      }
      return;
    }

    setPhase('locating');

    try {
      // الطلب ثم الحفظ: لا يُعدّ الموقع محفوظاً قبل تأكيد الخادم،
      // ولا يُكتب في الكاش موقع لم يُحفظ.
      const outcome = await runNearbyLocationRequest({
        ensureService: ensureLocationService,
        request: requestCurrentLocation,
        save: async (position) => {
          const saved = await saveMyLocation({
            latitude: position.latitude,
            longitude: position.longitude,
            accuracy: position.accuracy,
          });
          return { error: saved.error };
        },
      });
      if (seqRef.current !== lifecycleSeqRef.current || locateSeq !== lifecycleSeqRef.current) return;

      if (outcome.status !== 'located') {
        setPhase(outcome.status);
        setPhaseError(outcome.message);
        return;
      }

      const position = outcome.coords;

      // التقسيم: من الصف المحفوظ على الخادم، وإلا من دالة التحديد.
      let nextRegion = EMPTY_REGION;
      const savedState = await getMyLocationState();
      if (seqRef.current !== lifecycleSeqRef.current || locateSeq !== lifecycleSeqRef.current) return;
      if (savedState.regionIds.governorateId) {
        nextRegion = await divisionNamesFor(savedState.regionIds);
        if (seqRef.current !== lifecycleSeqRef.current || locateSeq !== lifecycleSeqRef.current) return;
      }
      if (!nextRegion.governorate) {
        const { data: division } = await resolveAdminDivision(position.latitude, position.longitude);
        if (seqRef.current !== lifecycleSeqRef.current || locateSeq !== lifecycleSeqRef.current) return;
        nextRegion = division ?? EMPTY_REGION;
      }

      if (seqRef.current !== lifecycleSeqRef.current || locateSeq !== lifecycleSeqRef.current) return;
      // الموقع العام محافظة وحدها: «المثنى» تعني جميع مناطق المثنى.
      const general = governorateOnlyRegion(nextRegion);
      applyRegion(general);
      setPhase('located');

      // الكاش بعد نجاح الحفظ فقط، وبوقت القراءة الفعلي.
      writeCachedRegion(currentUserId, {
        ...general,
        latitude: position.latitude,
        longitude: position.longitude,
        accuracy: position.accuracy ?? null,
        timestamp: position.timestamp,
        capturedAt: new Date(position.timestamp || Date.now()).toISOString(),
      });

      void refresh();
    } catch (error) {
      if (seqRef.current !== lifecycleSeqRef.current || locateSeq !== lifecycleSeqRef.current) return;
      console.error('[nearby] تعذر تحديد الموقع:', error);
      setPhase('failed');
      setPhaseError(LOCATION_GENERIC_MESSAGE);
    } finally {
      if (locateOwnerRef.current === locateSeq) {
        locateOwnerRef.current = 0;
        locateGuardRef.current = false;
      }
    }
  }, [applyRegion, currentUserId, ensureLocationService, refresh]);

  // فتح الشاشة: كاش حديث → صف محفوظ حديث → طلب تلقائي.
  useEffect(() => {
    if (!open) {
      autoLocateTriedRef.current = false;
      return undefined;
    }

    // هوية دورة جديدة وصالحة قبل أي مسار خروج مبكر.
    lifecycleSeqRef.current += 1;
    const cycle = lifecycleSeqRef.current;
    seqRef.current = cycle;

    // إلغاء ملكية الأقفال/المفتاح العالقة من دورة سابقة.
    if (locateOwnerRef.current !== cycle) {
      locateOwnerRef.current = 0;
      locateGuardRef.current = false;
    }
    if (resetOwnerRef.current !== cycle) {
      resetOwnerRef.current = 0;
      resetGuardRef.current = false;
      setResettingLocation(false);
    }
    if (toggleOwnerRef.current !== cycle) {
      if (togglePreviousVisibleRef.current !== null) {
        setNearbyVisible(togglePreviousVisibleRef.current);
        togglePreviousVisibleRef.current = null;
      }
      toggleOwnerRef.current = 0;
      setTogglingVisible(false);
    }

    const invalidateCycle = () => {
      requestSeqRef.current += 1;
      if (locateOwnerRef.current === cycle) {
        locateOwnerRef.current = 0;
        locateGuardRef.current = false;
      }
      if (resetOwnerRef.current === cycle) {
        resetOwnerRef.current = 0;
        resetGuardRef.current = false;
        setResettingLocation(false);
      }
      if (toggleOwnerRef.current === cycle) {
        toggleOwnerRef.current = 0;
        if (togglePreviousVisibleRef.current !== null) {
          setNearbyVisible(togglePreviousVisibleRef.current);
        }
        togglePreviousVisibleRef.current = null;
        setTogglingVisible(false);
      }
    };

    if (skipInitialOpenRef.current) {
      skipInitialOpenRef.current = false;
      return () => {
        invalidateCycle();
        lifecycleSeqRef.current += 1;
      };
    }
    if (autoLocateTriedRef.current) {
      return () => {
        invalidateCycle();
        lifecycleSeqRef.current += 1;
      };
    }
    autoLocateTriedRef.current = true;

    let active = true;

    const init = async () => {
      setPeopleState({ status: 'loading', people: [], errorText: '' });

      // على Android الأصلي: خدمة الموقع أولاً. إن كانت متوقفة تُعرض نافذة
      // التفعيل النظامية قبل اعتماد الكاش أو الموقع المحفوظ.
      const plan = await resolveNearbyOpenPlan({
        ensureService: ensureLocationService,
        readCached: () => {
          const cached = readCachedRegion(currentUserId);
          return cached && locationFreshness(cached) === 'fresh' && cached.governorate
            ? generalRegion(cached.governorate)
            : null;
        },
        readSaved: async () => {
          const saved = await getMyLocationState();
          if (!saved.coords) return null;
          if (locationFreshness(saved.coords) === 'fresh') {
            const savedRegion = saved.regionIds.governorateId
              ? await divisionNamesFor(saved.regionIds)
              : EMPTY_REGION;
            return generalRegion(savedRegion.governorate);
          }
          return null;
        },
      });
      if (!active) return;
      if (seqRef.current !== lifecycleSeqRef.current) return;

      if (plan.action === 'service-disabled') {
        setPhase('service-disabled');
        setPhaseError(LOCATION_SERVICE_DISABLED_MESSAGE);
        return;
      }

      if (plan.action === 'cached' || plan.action === 'saved') {
        applyRegion(plan.region);
        setPhase('located');
        void refresh();
        return;
      }

      // (3) لا موقع حديث: طلب تلقائي فعلي (مرة واحدة لكل فتح).
      void locate();
    };

    void init();

    return () => {
      active = false;
      invalidateCycle();
      lifecycleSeqRef.current += 1;
    };
  }, [open, currentUserId, applyRegion, refresh, locate]);

  // Realtime + فحص دوري: تحديث القائمة فقط، بلا طلب موقع أو إذن.
  useEffect(() => {
    if (!open || !supabaseConfigured) return undefined;
    let disposed = false;
    let lifecycleGeneration = 0;
    let channelGeneration = 0;
    let channel: RealtimeChannel | null = null;
    let rebuilding = false;
    let removalRetryPending = false;
    let failedAttempts = 0;
    let lastRebuildAt = 0;
    let realtimeDebounceTimer: number | null = null;
    let rebuildRetryTimer: number | null = null;
    const pendingRemovals = new Map<RealtimeChannel, Promise<unknown>>();
    const removeChannelOnce = (target: RealtimeChannel): Promise<unknown> => {
      const existing = pendingRemovals.get(target);
      if (existing) return existing;
      const removal = Promise.resolve()
        .then(() => supabase.removeChannel(target))
        .finally(() => {
          pendingRemovals.delete(target);
        });
      pendingRemovals.set(target, removal);
      return removal;
    };
    const clearRealtimeDebounce = () => {
      if (realtimeDebounceTimer !== null) {
        window.clearTimeout(realtimeDebounceTimer);
        realtimeDebounceTimer = null;
      }
    };
    const clearRebuildRetry = () => {
      if (rebuildRetryTimer !== null) {
        window.clearTimeout(rebuildRetryTimer);
        rebuildRetryTimer = null;
      }
    };
    const scheduleChannelRefresh = (
      expectedLifecycle: number,
      expectedChannel: number,
    ) => {
      if (
        disposed
        || expectedLifecycle !== lifecycleGeneration
        || expectedChannel !== channelGeneration
      ) return;
      clearRealtimeDebounce();
      realtimeDebounceTimer = window.setTimeout(() => {
        realtimeDebounceTimer = null;
        if (
          disposed
          || expectedLifecycle !== lifecycleGeneration
          || expectedChannel !== channelGeneration
        ) return;
        void refresh();
      }, REALTIME_DEBOUNCE_MS);
    };
    let rebuildChannel: (force?: boolean) => Promise<void>;
    const scheduleRebuildRetry = () => {
      if (disposed) return;
      // مؤقت واحد فقط: ادمج الأحداث المتكررة ولا تُلغِ أو تُعيد تشغيل المؤقت.
      if (rebuildRetryTimer !== null) return;
      failedAttempts += 1;
      const exponentialDelay = Math.min(
        REBUILD_BASE_DELAY_MS * 2 ** (failedAttempts - 1),
        REBUILD_MAX_DELAY_MS,
      );
      const jitter = 1 + (Math.random() * 2 - 1) * REBUILD_JITTER_RATIO;
      // لا تسمح لـ Jitter بتجاوز الحد الأقصى.
      const delay = Math.min(
        REBUILD_MAX_DELAY_MS,
        Math.round(exponentialDelay * jitter),
      );
      const expectedLifecycle = lifecycleGeneration;
      const expectedChannelGeneration = channelGeneration;
      rebuildRetryTimer = window.setTimeout(() => {
        rebuildRetryTimer = null;
        if (
          disposed
          || expectedLifecycle !== lifecycleGeneration
          || expectedChannelGeneration !== channelGeneration
        ) return;
        void rebuildChannel(true);
      }, delay);
    };
    const buildChannel = () => {
      if (disposed) return;
      const myChannelGeneration = ++channelGeneration;
      const myLifecycleGeneration = lifecycleGeneration;
      const nextChannel = supabase.channel(`aani-nearby-${currentUserId}`);
      channel = nextChannel;
      removalRetryPending = false;
      const isCurrent = () =>
        !disposed
        && myLifecycleGeneration === lifecycleGeneration
        && myChannelGeneration === channelGeneration
        && channel === nextChannel;
      nextChannel
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'user_nearby_locations' },
          () => {
            if (!isCurrent()) return;
            scheduleChannelRefresh(myLifecycleGeneration, myChannelGeneration);
          },
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'profiles' },
          () => {
            if (!isCurrent()) return;
            scheduleChannelRefresh(myLifecycleGeneration, myChannelGeneration);
          },
        )
        .subscribe((status) => {
          if (!isCurrent()) return;
          if (status === 'SUBSCRIBED') {
            failedAttempts = 0;
            clearRebuildRetry();
            return;
          }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            // لا إعادة بناء فورية: جدول retry مؤجل مع Backoff + Jitter.
            scheduleRebuildRetry();
          }
        });
    };
    rebuildChannel = async (force = false): Promise<void> => {
      if (disposed || rebuilding) return;
      // إعادة المحاولة المجدولة (force) لا تُمنع بسبب حالة القناة القديمة.
      if (channel && !removalRetryPending && !force) {
        const state: string = channel.state;
        if (state === 'joined' || state === 'joining') return;
      }
      const now = Date.now();
      if (
        !force
        && !removalRetryPending
        && now - lastRebuildAt < CHANNEL_REBUILD_COOLDOWN_MS
      ) return;
      lastRebuildAt = now;
      rebuilding = true;
      // إبطال callbacks القناة القديمة قبل انتظار إزالتها.
      channelGeneration += 1;
      const expectedLifecycle = lifecycleGeneration;
      try {
        const previous = channel;
        if (previous) {
          let removalResult: unknown;
          try {
            removalResult = await removeChannelOnce(previous);
          } catch {
            removalResult = 'error';
          }
          if (
            disposed
            || expectedLifecycle !== lifecycleGeneration
          ) return;
          if (removalResult !== 'ok') {
            // لا تنشئ قناة بديلة عند فشل الإزالة.
            // احتفظ بمرجع القناة القديمة لإعادة محاولة إزالتها.
            removalRetryPending = true;
            scheduleRebuildRetry();
            return;
          }
          if (channel === previous) {
            channel = null;
          }
        }
        if (
          disposed
          || expectedLifecycle !== lifecycleGeneration
        ) return;
        removalRetryPending = false;
        // لا تصفّر failedAttempts هنا؛ الإعادة ضبط فقط عند SUBSCRIBED.
        clearRebuildRetry();
        // لا تُنشأ القناة البديلة إلا بعد نجاح إزالة السابقة.
        buildChannel();
      } finally {
        rebuilding = false;
      }
    };
    buildChannel();
    const offReconnect = registerRealtimeReconnect(() => {
      if (disposed) return;
      void rebuildChannel();
      void refresh();
    });
    const visible = () =>
      typeof document === 'undefined'
      || document.visibilityState === 'visible';
    const interval = window.setInterval(() => {
      if (disposed || !visible()) return;
      void refresh();
    }, REFRESH_INTERVAL_MS);
    return () => {
      // إبطال جميع callbacks والمهام السابقة أولاً.
      disposed = true;
      lifecycleGeneration += 1;
      channelGeneration += 1;
      window.clearInterval(interval);
      clearRealtimeDebounce();
      clearRebuildRetry();
      offReconnect();
      const previous = channel;
      channel = null;
      if (previous) {
        void removeChannelOnce(previous).catch(() => undefined);
      }
    };
  }, [open, currentUserId, refresh]);

  // ---------- واجهة اختيار الموقع: تحميل القائمة الحالية ----------
  useEffect(() => {
    if (!pickerOpen) return undefined;
    let active = true;

    const load = async () => {
      setPickerLoading(true);
      setPickerError('');
      if (pickerView.mode === 'district' && pickerView.governorate) {
        const { data, error } = await fetchDistricts(pickerView.governorate.id);
        if (!active) return;
        if (error) setPickerError('تعذر تحميل الأقضية. تحقق من الاتصال.');
        setDistricts(data);
      } else {
        const { data, error } = await fetchGovernorates();
        if (!active) return;
        if (error) setPickerError('تعذر تحميل المحافظات. تحقق من الاتصال.');
        setGovernorates(data);
      }
      if (active) setPickerLoading(false);
    };

    void load();
    return () => {
      active = false;
    };
  }, [pickerOpen, pickerView.mode, pickerView.governorate?.id]);

  // الضغط على اسم الموقع يفتح الواجهة: أقضية المحافظة الحالية إن عُرفت.
  const openPicker = useCallback(() => {
    setPickerView(pickerViewForRegion(regionRef.current));
    setPickerSearch('');
    setPickerError('');
    setDistricts([]);
    setPickerOpen(true);
  }, []);

  const closePicker = useCallback(() => setPickerOpen(false), []);

  // الرجوع من الأقضية إلى المحافظات الـ19.
  const pickerGoUp = useCallback(() => {
    setPickerView(pickerParentView());
    setPickerSearch('');
    setPickerError('');
    setDistricts([]);
  }, []);

  // اختيار المحافظة كاملة أو القضاء يطبّق فوراً ويغلق الواجهة.
  const applyPickedRegion = useCallback((next: NearbyRegion) => {
    applyRegion(next);
    setPickerOpen(false);
    void refresh();
  }, [applyRegion, refresh]);

  const handleSelectGovernorate = useCallback((governorate: AdminDivision) => {
    setPickerView(pickerAfterGovernorate(governorate));
    setDistricts([]);
    setPickerSearch('');
    setPickerError('');
  }, []);

  const handleSelectDistrict = useCallback((district: AdminDivision) => {
    if (!pickerView.governorate) return;
    applyPickedRegion(regionForDistrict(pickerView.governorate, district));
  }, [applyPickedRegion, pickerView.governorate]);

  const handleAllGovernorate = useCallback(() => {
    if (!pickerView.governorate) return;
    applyPickedRegion(pickerAllRegion(pickerView));
  }, [applyPickedRegion, pickerView]);

  /**
   * إعادة تعيين الموقع: قراءة GPS جديدة تُحفظ عبر المسار المعتمد، ثم تُعتمد
   * المحافظة وحدها موقعاً عاماً. الاختيار السابق يبقى عند أي فشل، والواجهة
   * لا تُغلق تلقائياً، والكاش والواجهة لا يتحدثان قبل نجاح الحفظ.
   */
  const resetLocation = useCallback(async () => {
    if (!supabaseConfigured) return;
    if (seqRef.current !== lifecycleSeqRef.current) return;
    // قفل عالق من دورة سابقة: إلغاؤه للسماح بالعملية الجديدة.
    if (resetOwnerRef.current !== 0 && resetOwnerRef.current !== seqRef.current) {
      resetOwnerRef.current = 0;
      resetGuardRef.current = false;
    }
    if (resetGuardRef.current) return;
    resetGuardRef.current = true;
    resetOwnerRef.current = seqRef.current;
    const resetSeq = seqRef.current;
    setResettingLocation(true);
    setPickerError('');

    try {
      const outcome = await runNearbyLocationRequest({
        ensureService: ensureLocationService,
        request: requestCurrentLocation,
        save: async (position) => {
          const saved = await saveMyLocation({
            latitude: position.latitude,
            longitude: position.longitude,
            accuracy: position.accuracy,
          });
          return { error: saved.error };
        },
      });
      if (seqRef.current !== lifecycleSeqRef.current || resetSeq !== lifecycleSeqRef.current) return;

      if (outcome.status !== 'located') {
        // فشل GPS أو الحفظ: لا تغيير في الاختيار ولا إغلاق للواجهة.
        setPickerError(outcome.message);
        return;
      }

      const position = outcome.coords;

      let savedRegion = EMPTY_REGION;
      const savedState = await getMyLocationState();
      if (seqRef.current !== lifecycleSeqRef.current || resetSeq !== lifecycleSeqRef.current) return;
      if (savedState.regionIds.governorateId) {
        savedRegion = await divisionNamesFor(savedState.regionIds);
        if (seqRef.current !== lifecycleSeqRef.current || resetSeq !== lifecycleSeqRef.current) return;
      }
      let resolvedRegion = EMPTY_REGION;
      if (!savedRegion.governorate) {
        const { data: division } = await resolveAdminDivision(position.latitude, position.longitude);
        if (seqRef.current !== lifecycleSeqRef.current || resetSeq !== lifecycleSeqRef.current) return;
        resolvedRegion = division ?? EMPTY_REGION;
      }

      if (seqRef.current !== lifecycleSeqRef.current || resetSeq !== lifecycleSeqRef.current) return;
      // الموقع العام محافظة وحدها: القضاء أو الناحية لا يُعتمدان عاماً.
      const general = resetGeneralRegion(savedRegion, resolvedRegion);
      if (!general.governorate) {
        setPickerError('تعذر تحديد محافظتك من الموقع الجديد. حاول مرة أخرى.');
        return;
      }

      if (seqRef.current !== lifecycleSeqRef.current || resetSeq !== lifecycleSeqRef.current) return;
      applyRegion(general);
      setPhase('located');
      setPhaseError('');
      writeCachedRegion(currentUserId, {
        ...general,
        latitude: position.latitude,
        longitude: position.longitude,
        accuracy: position.accuracy ?? null,
        timestamp: position.timestamp,
        capturedAt: new Date(position.timestamp || Date.now()).toISOString(),
      });
      setPickerOpen(false);
      void refresh();
    } catch (error) {
      if (seqRef.current !== lifecycleSeqRef.current || resetSeq !== lifecycleSeqRef.current) return;
      console.error('[nearby] تعذر إعادة تعيين الموقع:', error);
      setPickerError(LOCATION_GENERIC_MESSAGE);
    } finally {
      if (resetOwnerRef.current === resetSeq) {
        resetOwnerRef.current = 0;
        resetGuardRef.current = false;
        setResettingLocation(false);
      }
    }
  }, [applyRegion, currentUserId, ensureLocationService, refresh]);

  const goUpRegion = useCallback(() => {
    applyRegion(parentRegion(regionRef.current));
    void refresh();
  }, [applyRegion, refresh]);

  // ---------- مفتاح الظهور ----------
  const handleToggleNearbyVisible = async (next: boolean) => {
    const currentCycle = lifecycleSeqRef.current;
    // ملكية toggle عالقة من دورة سابقة: إلغاؤها وإعادة الواجهة.
    if (toggleOwnerRef.current !== 0 && toggleOwnerRef.current !== currentCycle) {
      toggleOwnerRef.current = 0;
      setTogglingVisible(false);
    }
    if (toggleOwnerRef.current === currentCycle) return;
    if (togglingVisible) return;

    // بلا ملف محمّل لا يتوقف المعالج بصمت: رسالة فشل واضحة، ولا حفظ ولا تراجع.
    if (!currentProfile) {
      toast.error('تعذر تغيير الظهور قبل تحميل ملفك. حاول مرة أخرى.');
      return;
    }
    if (!supabaseConfigured) {
      toast.error('إعدادات الاتصال بقاعدة البيانات غير مكتملة.');
      return;
    }
    const previous = nearbyVisible;
    setNearbyVisible(next);
    setTogglingVisible(true);
    toggleOwnerRef.current = currentCycle;
    togglePreviousVisibleRef.current = previous;
    const toggleSeq = currentCycle;

    const outcome = await saveNearbyVisibility(currentUserId, next);
    // عملية قديمة: لا آثار جانبية على الدورة الجديدة.
    if (toggleOwnerRef.current !== toggleSeq) return;
    toggleOwnerRef.current = 0;
    setTogglingVisible(false);

    // لا نجاح إلا بتأكيد الخادم: الخطأ أو الصف الغائب يُعيد المفتاح لحاله.
    if (!outcome.ok) {
      setNearbyVisible(previous);
      togglePreviousVisibleRef.current = null;
      toast.error(next ? 'تعذر تشغيل الظهور. حاول مرة أخرى.' : 'تعذر إيقاف الظهور. حاول مرة أخرى.');
      return;
    }

    onProfileUpdate({ ...currentProfile, is_nearby_visible: next });
    toast.success(next ? 'أصبح ملفك ظاهراً لمن حولك.' : 'تم إخفاء ملفك من قائمة الأشخاص القريبين.');
    togglePreviousVisibleRef.current = null;
    void refresh();
  };

  const openProfile = (personId: string) => {
    const scrollTop = rowsRef.current?.scrollTop ?? 0;
    saveSession(scrollTop);
    try {
      window.history.replaceState(
        { ...(window.history.state || {}), aaniOverlayRestore: { type: 'nearby-users', scrollTop } },
        '',
      );
    } catch {
      /* تجاهل فشل التاريخ */
    }
    releaseOverlayBackForNavigation();
    onClose();
    navigate(`/profile/${encodeURIComponent(personId)}`);
  };

  const pickerItems = useMemo(() => {
    if (pickerView.mode === 'district') return filterDivisions(districts, pickerSearch);
    return filterDivisions(governorates, pickerSearch);
  }, [pickerView.mode, districts, governorates, pickerSearch]);

  if (!open) return null;

  const area = areaLabel(region);
  const people = peopleState.people;
  const locating = phase === 'locating' || phase === 'idle';
  const pickerHeading = pickerTitle(pickerView);
  const pickerAllAction = pickerAllLabel(pickerView);

  return createPortal(
    <div className="nearby-screen" role="dialog" aria-modal="true" aria-label="الأشخاص القريبون" dir="rtl">
      <header className="nearby-top">
        <div className="nearby-top__start">
          <button type="button" onClick={onClose} aria-label="رجوع" className="nearby-icon-btn">
            <ArrowRight size={22} />
          </button>
          <h1 className="nearby-title">الأشخاص القريبون</h1>
        </div>

        <div className="nearby-top__end">
          <span className="nearby-visibility-label">الظهور</span>
          <NearbyVisibilitySwitch
            checked={nearbyVisible}
            disabled={togglingVisible || !supabaseConfigured || !currentProfile}
            onCheckedChange={(value) => void handleToggleNearbyVisible(value)}
            label="الظهور في قائمة الأشخاص القريبين"
          />
          {/* اسم الموقع يفتح واجهة الاختيار: المحافظة هي الموقع العام. */}
          <button
            type="button"
            className="nearby-area"
            onClick={openPicker}
            title={area || 'لم تُحدد منطقتك'}
            aria-label={`اختيار الموقع${area ? ` (${area})` : ''}`}
          >
            {locating ? (
              <Loader2 size={12} className="nearby-area__spin" aria-hidden="true" />
            ) : (
              <MapPin size={12} aria-hidden="true" />
            )}
            <span className="nearby-area__name">{area || 'لم تُحدد منطقتك'}</span>
          </button>
        </div>
      </header>

      <nav className="nearby-bar" aria-label="فلترة المنطقة">
        <button
          type="button"
          onClick={goUpRegion}
          disabled={!canGoUp(region)}
          aria-label="المستوى الإداري الأعلى"
          className="nearby-bar__back"
        >
          <ChevronLeft size={18} />
        </button>
        <span className="nearby-bar__count">{peopleCountLabel(people.length)}</span>
      </nav>

      <div
        className="nearby-rows"
        ref={rowsRef}
        onScroll={() => saveSession(rowsRef.current?.scrollTop ?? 0)}
      >
        {locating && people.length === 0 ? (
          <div className="nearby-note">
            <Loader2 size={22} className="nearby-area__spin" aria-hidden="true" />
            <p>{phaseMessage(phase, phaseError)}</p>
          </div>
        ) : null}

        {!locating && (phase === 'service-disabled' || phase === 'denied' || phase === 'failed' || phase === 'unsupported') && people.length === 0 ? (
          <div className="nearby-note">
            <MapPin size={22} aria-hidden="true" />
            <p role="alert">{phaseMessage(phase, phaseError)}</p>
            <div className="nearby-note__actions">
              {phase !== 'unsupported' ? (
                <button type="button" className="nearby-link" onClick={() => void locate()}>
                  إعادة المحاولة
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {peopleState.status === 'loading' && people.length === 0 && !locating ? (
          <ListSkeleton count={8} avatarClass="h-12 w-12" className="px-4 py-2" />
        ) : null}

        {peopleState.status === 'error' ? (
          <p role="alert" className="nearby-error">{peopleState.errorText}</p>
        ) : null}

        {peopleState.status === 'empty' && !locating && phase === 'located' ? (
          <div className="nearby-note">
            <MapPin size={22} aria-hidden="true" />
            {/* بلا منطقة موثوقة لا ندّعي نتيجة فارغة في «كل العراق». */}
            <p>
              {area
                ? 'لا يوجد أشخاص في هذه المنطقة حالياً.'
                : 'لم نتمكن من تحديد منطقتك. اضغط اسم المنطقة بجانب «الظهور» لاختيارها.'}
            </p>
            {canGoUp(region) ? (
              <button type="button" className="nearby-link" onClick={goUpRegion}>
                عرض المستوى الأعلى
              </button>
            ) : null}
          </div>
        ) : null}

        {people.length > 0 ? (
          <ul className="nearby-list">
            {people.map((person) => {
              const areaOfPerson = personAreaLabel(person);
              return (
                <li key={person.id} className="nearby-list__item">
                  <div className="nearby-row relative" onClick={() => openProfile(person.id)}>
                    <button
                      type="button"
                      aria-label={`فتح ملف ${displayName(person)}`}
                      className="absolute inset-0 z-0 cursor-pointer"
                    />
                    <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-3">
                      <Avatar profile={person} large />
                      <UserIdentity
                        userId={person.id}
                        name={displayName(person)}
                        username={person.username}
                        verified={person.is_verified === true}
                        className="min-w-0 flex-1"
                        nameClassName="nearby-row__name"
                        usernameClassName="nearby-row__username"
                      />
                      {areaOfPerson ? (
                        <span className="nearby-row__area">
                          <MapPin size={11} aria-hidden="true" />
                          {areaOfPerson}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      {/* ---------- واجهة اختيار الموقع ---------- */}
      {pickerOpen ? (
        <div
          className="nearby-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="اختيار الموقع"
          dir="rtl"
        >
          <header className="nearby-sheet__head">
            <div className="nearby-sheet__head-start">
              <button type="button" onClick={closePicker} aria-label="إغلاق" className="nearby-icon-btn">
                <X size={20} />
              </button>
              {pickerView.mode === 'district' ? (
                <button type="button" onClick={pickerGoUp} aria-label="قائمة المحافظات" className="nearby-icon-btn">
                  <ArrowRight size={20} />
                </button>
              ) : null}
            </div>
            <h2 className="nearby-sheet__title">{pickerHeading}</h2>
          </header>

          <div className="nearby-sheet__path">
            {pickerView.mode === 'district' ? (
              <button
                type="button"
                onClick={pickerGoUp}
                className="nearby-sheet__crumb nearby-sheet__crumb--link"
              >
                العراق
              </button>
            ) : (
              <span className="nearby-sheet__crumb nearby-sheet__crumb--active">العراق</span>
            )}
            {pickerView.governorate ? (
              <span className="nearby-sheet__crumb nearby-sheet__crumb--active">
                {pickerView.governorate.nameAr}
              </span>
            ) : null}
          </div>

          <div className="nearby-sheet__search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={pickerSearch}
              onChange={(event) => setPickerSearch(event.target.value)}
              placeholder={`ابحث في ${pickerHeading}...`}
              aria-label={`بحث في ${pickerHeading}`}
              inputMode="search"
            />
          </div>

          <div className="nearby-sheet__body">
            {pickerAllAction ? (
              <button type="button" className="nearby-sheet__all" onClick={handleAllGovernorate}>
                {pickerAllAction}
              </button>
            ) : null}

            {pickerLoading ? (
              <p className="nearby-sheet__hint">جارٍ التحميل…</p>
            ) : pickerError ? (
              <p className="nearby-sheet__hint" role="alert">{pickerError}</p>
            ) : pickerItems.length === 0 ? (
              <p className="nearby-sheet__hint">لا نتائج مطابقة.</p>
            ) : (
              <ul className="nearby-sheet__list">
                {pickerItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="nearby-sheet__item"
                      onClick={() => {
                        if (pickerView.mode === 'governorate') handleSelectGovernorate(item);
                        else handleSelectDistrict(item);
                      }}
                    >
                      <span>{item.nameAr}</span>
                      {pickerView.mode === 'governorate' ? <ChevronLeft size={16} aria-hidden="true" /> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="nearby-sheet__footer">
            <button
              type="button"
              className="nearby-sheet__reset"
              disabled={resettingLocation}
              onClick={() => void resetLocation()}
            >
              <MapPin size={16} aria-hidden="true" />
              {resettingLocation ? 'جارٍ تحديد الموقع…' : 'إعادة تعيين الموقع'}
            </button>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
