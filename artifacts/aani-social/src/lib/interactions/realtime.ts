import { useEffect } from "react";
import type {
  RealtimeChannel,
  RealtimePostgresChangesPayload,
} from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "../supabase";
import { registerRealtimeReconnect } from "../realtimeReconnect";
import { hydratePostIds, hydrateSavesCount } from "./hydration";
import { patchCache } from "./store";
import type { InteractionSnapshot, RawRow } from "./types";

const REBUILD_COOLDOWN_MS = 5000;

function buildChannel(
  userId: string,
  onBroken: () => void,
): { channel: RealtimeChannel; dispose: () => void } {
  const handleChange = (
    payload: RealtimePostgresChangesPayload<RawRow>,
    table: string,
  ) => {
    const record = (payload.new ?? payload.old ?? {}) as RawRow;
    const postId = String(
      table === "posts" ? record.id ?? "" : record.post_id ?? "",
    );

    if (!postId) return;

    if (table === "posts") {
      const counts: Partial<Pick<InteractionSnapshot, "likes" | "comments" | "reposts" | "shares">> = {};
      if (typeof record.likes_count === "number") counts.likes = record.likes_count;
      if (typeof record.comments_count === "number") counts.comments = record.comments_count;
      if (typeof record.reposts_count === "number") counts.reposts = record.reposts_count;
      if (typeof record.shares_count === "number") counts.shares = record.shares_count;
      patchCache(postId, userId, counts);
    }

    const isRepostEvent = table === "reposts";
    if (isRepostEvent) {
      // حدث Realtime من جدول reposts (نشر شخص آخر أو إلغاء إعادة نشر) لا يعيد جلب
      // قائمة الرئيسية أو الريلز ولا يستبدل ترتيبها، ولا يغيّر الريل الحالي أو موضع
      // التمرير: لا يُطلق refresh ولا جلباً للقائمة. عدّاد إعادات النشر للمنشور
      // المتأثر يُحدَّث من ملخصات التفاعل (hydratePostIds) للمنشور وحده، أو من
      // العدد الذي يحمله الحدث (reposts_count) إن وُجد. والتحديث الكامل للقائمة يقع
      // بالحدث الخاص بنشر المستخدم نفسه (aani:post-created) أو بالتحديث اليدوي.
      if (typeof record.reposts_count === "number") {
        patchCache(postId, userId, {
          reposts: Math.max(0, Math.trunc(record.reposts_count)),
        });
      } else {
        void hydratePostIds([postId], userId, { force: true });
      }
    }

    if (table === "bookmarks") {
      void hydrateSavesCount([postId], userId);
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("aani:saved-posts-changed", {
            detail: { userId, postId },
          }),
        );
      }
    }
  };

  let channel: RealtimeChannel = supabase.channel(`aani-interactions-${userId}`);

  // post_feedback وpost_shares أُزيلتا من الاشتراك لتوفير اتصالات Realtime المجانية:
  // عدّاداتهما تصلك عبر تحديثات جدول posts نفسه، والتغذية الراجعة الخاصة
  // بالمستخدم ومؤشر "شاركتُ" لا يحتاجان تحديثاً حياً لحظياً.
  // saved_posts هو جدول قديم اختياري؛ bookmarks هو المرجع القانوني.
  (["posts", "likes", "comments", "reposts", "bookmarks"] as const).forEach(
    (table) => {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        (payload) =>
          handleChange(
            payload as RealtimePostgresChangesPayload<RawRow>,
            table,
          ),
      );
    },
  );

  channel.subscribe((status) => {
    // نتجاهل الخطأ صامتاً (بلا نافذة خطأ) ونعيد بناء القناة تلقائياً.
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      onBroken();
    }
  });

  return {
    channel,
    dispose: () => {
      void supabase.removeChannel(channel);
    },
  };
}

export function useInteractionRealtime(
  userId: string | null | undefined,
): void {
  useEffect(() => {
    if (!supabaseConfigured || !userId) return;

    let disposed = false;
    let lastRebuildAt = 0;
    let current = buildChannel(userId, () => rebuildChannel());

    // إعادة بناء القناة فقط عندما تكون مقطوعة فعلاً (بعد تجميد المتصفح مثلاً)
    const rebuildChannel = () => {
      if (disposed) return;
      const { channel } = current;
      // ChannelState يحمل قيم realtime-js الفعلية (joined/joining) لا أسماء
      // حالات الإشتراك (SUBSCRIBED). التوسيع إلى string يجعل المقارنة صريحة.
      const channelState: string = channel.state;
      if (channelState === 'joined' || channelState === 'joining') return;
      const now = Date.now();
      if (now - lastRebuildAt < REBUILD_COOLDOWN_MS) return;
      lastRebuildAt = now;

      current.dispose();
      current = buildChannel(userId, () => rebuildChannel());
    };

    // عند العودة للتطبيق (visibilitychange) أو عودة الشبكة (online)
    const offReconnect = registerRealtimeReconnect(() => rebuildChannel());

    return () => {
      disposed = true;
      offReconnect();
      current.dispose();
    };
  }, [userId]);
}
