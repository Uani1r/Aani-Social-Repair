import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';
import { setAdminPanelSupabaseClient } from '../services/client';
import {
  ADMIN_SOUND_TITLE_MAX_LENGTH,
  CONSOLE_DELETE_SOUND_RPC,
  CONSOLE_LIST_SOUNDS_RPC,
  CONSOLE_RENAME_SOUND_RPC,
  consoleDeleteSound,
  consoleRenameSound,
  consoleSoundsList,
} from '../services/console';
import { CONSOLE_SECTION_BY_ID } from '../console/sections';
import { ADMIN_PERMISSION_BY_KEY } from '../permissions/catalog';

const read = (relativePath: string): string => readFileSync(new URL(relativePath, import.meta.url), 'utf8');

type RpcImpl = (name: string, params: unknown) => Promise<{ data: unknown; error: unknown | null }>;

function makeClient(impl: RpcImpl): SupabaseClient {
  return { rpc: impl } as unknown as SupabaseClient;
}

test('قسم مكتبة الأصوات مضاف بترتيب 12 وبصلاحية admin.content.moderate', () => {
  const section = CONSOLE_SECTION_BY_ID.get('sounds');
  assert.ok(section);
  assert.equal(section?.order, 12);
  assert.equal(section?.label, 'مكتبة الأصوات');
  assert.equal(section?.permission, 'admin.content.moderate');
  assert.equal(ADMIN_PERMISSION_BY_KEY.get('admin.content.moderate')?.capability, 'admin');
});

test('خدمة قائمة الأصوات ترسل البحث والصفحة للخادم وتتحقق من النتيجة', async () => {
  let received: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_LIST_SOUNDS_RPC);
      received = params as Record<string, unknown>;
      return { data: { total: 1, limit: 20, offset: 0, rows: [{ id: 's-1', title: 'صوت' }] }, error: null };
    }),
  );
  const result = await consoleSoundsList('محمد', 20, 40);
  assert.equal(result.ok, true);
  assert.deepEqual(received, { p_search: 'محمد', p_limit: 20, p_offset: 40 });
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { total: 1 }, error: null })));
  assert.equal((await consoleSoundsList('', 20, 0)).ok, false, 'fail-closed عند نتيجة بلا rows');
  setAdminPanelSupabaseClient(null);
});

test('حذف الصوت يتحقق من ok الخادمي ولا يعلن نجاحاً وهمياً', async () => {
  const calls: Array<{ name: string; params: unknown }> = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      calls.push({ name, params });
      if (name !== CONSOLE_DELETE_SOUND_RPC) return { data: null, error: null };
      return {
        data: { ok: true, sound_id: 's-1', deleted: true, already_deleted: false },
        error: null,
      };
    }),
  );
  const deleted = await consoleDeleteSound('s-1');
  assert.equal(deleted.ok, true);
  if (deleted.ok) {
    assert.equal(deleted.data.deleted, true);
    assert.equal(deleted.data.sound_id, 's-1');
  }
  assert.deepEqual(calls[0], { name: CONSOLE_DELETE_SOUND_RPC, params: { p_sound_id: 's-1' } });

  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: { ok: false, error: 'not authorized: admin.content.moderate' }, error: null })),
  );
  const denied = await consoleDeleteSound('s-1');
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.match(denied.error, /not authorized/);

  setAdminPanelSupabaseClient(makeClient(async () => ({ data: null, error: new Error('شبكة') })));
  assert.equal((await consoleDeleteSound('s-1')).ok, false);
  setAdminPanelSupabaseClient(null);
});

