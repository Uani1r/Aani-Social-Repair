
export type ProfileNotificationSettings = {
  messages: boolean;
  followers: boolean;
  interactions: boolean;
  stories: boolean;
};

export type Profile = {
  id: string;
  username: string;
  full_name: string;
  display_name?: string | null;
  avatar_url: string | null;
  /** المصدر الوحيد لشارة التوثيق: profiles.is_verified (true = شارة). */
  is_verified?: boolean | null;
  cover_url?: string | null;
  cover_position_x?: number | null;
  cover_position_y?: number | null;
  location?: string | null;
  city?: string | null;
  job?: string | null;
  birth_date?: string | null;
  show_city?: boolean | null;
  show_job?: boolean | null;
  show_birth_date?: boolean | null;
  show_post_views?: boolean | null;
  website?: string | null;
  phone_number?: string | null;
  show_phone?: boolean | null;
  show_website?: boolean | null;
  founder_number?: number | null;
  show_founder_number?: boolean | null;
  bio: string;
  /** جنس صاحب الملف — يحدد شكل الأيقونة الافتراضية عند غياب صورة شخصية */
  gender?: 'male' | 'female' | null;
  is_private?: boolean;
  is_deactivated?: boolean;
  /** مفتاح الظهور في قائمة الأشخاص القريبين (profiles.is_nearby_visible) */
  is_nearby_visible?: boolean | null;
  notification_settings?: ProfileNotificationSettings | null;
  appearance_preference?: 'dark' | 'light' | 'system' | null;
  language_preference?: 'ar' | 'ckb' | 'en' | null;
  hd_uploads?: boolean | null;
  data_saver?: boolean | null;
  font_preference?: 'alexandria' | 'ibm-plex-sans-arabic' | 'tajawal' | 'cairo' | 'noto-sans-arabic' | null;
  fcm_token?: string | null;
  created_at?: string | null;
};

export type PostMetadataTag = {
  kind: 'location' | 'link' | 'mention' | 'cover' | 'tagged_users';
  label: string;
  href: string;
  profileId?: string;
  /** معرفات جميع المشار إليهم كمصفوفة UUIDs صريحة (وسام tagged_users) */
  profileIds?: string[];
  /** اسم العرض المحفوظ لحساب الإشارة (يُستخدم في رأس المنشور) */
  displayName?: string;
};

export type VideoTrimRange = {
  start: number;
  end: number;
  duration: number;
};

export type VideoAspectRatio = 'free' | '4:5' | '1:1' | '9:16';

export type VideoCropTransform = {
  zoom: number;
  x: number;
  y: number;
  aspectRatio?: VideoAspectRatio;
  sourceAspectRatio?: number;
};

export const normalizePostMetadata = (value: unknown): PostMetadataTag[] => {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item): PostMetadataTag[] => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    const kind = row.kind;
    const label = typeof row.label === 'string' ? row.label.trim() : '';
    if (!label || (kind !== 'location' && kind !== 'link' && kind !== 'mention' && kind !== 'cover' && kind !== 'tagged_users')) return [];

    if (kind === 'tagged_users') {
      // مصفوفة معرفات صريحة: تُقبل UUIDs الصالحة فقط
      const ids = Array.isArray(row.profileIds)
        ? (row.profileIds as unknown[]).filter((value): value is string =>
            typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
        : [];
      if (ids.length === 0) return [];
      return [{
        kind,
        label: label || 'إشارات',
        href: typeof row.href === 'string' ? row.href : '',
        profileIds: Array.from(new Set(ids)).slice(0, 50),
      }];
    }

    if (kind === 'mention') {
      const profileId = typeof row.profileId === 'string' ? row.profileId.trim() : '';
      if (!profileId) return [];
      const taggedName = typeof row.displayName === 'string' ? row.displayName.trim() : '';
      return [{
        kind,
        label: label.replace(/^@+/, ''),
        href: `/profile/${encodeURIComponent(profileId)}`,
        profileId,
        ...(taggedName ? { displayName: taggedName.slice(0, 80) } : {}),
      }];
    }

    if (typeof row.href !== 'string') return [];
    try {
      const parsed = new URL(row.href);
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) return [];
      return [{ kind, label, href: parsed.href }];
    } catch {
      return [];
    }
  });
};

