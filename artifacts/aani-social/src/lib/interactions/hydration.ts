import { supabase, supabaseConfigured } from "../supabase";
import { displayName, normalizePostMetadata, type Post, type Profile } from "../types";
import type {
  CommentAuthor,
  PostCommentRow,
  RawRow,
} from "./types";
import {
  captureLocalInteractionRevisions,
  isDirectHydrationStale,
  isPending,
  markDirectHydration,
  patchCache,
  readCache,
  readLocalFlags,
  readLocalInteractionRevisions,
  snapshotFromPost,
  stateOf,
  subscribe,
  type LocalInteractionRevisions,
} from "./store";

type Summary = {
  postId: string;
  likes?: number;
  comments?: number;
  reposts?: number;
  shares?: number;
  saves?: number;
  liked?: boolean;
  bookmarked?: boolean;
  reposted?: boolean;
  shared?: boolean;
  feedback?: Post["feedback_by_me"];
};

export function normalizeComment(row: RawRow): PostCommentRow {
  return {
    id: String(row.id),
    post_id: String(row.post_id ?? ""),
    user_id: String(row.user_id ?? ""),
    content: String(row.content ?? ""),
    created_at: String(row.created_at ?? new Date().toISOString()),
    author:
      (row.author as CommentAuthor) ??
      (row.profiles as CommentAuthor) ??
      null,
  };
}

export async function fetchCommentProfiles(
  userIds: string[],
): Promise<Map<string, Profile>> {
  const profilesById = new Map<string, Profile>();
  const ids = Array.from(new Set(userIds.filter(Boolean)));

  if (!supabaseConfigured || ids.length === 0) return profilesById;

  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("id,username,full_name,display_name,avatar_url,bio,is_verified")
      .in("id", ids);

    if (error) {
      console.warn("[comments] تعذر جلب الملفات الشخصية:", error.message);
      return profilesById;
    }

    ((data ?? []) as Profile[]).forEach((profile) => {
      if (profile.id) profilesById.set(String(profile.id), profile);
    });
  } catch (error) {
    console.warn("[comments] فشل طلب الملفات الشخصية:", error);
  }

  return profilesById;
}

export async function attachCommentAuthors(
  rows: RawRow[],
): Promise<PostCommentRow[]> {
  if (rows.length === 0) return [];

  const userIds = rows.map((row) => String(row.user_id ?? "")).filter(Boolean);
  const profilesById = await fetchCommentProfiles(userIds);

  return rows.map((row) => {
    const normalized = normalizeComment(row);
    const author = profilesById.get(normalized.user_id) ?? null;

    return {
      ...normalized,
      author,
    };
  });
}

function mapSummaryRow(row: RawRow): Summary {
  const feedback = Object.prototype.hasOwnProperty.call(row, "feedback_by_me")
    ? row.feedback_by_me
    : row.feedback;

  return {
    postId: String(row.post_id ?? row.postId ?? ""),
    likes: optionalNumber(row.likes_count ?? row.like_count ?? row.likes),
    comments: optionalNumber(
      row.comments_count ?? row.comment_count ?? row.comments,
    ),
    reposts: optionalNumber(
      row.reposts_count ?? row.repost_count ?? row.reposts,
    ),
    shares: optionalNumber(row.shares_count ?? row.share_count ?? row.shares),
    liked: optionalBool(row.liked_by_me ?? row.liked),
    bookmarked: optionalBool(row.saved_by_me ?? row.bookmarked),
    reposted: optionalBool(row.reposted_by_me ?? row.reposted),
    shared: optionalBool(row.shared_by_me ?? row.shared),
    feedback: normalizeFeedback(feedback),
  };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function optionalStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return (value as unknown[]).filter((item: unknown): item is string => typeof item === "string");
}

function normalizeFeedback(value: unknown): Post["feedback_by_me"] | undefined {
  if (value === null) return null;
  return value === "interested" || value === "not_interested" ? value : undefined;
}

export function optionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;

  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }

  return undefined;
}

function optionalBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

