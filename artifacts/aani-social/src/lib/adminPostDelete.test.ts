import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const MIGRATION = read('../../supabase/migrations/20280201000000_aani_admin_delete_post.sql');
const RPC = read('../features/admin-panel/services/rpc.ts');
const SHEET = read('../components/PostOptionsSheet.tsx');
const FEED = read('../components/FeedPostCard.tsx');
const REEL = read('../components/ReelSlide.tsx');
const OUTBOX = read('../../supabase/migrations/20270123000000_media_deletion_outbox.sql');

test('RPC الحذف الإداري: صلاحية admin.content.moderate وهوية من auth.uid() وحذف منشور واحد', () => {
  assert.match(MIGRATION, /create or replace function public\.aani_admin_delete_post\(\s*p_post_id uuid\s*\)/);
  assert.match(MIGRATION, /security definer/);
  assert.match(MIGRATION, /set search_path = ''/);
  assert.match(MIGRATION, /if auth\.uid\(\) is null then/);
  assert.match(MIGRATION, /perform public\._aani_admin_require\('admin\.content\.moderate'\);/);
  assert.equal(/admin\.users\.delete|core\.admin\.content\.moderate/.test(MIGRATION), false, 'الصلاحية المحددة وحدها');
  assert.match(MIGRATION, /from public\.posts p\s*where p\.id = p_post_id/);
  assert.match(MIGRATION, /delete from public\.posts p\s*where p\.id = p_post_id;/);
  assert.match(MIGRATION, /get diagnostics v_deleted = row_count;/);
  assert.match(MIGRATION, /if v_deleted <> 1 then/);
  assert.match(MIGRATION, /'delete_post'/);
  assert.match(MIGRATION, /owner_id/);
  assert.match(MIGRATION, /revoke all on function public\.aani_admin_delete_post\(uuid\)\s*from public, anon, authenticated;/);
  assert.match(MIGRATION, /grant execute on function public\.aani_admin_delete_post\(uuid\)\s*to authenticated;/);
  // لا حذف مباشر للملفات ولا تجاوز لآلية التنظيف.
  assert.equal(/storage\.objects|\.remove\(|delete from storage/i.test(MIGRATION), false, 'لا حذف وسائط يدوي');
  // Trigger تنظيف الوسائط الحالي يبقى على public.posts بعد الحذف.
  assert.match(OUTBOX, /after delete on public\.posts/);
});

test('rpc.ts يعرّف adminDeletePost ويستدعي aani_admin_delete_post', () => {
  assert.match(RPC, /export const ADMIN_DELETE_POST_RPC = 'aani_admin_delete_post';/);
  assert.match(RPC, /export function adminDeletePost\(params: \{\s*postId: string;\s*\}\): Promise<AdminRpcResult<\{\s*ok: boolean;\s*post_id\?: string;\s*error\?: string;\s*\}>>/);
  assert.match(RPC, /callRpc<\{ ok: boolean; post_id\?: string; error\?: string \}>\(\s*ADMIN_DELETE_POST_RPC,\s*\{ p_post_id: params\.postId \},/);
});

test('PostOptionsSheet: فحص الصلاحية من الخادم عند الفتح فقط، وزر حذف* للمسؤول غير المالك', () => {
  assert.match(SHEET, /import \{ hasPermissionServer \} from '@\/features\/admin-panel\/services\/rpc';/);
  assert.match(SHEET, /const \[canModeratePosts, setCanModeratePosts\] = useState\(false\);/);
  assert.match(SHEET, /if \(!open \|\| isOwner\) \{\s*setCanModeratePosts\(false\);\s*return undefined;/);
  assert.match(SHEET, /hasPermissionServer\('admin\.content\.moderate'\)/);
  assert.match(SHEET, /\.then\(\(allowed\) => \{\s*if \(active\) setCanModeratePosts\(allowed === true\);/);
  assert.match(SHEET, /\.catch\(\(\) => \{\s*if \(active\) setCanModeratePosts\(false\);/);
  assert.match(SHEET, /\}, \[open, isOwner\]\);/);
  assert.equal(/user_metadata|user\.email|role/.test(SHEET), false, 'لا مصدر صلاحية من الواجهة');
  assert.match(SHEET, /\{canModeratePosts && !isOwner && \(/);
  assert.match(SHEET, /onClick=\{\(\) => selectAction\(onDelete\)\}/);
  assert.match(SHEET, /bg-white px-3 text-right text-black/);
  assert.match(SHEET, /<Trash2 size=\{19\} \/>/);
  assert.match(SHEET, /حذف\*/);
  assert.equal(/مسؤول|إداري/.test(SHEET.slice(SHEET.indexOf('canModeratePosts && !isOwner'))), false, 'لا وصف يكشف الصلاحية');
});

test('FeedPostCard وReelSlide: مسار المالك كما هو ومسار الإداري عبر RPC بلا نجاح وهمي', () => {
  for (const source of [FEED, REEL]) {
    assert.match(source, /import \{ adminDeletePost \} from '@\/features\/admin-panel\/services\/rpc';/);
    assert.match(source, /if \(post\.user_id === currentUserId\) \{/);
    assert.match(source, /supabase\.from\('posts'\)\.delete\(\)\.eq\('id', post\.id\)\.eq\('user_id', currentUserId\)/);
    assert.match(source, /const result = await adminDeletePost\(\{ postId: post\.id \}\);/);
    assert.match(source, /if \(!result\.ok \|\| result\.data\?\.ok !== true\)/);
    assert.match(source, /onRefresh\(\);/);
  }
});