export type PostVisibility = 'public' | 'private';
export type CommentPrivacy = 'public' | 'followers' | 'custom';
export type PostDestination = 'feed' | 'reels';

export type Sound = {
  id: string;
  title: string;
  /** رابط الفيديو الأصلي الذي يُشغَّل صوته — بلا مساحة Storage إضافية */
  source_video_url?: string | null;
  /** رابط مقطع معاينة صوتي مستخرج (اختياري — يُفكَّك في RAM للمعاينة الفورية <10ms) */
  preview_url?: string | null;
  /** المدة الكاملة بالثواني (اختيارية — تُستنتج من الوسيط عند الغياب) */
  duration?: number | null;
  /** قمم الموجة الصوتية (256 نقطة normalized 0..1) — تُحسب lazily عند الغياب */
  peaks?: number[] | null;
  /** زمنا الاقتصاص الافتراضيان (بالثواني) — يُستخدمان عند فتح أداة الاقتصاص */
  trim_start_sec?: number | null;
  trim_end_sec?: number | null;
  /** مزج Dual Audio: مستوى الصوت الأصلي ومستوى الموسيقى (0..1) */
  original_vol?: number | null;
  music_vol?: number | null;
  /** المنشور المصدر الذي وُلّد الصوت منه (خيار "استخدام هذا الصوت") */
  source_post_id?: string | null;
  /** تصنيف الصوت: 'trending' = مقترح تلقائياً، 'mine' = مستخرج من فيديوهات المستخدم */
  category?: 'trending' | 'mine' | string | null;
  creator_id?: string | null;
  creator?: Profile | null;
  created_at?: string | null;
};

export type Post = {
  id: string;
  user_id: string;
  content: string;
  post_metadata?: PostMetadataTag[];
  media_url: string | null;
  media_urls?: string[] | null;
  media_asset_id?: string | null;
  type: "text" | "photo" | "reel";
  destination?: PostDestination;
  visibility?: PostVisibility;
  created_at: string;
  display_order?: number;
  author: Profile | null;
  /** مصفوفة معرفات المشار إليهم الصريحة (عمود tagged_user_ids في قاعدة البيانات) */
  tagged_user_ids?: string[] | null;

  likes_count?: number;
  comments_count?: number;
  reposts_count?: number;
  shares_count?: number;
  saves_count?: number;
  reposted_at?: string | null;
  reposter_id?: string | null;
  repost_attribution?: Profile | null;

  /** Owner can close the comment thread for a single post. */
  comments_disabled?: boolean;
  hide_likes?: boolean;
  hide_comments?: boolean;
  comment_privacy?: CommentPrivacy;
  /** حدود قص الفيديو الصريحة (عمودا trim_start/trim_end بجانب ترميز #t= في media_url) */
  trim_start?: number | null;
  trim_end?: number | null;
  /** Optional audio / music attached to the post. */
  audio_url?: string | null;
  audio_title?: string | null;
  /** نظام الأصوات (TikTok): معرّف الصوت المرتبط بالمنشور وسجله */
  sound_id?: string | null;
  sound?: Sound | null;
  /** أوقات اقتصاص الصوت المختار (بالثواني) — نفس الجزء يُشغَّل للجميع بعد النشر */
  sound_trim_start?: number | null;
  sound_trim_end?: number | null;
  /** Viewer feedback used by the "مهتم / غير مهتم" menu. */
  feedback?: PostFeedback | null;

  liked_by_me?: boolean;
  saved_by_me?: boolean;
  reposted_by_me?: boolean;
  feedback_by_me?: 'interested' | 'not_interested' | null;

  likes?: { user_id: string }[];
  comments?: PostComment[];
};

export const getPostDestination = (post: Pick<Post, 'type' | 'destination'>): PostDestination =>
  post.destination ?? 'feed';

/** رابط صورة الغلاف المختارة للمنشور (تُحفظ كوسام cover ضمن post_metadata) */
export const getPostCoverUrl = (post: Pick<Post, 'post_metadata'>): string | null => {
  const cover = (post.post_metadata || []).find(tag => tag.kind === 'cover');
  return cover?.href || null;
};