async function fetchSummaries(
  postIds: string[],
  userId: string,
): Promise<Map<string, Summary> | null> {
  if (!supabaseConfigured || postIds.length === 0) return null;

  const map = new Map<string, Summary>();

  try {
    const { data, error } = await supabase.rpc("post_interaction_summaries", {
      post_ids: postIds,
    });

    if (!error && Array.isArray(data)) {
      (data as RawRow[]).forEach((row) => {
        const summary = mapSummaryRow(row);
        if (summary.postId) map.set(summary.postId, summary);
      });
    }
  } catch {
    // Use the same direct-query fallback for RPC errors and thrown requests.
  }

  const fallbackIds = postIds.filter((postId) => {
    const summary = map.get(postId);
    return (
      !summary ||
      summary.likes === undefined ||
      summary.comments === undefined ||
      summary.reposts === undefined ||
      summary.shares === undefined ||
      summary.feedback === undefined
    );
  });

  if (fallbackIds.length > 0) {
    try {
      const fallback = await fetchFallbackSummaries(fallbackIds, userId);
      fallback.forEach((value, key) => {
        const current = map.get(key);
        map.set(key, {
          postId: key,
          likes: current?.likes ?? value.likes,
          comments: current?.comments ?? value.comments,
          reposts: current?.reposts ?? value.reposts,
          shares: current?.shares ?? value.shares,
          saves: current?.saves ?? value.saves,
          liked: current?.liked ?? value.liked,
          bookmarked: current?.bookmarked ?? value.bookmarked,
          reposted: current?.reposted ?? value.reposted,
          shared: current?.shared ?? value.shared,
          feedback:
            current?.feedback !== undefined ? current.feedback : value.feedback,
        });
      });
    } catch {
      // Keep any RPC data already received; callers preserve cached values.
    }
  }

  return map;
}

// Keep each query independent so an unavailable table does not hide other fields.
export const soft = (
  request: PromiseLike<{ data: unknown; error: unknown }>,
): Promise<{ data: unknown; error: unknown }> =>
  Promise.resolve(request).catch((error: unknown) => ({ data: null, error }));

function querySucceeded(result: { data: unknown; error: unknown }): boolean {
  return result.error == null && Array.isArray(result.data);
}

