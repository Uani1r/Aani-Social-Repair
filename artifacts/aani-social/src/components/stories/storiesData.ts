/**
 * جلب قصص الشريط للمشاهد: المتابَعون، ثم القصص النشطة، ثم أصحابها.
 *
 * يفصل الفشل الحقيقي:
 *   - فشل استعلام follows لا يتحول إلى قائمة الحساب الحالي وحدها بصمت.
 *   - فشل تضمين الصوت الاختياري يعيد الاستعلام بلا تضمين بدل إسقاط القصص.
 *   - فشل profiles لا يُسقط القصص؛ تبقى المجموعة بصاحب null.
 * RLS في قاعدة البيانات هو من يقرر أي قصة نشطة يجوز للمشاهد رؤيتها.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  normalizeStoryAuthor,
  normalizeStoryRow,
  type StoriesByUser,
  type StoryAuthor,
  type StoryRow,
} from './types';

// أعمدة محددة بدل select('*') لتقليل حجم بيانات Supabase المنقولة —
// تُغطي كل ما يستهلكه normalizeStoryRow + تضمين رابط صوت القصة.
export const STORY_COLUMNS = 'id,user_id,media_url,media_type,thumbnail_url,caption,is_close_friends,duration_seconds,timed_texts,created_at,expires_at,filter_key,original_story_id,share_type,sound_id,sound_trim_start,sound_trim_end,sounds(source_video_url)';
export const STORY_AUTHOR_COLUMNS = 'id, username, full_name, display_name, avatar_url, gender, is_verified';

export type ViewerStoriesResult =
  | { ok: true; groups: StoriesByUser; followedIds: string[]; authorsError: string | null }
  | { ok: false; stage: 'follows' | 'stories'; error: string };

export async function fetchViewerStories(
  client: Pick<SupabaseClient, 'from'>,
  userId: string,
  now: Date = new Date(),
): Promise<ViewerStoriesResult> {
  if (!userId) return { ok: false, stage: 'follows', error: 'تعذر تحديد الحساب.' };

  const { data: followings, error: followingsError } = await client
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId);
  if (followingsError) {
    return {
      ok: false,
      stage: 'follows',
      error: followingsError.message || 'تعذر تحميل قائمة المتابَعين.',
    };
  }

  const followedIds = [...new Set(
    ((followings ?? []) as Array<{ following_id?: unknown }>)
      .map(row => row?.following_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0 && id !== userId),
  )];
  const allowedUserIds = [userId, ...followedIds];

  // RLS يتحقق من صلاحية القصة وانتهائها ويستبعد أيضاً القصص التي أخفاها صاحبها عن هذا المستخدم.
  // (يُضمَّن رابط الصوت المرفق من جدول sounds ليُشغَّل تزامناً مع عرض القصة)
  const activeFilter = now.toISOString();
  let { data, error } = await client
    .from('stories')
    .select(STORY_COLUMNS)
    .in('user_id', allowedUserIds)
    // القصص المنتهية لا تظهر في شريط القصص النشطة — حتى لصاحبها
    .gt('expires_at', activeFilter)
    .order('created_at', { ascending: true });
  if (error) {
    // الصوت تضمين اختياري: أي خطأ في الاستعلام الأول يُعاد بلا تضمين/أعمدة
    // إضافية، فلا تُسقط مشكلة الصوت أو ترحيله قصصاً صالحة.
    const fallback = await client
      .from('stories')
      .select('*')
      .in('user_id', allowedUserIds)
      .gt('expires_at', activeFilter)
      .order('created_at', { ascending: true });
    if (!fallback.error) {
      data = fallback.data;
      error = null;
    } else {
      error = fallback.error;
    }
  }

  if (error) {
    return {
      ok: false,
      stage: 'stories',
      error: error.message || 'تعذر جلب القصص.',
    };
  }

  const seenStoryIds = new Set<string>();
  const storyRows: StoryRow[] = [];
  ((data ?? []) as unknown[]).forEach(value => {
    const story = normalizeStoryRow(value);
    if (!story || seenStoryIds.has(story.id)) return;
    seenStoryIds.add(story.id);
    storyRows.push(story);
  });

  const authorIds = [...new Set(storyRows.map(story => story.user_id))];
  let authorsError: string | null = null;
  const { data: authors, error: profilesError } = authorIds.length
    ? await client.from('profiles').select(STORY_AUTHOR_COLUMNS).in('id', authorIds)
    : { data: [], error: null };
  if (profilesError) authorsError = profilesError.message || 'تعذر تحميل ملفات أصحاب القصص.';

  const authorById = new Map<string, StoryAuthor>();
  ((authors ?? []) as unknown[]).forEach((value: unknown) => {
    const author = normalizeStoryAuthor(value);
    if (author) authorById.set(author.id, author);
  });

  const groups: StoriesByUser = {};
  storyRows.forEach(story => {
    const authorId = story.user_id;
    if (!groups[authorId]) groups[authorId] = [];
    groups[authorId].push({ ...story, author: authorById.get(authorId) ?? null });
  });

  return { ok: true, groups, followedIds, authorsError };
}