/**
 * اسم الشخص المشار إليه للعرض في رأس المنشور:
 * يتجاهل الأسماء الافتراضية المخزنة (مثل "New member") ويرجع إلى اسم المستخدم.
 */
export const taggedMentionDisplayName = (tag: PostMetadataTag): string =>
  displayName({ full_name: tag.displayName || '', username: tag.label });

/** قائمة الإشارات الفريدة في المنشور بالترتيب المخزن */
export const getPostMentions = (post: Pick<Post, 'post_metadata'>): PostMetadataTag[] => {
  const seen = new Set<string>();
  const mentions: PostMetadataTag[] = [];
  for (const tag of post.post_metadata || []) {
    if (tag.kind !== 'mention' || !tag.profileId || seen.has(tag.profileId)) continue;
    seen.add(tag.profileId);
    mentions.push(tag);
  }
  return mentions;
};

/** كل معرفات المشار إليهم في المنشور (عمود tagged_user_ids + وسوم mention + وسام tagged_users) */
export const getPostTaggedUserIds = (post: Pick<Post, 'post_metadata' | 'tagged_user_ids'>): string[] => {
  const ids = new Set<string>();
  (post.tagged_user_ids || []).forEach(id => ids.add(id));
  for (const tag of post.post_metadata || []) {
    if (tag.kind === 'mention' && tag.profileId) ids.add(tag.profileId);
    if (tag.kind === 'tagged_users' && Array.isArray(tag.profileIds)) {
      tag.profileIds.forEach(id => ids.add(id));
    }
  }
  return Array.from(ids);
};

export type PostRow = Pick<
  Post,
  'id' | 'user_id' | 'content' | 'media_url' | 'media_urls' | 'media_asset_id' | 'post_metadata' | 'type' | 'destination' | 'visibility' | 'created_at' | 'display_order'
> & {
  hide_likes?: boolean;
  hide_comments?: boolean;
  comment_privacy?: CommentPrivacy;
  audio_url?: string | null;
  audio_title?: string | null;
  sound_id?: string | null;
  sound_trim_start?: number | null;
  sound_trim_end?: number | null;
  reposter_id?: string | null;
};

export type PostFeedback = "interested" | "not_interested";

export type PostComment = {
  id: string;
  post_id?: string;
  user_id?: string;
  userId?: string;
  content?: string;
  text?: string;
  created_at?: string;
  createdAt?: string;
};

const PLACEHOLDER_PROFILE_NAMES = new Set([
  'new member',
  'new user',
  'member',
  'user',
  'unknown',
  'unknown user',
  'username',
  'عضو جديد',
  'عضو آني',
  'مستخدم',
  'مستخدم جديد',
  'مستخدم آني',
]);

export const cleanUsername = (username?: string | null): string =>
  (username || '').trim().replace(/^@+/, '').trim();

type DisplayNameProfile = {
  full_name?: string | null;
  display_name?: string | null;
  username?: string | null;
};

export const displayName = (
  profile?: DisplayNameProfile | null,
): string => {
  const name = [profile?.full_name, profile?.display_name]
    .map(value => value?.trim() || '')
    .find(value => value && !PLACEHOLDER_PROFILE_NAMES.has(value.toLowerCase()));
  return name || cleanUsername(profile?.username) || '';
};

export const normalizeProfile = (
  value: unknown,
): Profile | null => {
  const row = Array.isArray(value) ? value[0] : value;

  if (!row || typeof row !== "object") return null;

  return row as Profile;
};

export const formatCount = (value?: number | null): string => {
  const count = typeof value === "number" && Number.isFinite(value) ? value : 0;
  if (count < 1000) return String(count);
  if (count < 1_000_000) {
    const thousands = count / 1000;
    return `${thousands >= 10 ? Math.round(thousands) : thousands.toFixed(1).replace(/\.0$/, "")} ألف`;
  }
  const millions = count / 1_000_000;
  return `${millions >= 10 ? Math.round(millions) : millions.toFixed(1).replace(/\.0$/, "")} مليون`;
};

export const formatDate = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("ar-IQ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};