async function fetchFallbackSummaries(
  postIds: string[],
  userId: string,
): Promise<Map<string, Summary>> {
  const summaries = new Map<string, Summary>();
  postIds.forEach((id) => summaries.set(id, { postId: id }));

  if (!supabaseConfigured || postIds.length === 0) return summaries;

  const [likes, comments, reposts, bookmarks, shares, rows, feedback] =
    await Promise.all([
      soft(supabase.from("likes").select("post_id,user_id").in("post_id", postIds).limit(20000)),
      soft(supabase.from("comments").select("post_id").in("post_id", postIds).limit(20000)),
      soft(supabase.from("reposts").select("post_id,user_id").in("post_id", postIds).limit(20000)),
      soft(supabase.from("bookmarks").select("post_id,user_id").in("post_id", postIds).limit(20000)),
      soft(supabase.from("post_shares").select("post_id,user_id").in("post_id", postIds).limit(20000)),
      soft(supabase.from("posts").select("id,user_id,hide_likes,hide_comments,likes_count,comments_count,reposts_count,shares_count").in("id", postIds)),
      soft(supabase.from("post_feedback").select("post_id,feedback").eq("user_id", userId).in("post_id", postIds)),
    ]);

  const likeCounts = countByPost(likes.data);
  const commentCounts = countByPost(comments.data);
  const repostCounts = countByPost(reposts.data);
  const shareCounts = countByPost(shares.data);

  const counters = new Map<string, RawRow>();
  if (querySucceeded(rows)) {
    (rows.data as RawRow[]).forEach((row) => {
      counters.set(String(row.id), row);
    });
  }

  const likeRows = querySucceeded(likes) ? (likes.data as RawRow[]) : [];
  const savedRows = querySucceeded(bookmarks)
    ? (bookmarks.data as RawRow[])
    : [];
  const repostRows = querySucceeded(reposts) ? (reposts.data as RawRow[]) : [];
  const shareRows = querySucceeded(shares) ? (shares.data as RawRow[]) : [];
  const feedbackByPost = new Map<string, string>();
  if (querySucceeded(feedback)) {
    (feedback.data as RawRow[]).forEach((row) => {
      feedbackByPost.set(String(row.post_id), String(row.feedback));
    });
  }

  // Count each user's save once from the canonical bookmarks table.
  const savesCounts = new Map<string, number>();
  const seenSaves = new Set<string>();
  savedRows.forEach((row) => {
    const id = String(row.post_id ?? "");
    const key = `${id}:${String(row.user_id ?? "")}`;
    if (!id || seenSaves.has(key)) return;
    seenSaves.add(key);
    savesCounts.set(id, (savesCounts.get(id) ?? 0) + 1);
  });

  postIds.forEach((postId) => {
    const summary = summaries.get(postId) ?? { postId };
    const row = counters.get(postId);

    summary.likes = row?.hide_likes === true && row.user_id !== userId
      ? 0
      : querySucceeded(likes)
        ? likeCounts.get(postId) ?? 0
        : optionalNumber(row?.likes_count);
    summary.comments = row?.hide_comments === true && row.user_id !== userId
      ? 0
      : optionalNumber(row?.comments_count) ??
        (querySucceeded(comments) ? commentCounts.get(postId) ?? 0 : undefined);
    summary.reposts = optionalNumber(row?.reposts_count) ??
      (querySucceeded(reposts) ? repostCounts.get(postId) ?? 0 : undefined);
    summary.shares = optionalNumber(row?.shares_count) ??
      (querySucceeded(shares) ? shareCounts.get(postId) ?? 0 : undefined);

    if (querySucceeded(bookmarks)) {
      summary.saves = savesCounts.get(postId) ?? 0;
      summary.bookmarked = savedRows.some(
        (saved) => saved.post_id === postId && saved.user_id === userId,
      );
    }
    if (querySucceeded(likes)) {
      summary.liked = likeRows.some(
        (like) => like.post_id === postId && like.user_id === userId,
      );
    }
    if (querySucceeded(reposts)) {
      summary.reposted = repostRows.some(
        (repost) => repost.post_id === postId && repost.user_id === userId,
      );
    }
    if (querySucceeded(shares)) {
      summary.shared = shareRows.some(
        (share) => share.post_id === postId && share.user_id === userId,
      );
    }
    if (querySucceeded(feedback)) {
      summary.feedback = normalizeFeedback(feedbackByPost.get(postId) ?? null) ?? null;
    }

    summaries.set(postId, summary);
  });

  return summaries;
}

function countByPost(rows: unknown): Map<string, number> {
  const counts = new Map<string, number>();
  if (!Array.isArray(rows)) return counts;

  (rows as RawRow[]).forEach((row) => {
    const id = String(row.post_id ?? "");
    if (!id) return;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  });

  return counts;
}

function hasFreshSummaryData(summary: Summary): boolean {
  return (
    summary.likes !== undefined ||
    summary.comments !== undefined ||
    summary.reposts !== undefined ||
    summary.shares !== undefined ||
    summary.saves !== undefined ||
    summary.liked !== undefined ||
    summary.bookmarked !== undefined ||
    summary.reposted !== undefined ||
    summary.shared !== undefined ||
    summary.feedback !== undefined
  );
}

