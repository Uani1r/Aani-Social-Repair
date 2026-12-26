/**
 * القسم 12 — مكتبة الأصوات.
 *
 * تشغيل/إيقاف معاينة الصوت، وعرض ملف صاحبه، وحذف الصوت بعد تأكيد. كل قراءة
 * وكل حذف عبر RPC خادمي يتحقق من `admin.content.moderate` ويسجّل التدقيق.
 * لا تُحذف المنشورات أو القصص المرتبطة: قيد sound_id هو ON DELETE SET NULL،
 * ولا تُحذف ملفات الوسائط تلقائياً لأن الملف قد يكون مستخدماً في منشور آخر.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Play, RefreshCw, Square } from 'lucide-react';
import { useLocation } from 'wouter';
import type { UseAdminPanelResult } from '../../hooks/useAdminPanel';
import type { AdminSoundPage, AdminSoundRow } from '../../console/types';
import { CONSOLE_PAGE_SIZE, displayName, displayUsername, formatAdminDate, pageOffset } from '../../console/format';
import { consoleDeleteSound, consoleSoundsList } from '../../services/console';
import FitSingleLineName from '@/components/FitSingleLineName';
import {
  ConsoleButton,
  ConsoleConfirm,
  ConsoleSheet,
  EmptyState,
  LoadingLine,
  Notice,
  Pagination,
  ResultLine,
  SearchField,
} from './ui';

export default function SoundLibrarySection({ panel }: { panel: UseAdminPanelResult }) {
  const canRead = panel.hasPermission('admin.content.moderate');
  const [, navigate] = useLocation();

  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminSoundPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [menuFor, setMenuFor] = useState<AdminSoundRow | null>(null);
  const [deleteFor, setDeleteFor] = useState<AdminSoundRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [resultMessage, setResultMessage] = useState<string | null>(null);

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingIdRef = useRef<string | null>(null);
  playingIdRef.current = playingId;

  // البحث فوري بلا زر إرسال، مع تأجيل قصير قبل نداء الخادم.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [search]);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // المتصفح قد يرفض الضبط قبل جهوزية الوسيط.
      }
    }
    setPlayingId(null);
  }, []);

  useEffect(() => () => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch {
        // تجاهل فشل الإيقاف عند التفكيك.
      }
    }
  }, []);

  const load = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      setData(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await consoleSoundsList(query, CONSOLE_PAGE_SIZE, pageOffset(page));
    if (result.ok) {
      setData(result.data);
    } else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [canRead, page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const togglePreview = (row: AdminSoundRow) => {
    const url = row.preview_url || row.source_video_url;
    if (!url) {
      setPreviewError('لا يوجد رابط معاينة لهذا الصوت.');
      return;
    }
    setPreviewError(null);
    if (playingId === row.id) {
      stopPreview();
      return;
    }
    let audio = audioRef.current;
    if (!audio) {
      audio = new Audio();
      audio.preload = 'metadata';
      audioRef.current = audio;
    }
    audio.pause();
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => {
      setPlayingId(null);
      setPreviewError('تعذّر تشغيل معاينة الصوت.');
    };
    audio.src = url;
    setPlayingId(row.id);
    try {
      const played = audio.play();
      if (played) {
        void played.catch(() => {
          if (playingIdRef.current === row.id) {
            setPlayingId(null);
            setPreviewError('تعذّر تشغيل معاينة الصوت.');
          }
        });
      }
    } catch {
      setPlayingId(null);
      setPreviewError('تعذّر تشغيل معاينة الصوت.');
    }
  };

  const openProfile = (row: AdminSoundRow) => {
    setMenuFor(null);
    if (!row.creator_id) return;
    navigate(`/profile/${encodeURIComponent(row.creator_id)}`);
  };

  const openDelete = (row: AdminSoundRow) => {
    setMenuFor(null);
    setDeleteError(null);
    setResultMessage(null);
    setDeleteFor(row);
  };

  const confirmDelete = async () => {
    if (!deleteFor || deleteBusy) return;
    const target = deleteFor;
    setDeleteBusy(true);
    setDeleteError(null);
    if (playingIdRef.current === target.id) stopPreview();
    const result = await consoleDeleteSound(target.id);
    setDeleteBusy(false);
    if (!result.ok) {
      setDeleteError(result.error);
      return;
    }
    setDeleteFor(null);
    setResultMessage(
      result.data.already_deleted
        ? `الصوت «${target.title}» محذوف مسبقاً، والقائمة محدّثة من الخادم.`
        : `تم حذف الصوت «${target.title}» من المكتبة، وبقيت المنشورات والقصص المرتبطة.`,
    );
    await load();
  };

  if (!canRead) {
    return (
      <div className="aani-console-section">
        <Notice tone="strong">
          لا تملك صلاحية مكتبة الأصوات (admin.content.moderate). الحماية خادمية: دالتا القائمة والحذف
          ترفضان بلا الصلاحية حتى عبر استدعاء API مباشرة.
        </Notice>
      </div>
    );
  }

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;

  return (
    <div className="aani-console-section">
      <div className="aani-console-inline">
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder="ابحث بعنوان الصوت أو اسم صاحبه..."
          ariaLabel="بحث مكتبة الأصوات"
        />
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>

      {loading && !data ? <LoadingLine text="جارٍ تحميل مكتبة الأصوات..." /> : null}
      {error ? <Notice tone="strong">تعذّر تحميل الأصوات: {error}</Notice> : null}
      {previewError ? <Notice tone="strong">{previewError}</Notice> : null}
      {resultMessage ? <ResultLine>{resultMessage}</ResultLine> : null}

      {!loading && !error && rows.length === 0 ? (
        <EmptyState>لا أصوات مطابقة.</EmptyState>
      ) : null}

      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => {
            const owner = displayName(row.creator_full_name, row.creator_username)
              || row.creator_display_name
              || 'بدون صاحب';
            const hasAudio = Boolean(row.preview_url || row.source_video_url);
            const isPlaying = playingId === row.id;
            return (
              <li key={row.id}>
                <div className="aani-console-row" data-testid="sound-row" data-sound-id={row.id} data-name-row="true">
                  <div className="aani-console-row__main">
                    <span className="aani-console-row__name">
                      <FitSingleLineName
                        text={row.title}
                        className="min-w-0 max-w-full"
                        contentClassName="aani-console-row__name-text"
                      >
                        {row.title}
                      </FitSingleLineName>
                    </span>
                    <span className="aani-console-row__meta" data-testid="sound-row-owner">
                      صاحب الصوت: {owner}
                      {row.creator_username ? ` — ${displayUsername(row.creator_username)}` : ''}
                    </span>
                    <span className="aani-console-row__meta">{formatAdminDate(row.created_at)}</span>
                  </div>
                  <button
                    type="button"
                    className="aani-console-row__action"
                    data-testid="sound-preview-toggle"
                    aria-label={isPlaying ? `إيقاف معاينة الصوت ${row.title}` : `معاينة الصوت ${row.title}`}
                    aria-pressed={isPlaying}
                    disabled={!hasAudio}
                    onClick={() => togglePreview(row)}
                  >
                    {isPlaying ? <Square size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    className="aani-console-row__action"
                    data-testid="sound-options-open"
                    aria-label={`خيارات الصوت ${row.title}`}
                    onClick={() => setMenuFor(row)}
                  >
                    <MoreHorizontal size={18} aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {total > CONSOLE_PAGE_SIZE ? (
        <Pagination page={page} total={total} loading={loading} onChange={setPage} />
      ) : null}

      <ResultLine>
        {new Intl.NumberFormat('ar').format(total)} صوت · الصفحة {new Intl.NumberFormat('ar').format(page)}
      </ResultLine>

      <ConsoleSheet
        open={menuFor !== null}
        title={menuFor ? menuFor.title : 'خيارات الصوت'}
        onClose={() => setMenuFor(null)}
      >
        <button
          type="button"
          className="aani-console-sheet__item"
          data-testid="sound-menu-profile"
          disabled={!menuFor?.creator_id}
          onClick={() => menuFor && openProfile(menuFor)}
        >
          عرض الملف الشخصي
        </button>
        <button
          type="button"
          className="aani-console-sheet__item"
          data-testid="sound-menu-delete"
          onClick={() => menuFor && openDelete(menuFor)}
        >
          حذف الصوت
        </button>
      </ConsoleSheet>

      <ConsoleConfirm
        open={deleteFor !== null}
        message={deleteFor ? `حذف الصوت «${deleteFor.title}» من المكتبة؟ لن تُحذف المنشورات أو القصص المرتبطة.` : ''}
        confirmLabel="حذف الصوت"
        busy={deleteBusy}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (deleteBusy) return;
          setDeleteError(null);
          setDeleteFor(null);
        }}
      />

      <Notice>
        الحذف إداري آمن عبر الخادم: يتحقق من صلاحية المحتوى ويسجّل سجل التدقيق، ويمسح الربط من المنشورات
        والقصص دون حذفها ودون حذف ملفات الوسائط المشتركة.
      </Notice>
    </div>
  );
}