test('ترحيل الحذف الآمن: صلاحية خادمية، تدقيق، حذف سجل الصوت فقط بلا مساس بالمنشورات أو الملفات', () => {
  const sql = read('../../../../supabase/migrations/20280130000000_aani_admin_sound_library.sql');
  assert.match(sql, /create or replace function public\.aani_admin_list_sounds\(/);
  assert.match(sql, /create or replace function public\.aani_admin_delete_sound\(/);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = ''/);
  const requireMatches = sql.match(/perform public\._aani_admin_require\('admin\.content\.moderate'\)/g) ?? [];
  assert.equal(requireMatches.length, 2, 'الصلاحية تتحقق في القائمة والحذف معاً');
  assert.match(sql, /lower\(coalesce\(s\.title/);
  assert.match(sql, /lower\(coalesce\(p\.full_name/);
  assert.match(sql, /lower\(coalesce\(p\.display_name/);
  assert.match(sql, /lower\(coalesce\(p\.username/);
  assert.match(sql, /delete from public\.sounds where id = v_sound\.id/);
  assert.doesNotMatch(sql, /delete from public\.posts/);
  assert.doesNotMatch(sql, /delete from public\.stories/);
  assert.doesNotMatch(sql, /delete from public\.media_assets/);
  assert.doesNotMatch(sql, /ImageKit|imagekit|storage\.objects/);
  assert.match(sql, /_aani_admin_write_audit\(\s*'delete_sound'/);
  assert.match(sql, /already_deleted', true/);
  assert.match(sql, /revoke all on function public\.aani_admin_list_sounds\(text, integer, integer\) from public, anon/);
  assert.match(sql, /grant execute on function public\.aani_admin_delete_sound\(uuid\) to authenticated/);
  assert.match(sql, /revoke all on function public\.aani_admin_delete_sound\(uuid\) from public, anon/);
  assert.equal(/grant execute[\s\S]{0,120}?to anon/.test(sql), false);

  // القيود الأصلية تبقى ON DELETE SET NULL للمنشورات والقصص.
  const soundsMigration = read('../../../../supabase/migrations/20270110000000_sounds_tiktok_audio.sql');
  const storyMigration = read('../../../../supabase/migrations/20270113000000_story_sound_columns.sql');
  assert.match(soundsMigration, /sound_id uuid references public\.sounds \(id\) on delete set null/);
  assert.match(storyMigration, /sound_id uuid references public\.sounds \(id\) on delete set null/);
});

test('شكل شريط الصوت موحد وآمن: ارتفاع أصغر بلا absolute ولا waveform، والزر والاسم فقط', () => {
  const badge = read('../../../components/PostAudioBadge.tsx');
  assert.match(badge, /h-5 min-h-5/);
  assert.equal(/\bh-6\b/.test(badge), false, 'الارتفاع أصغر من 24px السابق');
  assert.match(badge, /data-audio-badge-layout="flow"/);
  assert.equal(/absolute|fixed/.test(badge), false, 'الشريط ليس absolute/fixed');
  assert.equal(/Waveform|Equalizer|waveform|equalizer|canvas/i.test(badge), false);
  assert.match(badge, /♪ استخدام/);
  assert.match(badge, /whitespace-nowrap/);
  assert.match(badge, /shrink-0/);
  assert.equal(/(?<!max-)w-full/.test(badge), false, 'بلا w-full كي لا تتجاوز الهوامش الأفقية وتُقصّ جهة الزر');
  assert.match(badge, /useExistingSound\(\{/);
  for (const field of ['soundId:', 'title:', 'creatorName:', 'sourceVideoUrl:', 'previewUrl:', 'soundTrim:']) {
    assert.ok(badge.includes(field), `الحمولة تحمل ${field}`);
  }
  const feed = read('../../../components/FeedPostCard.tsx');
  const reel = read('../../../components/ReelSlide.tsx');
  const postCard = read('../../../components/PostCard.tsx');
  assert.ok(feed.includes("import PostAudioBadge from './PostAudioBadge'"));
  assert.ok(reel.includes("import PostAudioBadge from '@/components/PostAudioBadge'"));
  assert.ok(postCard.includes("import PostAudioBadge from './PostAudioBadge'"));
  assert.equal(feed.includes('Music2'), false, 'لا أيقونة صوت إضافية في البطاقة');
  assert.equal(reel.includes('Music2'), false, 'لا أيقونة صوت إضافية في الريل');
  assert.match(feed, /hasVisiblePostTags/);
  assert.match(reel, /showReelMetadata/);
  // ترتيب الريل: الوسيط ثم لوحة التدفق (الشريط ثم الوصف) بلا absolute للشريط،
  // وأزرار التفاعل عائمة في عمود يمين الريل خارج لوحة التدفق.
  assert.match(reel, /reel-flow-panel/);
  assert.match(reel, /<PostAudioBadge[\s\S]*?reel-description/);
  assert.match(reel, /reel-actions-float[\s\S]*?right-4 bottom-28 z-30 flex flex-col items-center gap-4/);
  assert.equal(reel.indexOf('reel-actions-float') < reel.indexOf('reel-flow-panel'), true, 'الأزرار العائمة خارج لوحة التدفق');
  assert.match(feed, /<PostAudioBadge[\s\S]*?post-actions-right[\s\S]*?ExpandablePostText/);
  assert.match(postCard, /<PostAudioBadge[\s\S]*?mt-4 flex items-center justify-between/);
});

test('مسار استخدام الصوت موحد: Shell يفتح CreatePostModal مباشرة بالنوع المشترك وبلا خلفية تلقائية', () => {
  const sounds = read('../../../lib/sounds.ts');
  assert.match(sounds, /export type PendingPostSound = \{/);
  for (const [file, needle] of [
    ['../../../components/shell/Shell.tsx', 'useState<PendingPostSound | null>(null)'],
    ['../../../components/shell/ShellOverlayControls.tsx', 'music: PendingPostSound | null'],
    ['../../../components/CreatePostModal.tsx', 'pendingSound?: PendingPostSound | null'],
  ] as const) {
    assert.ok(read(file).includes(needle), `${file}: النوع الموحد`);
  }
  const shell = read('../../../components/shell/Shell.tsx');
  const handlerStart = shell.indexOf('const onUseSound = (event: Event) => {');
  const handlerEnd = shell.indexOf('window.addEventListener(USE_SOUND_EVENT, onUseSound)', handlerStart);
  assert.ok(handlerStart > 0 && handlerEnd > handlerStart);
  const handler = shell.slice(handlerStart, handlerEnd);
  assert.match(handler, /setShowCreateModal\(true\)/);
  assert.equal(handler.includes('setShowPublishOptionsSheet(true)'), false, 'لا نافذة خيارات نشر وسيطة');
  assert.equal(handler.includes('createAutoSoundCanvas'), false, 'لا صورة خلفية تلقائية لمجرد اختيار الصوت');
  for (const field of ['sourceVideoUrl:', 'previewUrl:', 'soundTrim:', 'creatorName:']) {
    assert.ok(handler.includes(field), `نقل الحقل ${field}`);
  }
  // حقول الصوت تصل فعلاً إلى عملية النشر الحالية.
  for (const needle of ['sound_id:', 'audio_url:', 'audio_title:', 'sound_trim_start:', 'sound_trim_end:']) {
    assert.ok(shell.includes(needle), `حقل النشر ${needle}`);
  }
  const composer = read('../../../components/CreatePostModal.tsx');
  assert.match(composer, /composer-pending-sound-title/);
  assert.match(composer, /composer-pending-sound-owner/);
  assert.match(composer, /toggleSoundPreview/);
  assert.match(composer, /aria-label="إزالة الصوت"/);
});

test('خدمة تغيير اسم الصوت ترسل RPC الخادمي وترفض الفارغ والطويل وتتحقق من النتيجة', async () => {
  const calls: Array<{ name: string; params: unknown }> = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      calls.push({ name, params });
      return { data: { ok: true, sound_id: 's-1', title: 'اسم جديد' }, error: null };
    }),
  );
  const renamed = await consoleRenameSound('s-1', '  اسم جديد  ');
  assert.equal(renamed.ok, true);
  if (renamed.ok) {
    assert.equal(renamed.data.sound_id, 's-1');
    assert.equal(renamed.data.title, 'اسم جديد');
  }
  assert.deepEqual(calls[0], {
    name: CONSOLE_RENAME_SOUND_RPC,
    params: { p_sound_id: 's-1', p_new_title: 'اسم جديد' },
  });

  const beforeInvalid = calls.length;
  assert.equal((await consoleRenameSound('s-1', '   ')).ok, false);
  const tooLong = await consoleRenameSound('s-1', 'ا'.repeat(ADMIN_SOUND_TITLE_MAX_LENGTH + 1));
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) assert.match(tooLong.error, /الحد الأقصى 120/);
  assert.equal(calls.length, beforeInvalid, 'التحقق المحلي يمنع نداء الخادم عند اسم فارغ أو طويل');

  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: { ok: false, error: 'not authorized: admin.content.moderate' }, error: null })),
  );
  const denied = await consoleRenameSound('s-1', 'اسم');
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.match(denied.error, /not authorized/);

  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { ok: true }, error: null })));
  assert.equal((await consoleRenameSound('s-1', 'اسم')).ok, false, 'fail-closed عند نتيجة بلا معرف/اسم');
  setAdminPanelSupabaseClient(null);
});

test('ترحيل تغيير الاسم: RPC آمن بصلاحية خادمية وتدقيق وتحديث sounds.title وحده', () => {
  const sql = read('../../../../supabase/migrations/20280131000000_aani_admin_sound_rename.sql');
  assert.match(sql, /create or replace function public\.aani_admin_rename_sound\(/);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = ''/);
  assert.match(sql, /perform public\._aani_admin_require\('admin\.content\.moderate'\)/);
  assert.match(sql, /if p_sound_id is null/);
  assert.match(sql, /v_ws constant text :=/);
  assert.match(sql, /btrim\(coalesce\(p_new_title, ''\), v_ws\)/);
  assert.match(sql, /v_title ~ '\^\[\[:space:\]\]\*\$'/);
  assert.match(sql, /if v_title = ''/);
  assert.match(sql, /char_length\(v_title\) > 120/);
  assert.match(sql, /if not found[\s\S]*?raise exception/);
  assert.match(sql, /update public\.sounds\s+set title = v_title\s+where id = v_sound\.id/);
  assert.doesNotMatch(sql, /update public\.posts|update public\.stories|delete from public\.sounds/);
  assert.match(sql, /_aani_admin_write_audit\(\s*'rename_sound', 'sound', v_sound\.id, v_title, 'ok'/);
  assert.match(sql, /revoke all on function public\.aani_admin_rename_sound\(uuid, text\) from public, anon/);
  assert.match(sql, /grant execute on function public\.aani_admin_rename_sound\(uuid, text\) to authenticated/);
  assert.equal(/grant execute[\s\S]{0,120}?to anon/.test(sql), false);
});

test('واجهة المكتبة: خيار تغيير الاسم بين الملف الشخصي والحذف، والتأكيد واضح، والمكتبة العامة تقرأ sounds.title', () => {
  const section = read('../components/console/SoundLibrarySection.tsx');
  const profile = section.indexOf('data-testid="sound-menu-profile"');
  const rename = section.indexOf('data-testid="sound-menu-rename"');
  const remove = section.indexOf('data-testid="sound-menu-delete"');
  assert.ok(profile > 0 && rename > profile && remove > rename, 'الترتيب: الملف الشخصي ثم تغيير الاسم ثم الحذف');
  assert.match(section, />\s*تغيير الاسم\s*</);
  assert.match(section, /هل تريد حذف هذا الصوت من المكتبة؟/);
  assert.match(section, /data-testid="sound-rename-input"/);
  assert.match(section, /consoleRenameSound/);
  assert.match(section, /setData\(\(prev\)/);
  assert.match(section, /await load\(\)/);
  for (const file of ['../../../components/SoundPickerSheet.tsx', '../../../components/SoundDetailSheet.tsx']) {
    const source = read(file);
    assert.match(source, /from\('sounds'\)/);
    assert.match(source, /\.select\('[^']*title/);
  }
});