function applySummary(
  summary: Summary,
  userId: string,
  revisions?: LocalInteractionRevisions,
  options: { deferWhilePending?: boolean } = {},
): void {
  if (!summary.postId) return;
  const hasFreshData = hasFreshSummaryData(summary);
  if (isPending(summary.postId, userId)) {
    if (options.deferWhilePending && hasFreshData) {
      deferPendingHydration(summary.postId, userId);
    }
    return;
  }

  const local = readLocalFlags(userId)[summary.postId] ?? {};
  const current = stateOf(summary.postId, userId);
  const currentRevisions = readLocalInteractionRevisions(summary.postId, userId);
  const protectedLike = revisions !== undefined && currentRevisions.like !== revisions.like;
  const protectedRepost = revisions !== undefined && currentRevisions.repost !== revisions.repost;
  const protectedSave = revisions !== undefined && currentRevisions.save !== revisions.save;

  patchCache(summary.postId, userId, {
    likes: protectedLike ? current.likes : summary.likes ?? current.likes,
    comments: summary.comments ?? current.comments,
    reposts: protectedRepost ? current.reposts : summary.reposts ?? current.reposts,
    shares: summary.shares ?? current.shares,
    saves: protectedSave ? current.saves : summary.saves ?? current.saves,
    liked: protectedLike ? current.liked : summary.liked ?? current.liked,
    bookmarked: protectedSave
      ? current.bookmarked
      : summary.bookmarked ?? local.bookmarked ?? current.bookmarked,
    reposted: protectedRepost
      ? current.reposted
      : summary.reposted ?? local.reposted ?? current.reposted,
    shared: summary.shared ?? local.shared ?? current.shared,
    feedback:
      summary.feedback !== undefined ? summary.feedback : current.feedback,
    hydrated: current.hydrated || hasFreshData,
  });
}

export async function hydratePostRows(
  posts: Post[],
  userId: string,
  deps: {
    fetchSummaries?: typeof fetchSummaries;
  } = {},
): Promise<Post[]> {
  if (!supabaseConfigured || !userId || posts.length === 0) return posts;

  const ids = Array.from(new Set(posts.map((post) => post.id).filter(Boolean)));
  const pendingPostIds = new Set(ids.filter((id) => isPending(id, userId)));
  ids.forEach((id) => markDirectHydration(id, userId));

  try {
    let summaries: Map<string, Summary> | null;
    if (deps.fetchSummaries) {
      // Test seam: custom fetchers keep their own independent request path.
      const revisions = captureLocalInteractionRevisions(ids, userId);
      summaries = await deps.fetchSummaries(ids, userId);
      summaries?.forEach((summary) =>
        applyBatchSummary(summary, userId, revisions),
      );
    } else {
      summaries = await requestHydrationSummaries(ids, userId, {
        trailInFlight: false,
      });
    }
    if (!summaries) return posts;

    // جلب ملخصات التفاعل لمنشور حُسم للتوّ (بعد حدث Realtime أو إعادة نشر مستخدم)
    // لا يستبدل ما يكتبه المستخدم بنفسه في اللحظة نفسها: نُبقي الحقول المحلية
    // المعلّقة (likes/reposts/saves/liked/bookmarked/reposted/عددها) من كتابته
    // الجارية، ونكتبها في مخزن التفاعلات فلا يعيد decoratePost اللاحق قيمة
    // الخادم القديمة فوقها.
    const local = readLocalFlags(userId);
    pendingPostIds.forEach((postId) => {
      const cached = readCache(postId, userId);
      if (!cached) return;
      const localState = local[postId] ?? {};
      patchCache(postId, userId, {
        likes: localState.likes ?? cached.likes,
        reposts: localState.reposts ?? cached.reposts,
        saves: localState.saves ?? cached.saves,
        liked: localState.liked ?? cached.liked,
        bookmarked: localState.bookmarked ?? cached.bookmarked,
        reposted: localState.reposted ?? cached.reposted,
      });
    });

    return posts.map((post) => {
      const decoration = decoratePost(post, userId);
      const summary = summaries.get(post.id);
      const decorated: Post = {
        ...decoration,
        feedback_by_me:
          summary?.feedback !== undefined
            ? summary.feedback
            : decoration.feedback_by_me ?? null,
      };

      if (!pendingPostIds.has(post.id)) return decorated;
      const fresh = readCache(post.id, userId);
      if (!fresh) return decorated;
      const localState = local[post.id] ?? {};
      const keep = <T>(localValue: T | undefined, freshValue: T): T =>
        localValue !== undefined ? localValue : freshValue;
      return {
        ...decorated,
        likes_count: keep(localState.likes, decorated.likes_count ?? 0),
        reposts_count: keep(localState.reposts, decorated.reposts_count ?? 0),
        saves_count: keep(localState.saves, decorated.saves_count ?? 0),
        liked_by_me: keep(localState.liked, decorated.liked_by_me ?? false),
        saved_by_me: keep(localState.bookmarked, decorated.saved_by_me ?? false),
        reposted_by_me: keep(localState.reposted, decorated.reposted_by_me ?? false),
      };
    });
  } catch (error) {
    console.warn("[interactions] post hydration failed:", error);
    return posts;
  }
}

export async function hydratePosts(
  posts: Post[],
  userId: string,
  options: { force?: boolean } = {},
): Promise<void> {
  if (!supabaseConfigured || !userId || posts.length === 0) return;

  const ids = posts
    .map((post) => post.id)
    .filter((id) => options.force || isDirectHydrationStale(id, userId));

  if (ids.length === 0) return;

  ids.forEach((id) => markDirectHydration(id, userId));

  try {
    await requestHydrationSummaries(ids, userId, {
      trailInFlight: options.force === true,
    });
  } catch (error) {
    console.warn("[interactions] post hydration failed:", error);
  }
}

const HYDRATION_BATCH_WINDOW_MS = 25;

interface PendingHydrationBatch {
  ids: Set<string>;
  revisions: Map<string, LocalInteractionRevisions>;
  promise: Promise<Map<string, Summary> | null>;
  resolve: (summaries: Map<string, Summary> | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface HydrationFlight {
  token: symbol;
  promise: Promise<Map<string, Summary> | null>;
}

interface TrailingHydrationBatch {
  ids: Set<string>;
  revisions: Map<string, LocalInteractionRevisions>;
  promise: Promise<Map<string, Summary> | null>;
  resolve: (summaries: Map<string, Summary> | null) => void;
}

interface UserHydrationState {
  pending: PendingHydrationBatch | null;
  inFlight: Map<string, HydrationFlight>;
  trailing: TrailingHydrationBatch | null;
}

const hydrationStates = new Map<string, UserHydrationState>();
const deferredPendingHydrations = new Map<string, Set<string>>();
let deferredListenerRegistered = false;

function flushDeferredPendingHydrations(): void {
  if (deferredPendingHydrations.size === 0) return;

  const ready: Array<{ userId: string; ids: string[] }> = [];
  for (const [userId, postIds] of Array.from(deferredPendingHydrations)) {
    const ids: string[] = [];
    for (const postId of postIds) {
      if (isPending(postId, userId)) continue;
      postIds.delete(postId);
      ids.push(postId);
    }
    if (postIds.size === 0) deferredPendingHydrations.delete(userId);
    if (ids.length > 0) ready.push({ userId, ids });
  }

  ready.forEach(({ userId, ids }) => {
    void requestHydrationSummaries(ids, userId, { trailInFlight: true });
  });
}

function deferPendingHydration(postId: string, userId: string): void {
  let postIds = deferredPendingHydrations.get(userId);
  if (!postIds) {
    postIds = new Set();
    deferredPendingHydrations.set(userId, postIds);
  }
  postIds.add(postId);
  if (!deferredListenerRegistered) {
    deferredListenerRegistered = true;
    subscribe(flushDeferredPendingHydrations);
  }
}

function getUserHydrationState(userId: string): UserHydrationState {
  let state = hydrationStates.get(userId);
  if (!state) {
    state = { pending: null, inFlight: new Map(), trailing: null };
    hydrationStates.set(userId, state);
  }
  return state;
}

function removeIdleHydrationState(
  userId: string,
  state: UserHydrationState,
): void {
  if (
    state.pending === null &&
    state.trailing === null &&
    state.inFlight.size === 0 &&
    hydrationStates.get(userId) === state
  ) {
    hydrationStates.delete(userId);
  }
}

function applyBatchSummary(
  summary: Summary,
  userId: string,
  revisions?: Map<string, LocalInteractionRevisions>,
  options: { deferWhilePending?: boolean } = {},
): void {
  try {
    const snapshot = revisions?.get(summary.postId);
    applySummary(summary, userId, snapshot, options);
  } catch (error) {
    console.warn("[interactions] post hydration apply failed:", error);
  }
}

async function runHydrationFetch(
  userId: string,
  ids: string[],
  revisions: Map<string, LocalInteractionRevisions>,
): Promise<Map<string, Summary> | null> {
  try {
    const summaries = await fetchSummaries(ids, userId);
    summaries?.forEach((summary) => {
      applyBatchSummary(summary, userId, revisions, {
        deferWhilePending: true,
      });
    });
    return summaries ?? null;
  } catch (error) {
    console.warn("[interactions] post hydration failed:", error);
    return null;
  }
}

function flushTrailingIfReady(
  userId: string,
  state: UserHydrationState,
): void {
  const trailing = state.trailing;
  if (!trailing || trailing.ids.size === 0) return;

  for (const id of trailing.ids) {
    if (state.inFlight.has(id)) return;
  }

  state.trailing = null;
  const ids = Array.from(trailing.ids);
  const token = Symbol(`hydration-trailing:${userId}`);
  const flight: HydrationFlight = { token, promise: trailing.promise };
  ids.forEach((id) => {
    state.inFlight.set(id, flight);
  });

  void (async () => {
    const summaries = await runHydrationFetch(userId, ids, trailing.revisions);
    ids.forEach((id) => {
      if (state.inFlight.get(id) === flight) {
        state.inFlight.delete(id);
      }
    });
    trailing.resolve(summaries);
    flushTrailingIfReady(userId, state);
    removeIdleHydrationState(userId, state);
  })();
}

async function dispatchHydrationBatch(
  userId: string,
  batch: PendingHydrationBatch,
): Promise<void> {
  clearTimeout(batch.timer);
  const state = hydrationStates.get(userId);
  if (!state || state.pending !== batch) {
    batch.resolve(null);
    return;
  }

  state.pending = null;
  const ids = Array.from(batch.ids);
  if (ids.length === 0) {
    batch.resolve(null);
    removeIdleHydrationState(userId, state);
    return;
  }

  const token = Symbol(`hydration-flight:${userId}`);
  const flight: HydrationFlight = { token, promise: batch.promise };
  ids.forEach((id) => {
    state.inFlight.set(id, flight);
  });

  let summaries: Map<string, Summary> | null = null;
  try {
    summaries = await runHydrationFetch(userId, ids, batch.revisions);
  } finally {
    ids.forEach((id) => {
      if (state.inFlight.get(id) === flight) {
        state.inFlight.delete(id);
      }
    });
    batch.resolve(summaries);
    flushTrailingIfReady(userId, state);
    removeIdleHydrationState(userId, state);
  }
}

function addRevisions(
  target: Map<string, LocalInteractionRevisions>,
  id: string,
  revisions: Map<string, LocalInteractionRevisions>,
): void {
  if (target.has(id)) return;
  const snapshot = revisions.get(id);
  if (snapshot) target.set(id, snapshot);
}

async function requestHydrationSummaries(
  rawIds: string[],
  userId: string,
  options: { trailInFlight: boolean },
): Promise<Map<string, Summary> | null> {
  if (!supabaseConfigured || !userId || rawIds.length === 0) return null;

  const ids = Array.from(new Set(rawIds)).filter(Boolean);
  if (ids.length === 0) return null;

  const state = getUserHydrationState(userId);
  const revisions = captureLocalInteractionRevisions(ids, userId);
  const waits = new Set<Promise<Map<string, Summary> | null>>();
  const newIds: string[] = [];
  const trailingIds: string[] = [];

  ids.forEach((id) => {
    const flight = state.inFlight.get(id);
    if (flight) {
      if (options.trailInFlight) {
        trailingIds.push(id);
      } else {
        waits.add(flight.promise);
      }
      return;
    }
    if (state.trailing?.ids.has(id)) {
      addRevisions(state.trailing.revisions, id, revisions);
      waits.add(state.trailing.promise);
      return;
    }
    if (state.pending?.ids.has(id)) {
      waits.add(state.pending.promise);
      return;
    }
    newIds.push(id);
  });

  if (trailingIds.length > 0) {
    let trailing = state.trailing;
    if (!trailing) {
      let resolveTrailing: (summaries: Map<string, Summary> | null) => void =
        () => {};
      const promise = new Promise<Map<string, Summary> | null>((resolve) => {
        resolveTrailing = resolve;
      });
      trailing = {
        ids: new Set(),
        revisions: new Map(),
        promise,
        resolve: resolveTrailing,
      };
      state.trailing = trailing;
    }
    trailingIds.forEach((id) => {
      trailing!.ids.add(id);
      addRevisions(trailing!.revisions, id, revisions);
    });
    waits.add(trailing.promise);
  }

  if (newIds.length > 0) {
    let batch = state.pending;
    if (!batch) {
      let resolveBatch: (summaries: Map<string, Summary> | null) => void =
        () => {};
      const promise = new Promise<Map<string, Summary> | null>((resolve) => {
        resolveBatch = resolve;
      });
      const created: PendingHydrationBatch = {
        ids: new Set(),
        revisions: new Map(),
        promise,
        resolve: resolveBatch,
        timer: setTimeout(() => {
          void dispatchHydrationBatch(userId, created);
        }, HYDRATION_BATCH_WINDOW_MS),
      };
      state.pending = created;
      batch = created;
    }

    newIds.forEach((id) => {
      batch!.ids.add(id);
      addRevisions(batch!.revisions, id, revisions);
    });
    waits.add(batch.promise);
  }

  flushTrailingIfReady(userId, state);

  if (waits.size === 0) return null;
  const results = await Promise.all(Array.from(waits));
  const combined = new Map<string, Summary>();
  results.forEach((summaries) => {
    summaries?.forEach((summary, postId) => {
      combined.set(postId, summary);
    });
  });
  return combined.size > 0 ? combined : null;
}

export async function hydratePostIds(
  postIds: string[],
  userId: string,
  options: {
    force?: boolean;
    fetchSummaries?: typeof fetchSummaries;
  } = {},
): Promise<void> {
  if (!supabaseConfigured || !userId || postIds.length === 0) return;

  const ids = Array.from(new Set(postIds)).filter(Boolean);
  if (ids.length === 0) return;

  if (options.fetchSummaries) {
    const revisions = captureLocalInteractionRevisions(ids, userId);

    try {
      const summaries = await options.fetchSummaries(ids, userId);
      summaries?.forEach((summary) =>
        applyBatchSummary(summary, userId, revisions),
      );
    } catch (error) {
      console.warn("[interactions] post hydration failed:", error);
    }
    return;
  }

  await requestHydrationSummaries(ids, userId, {
    trailInFlight: true,
  });
}

export async function decoratePosts(
  rows: RawRow[],
  userId: string,
): Promise<Post[]> {
  if (!rows || rows.length === 0) return [];

  const authorIds = Array.from(
    new Set(rows.map((row) => String(row.user_id ?? "")).filter(Boolean)),
  );

  const reposterIds = Array.from(
    new Set(rows.map((row) => String(row.reposter_id ?? "")).filter(Boolean)),
  );

  const profileIds = Array.from(new Set([...authorIds, ...reposterIds]));
  let profiles: Profile[] = [];

  if (supabaseConfigured && profileIds.length > 0) {
    const { data } = await supabase
      .from("profiles")
      .select("id,username,full_name,display_name,avatar_url,bio,is_verified")
      .in("id", profileIds);

    profiles = (data ?? []) as Profile[];
  }

  const byId = new Map(profiles.map((profile) => [profile.id, profile]));

  const posts: Post[] = rows.map((row) => ({
    id: String(row.id),
    user_id: String(row.user_id ?? ""),
    content: String(row.content ?? ""),
    post_metadata: normalizePostMetadata(row.post_metadata),
    media_url: optionalString(row.media_url) ?? null,
    media_urls: optionalStringArray(row.media_urls),
    type: row.type === "photo" || row.type === "reel" ? row.type : "text",
    destination: row.destination === "reels" ? "reels" : "feed",
    visibility: row.visibility === "private" ? "private" : "public",
    hide_likes: row.hide_likes === true,
    hide_comments: row.hide_comments === true,
    comment_privacy: row.comment_privacy === "followers" || row.comment_privacy === "custom"
      ? row.comment_privacy
      : "public",
    created_at: String(row.created_at ?? new Date().toISOString()),
    author: byId.get(String(row.user_id ?? "")) ?? null,
    likes_count: optionalNumber(row.likes_count),
    comments_count: optionalNumber(row.comments_count),
    reposts_count: optionalNumber(row.reposts_count),
    shares_count: optionalNumber(row.shares_count),
    reposted_at: optionalString(row.reposted_at) ?? null,
    repost_attribution: row.reposter_id
      ? (byId.get(String(row.reposter_id)) ?? null)
      : null,
    comments_disabled: row.comments_disabled === true,
    audio_url: optionalString(row.audio_url) ?? null,
    audio_title: optionalString(row.audio_title) ?? null,
  }));

  await hydratePosts(posts, userId);
  return posts.map((post) => decoratePost(post, userId));
}

export function decoratePost(post: Post, userId: string): Post {
  const state = readCache(post.id, userId) ?? snapshotFromPost(post, userId);

  return {
    ...post,
    likes_count: state.likes,
    comments_count: state.comments,
    reposts_count: state.reposts,
    shares_count: state.shares,
    saves_count: state.saves,
    liked_by_me: state.liked,
    saved_by_me: state.bookmarked,
    reposted_by_me: state.reposted,
    feedback_by_me:
      state.feedback !== undefined ? state.feedback : post.feedback_by_me,
  };
}

export function syncCommentCount(
  postId: string,
  userId: string,
  count: number,
): void {
  if (!postId) return;

  const normalized = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;

  if (userId && !isPending(postId, userId)) {
    patchCache(postId, userId, {
      comments: normalized,
      hydrated: true,
    });
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("aani:comment-count", { detail: { postId, count: normalized } }),
    );
  }
}

export async function hydrateSavesCount(
  postIds: string[],
  userId: string,
): Promise<void> {
  if (!supabaseConfigured || postIds.length === 0) return;
  const ids = Array.from(new Set(postIds)).filter(Boolean);
  if (ids.length === 0) return;
  const revisions = captureLocalInteractionRevisions(ids, userId);
  try {
    const bookmarkResult = await soft(
      supabase
        .from("bookmarks")
        .select("post_id,user_id")
        .in("post_id", ids)
        .limit(20000),
    );
    if (!querySucceeded(bookmarkResult)) return;
    const bookmarkRows = bookmarkResult.data as RawRow[];
    const savesCounts = new Map<string, number>();
    const seen = new Set<string>();
    bookmarkRows.forEach((row) => {
      const id = String(row.post_id ?? "");
      const key = `${id}:${String(row.user_id ?? "")}`;
      if (!id || seen.has(key)) return;
      seen.add(key);
      savesCounts.set(id, (savesCounts.get(id) ?? 0) + 1);
    });
    ids.forEach((id) => {
      if (isPending(id, userId)) return;
      const currentRevisions = readLocalInteractionRevisions(id, userId);
      const snapshot = revisions.get(id);
      const protectedSave =
        snapshot !== undefined &&
        currentRevisions.save !== snapshot.save;
      patchCache(id, userId, {
        saves: protectedSave
          ? readCache(id, userId)?.saves ?? 0
          : savesCounts.get(id) ?? 0,
        hydrated: true,
      });
    });
  } catch (error) {
    console.warn("[interactions] saves hydration failed:", error);
  }
}
