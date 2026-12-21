import { toast } from "sonner";
import type { Post } from "../types";
import { supabase, supabaseConfigured } from "../supabase";
import { hydratePostIds, normalizeComment } from "./hydration";
import { insertCommentAndVerify } from "./commentInsert";
import { markPending } from "./store";
import type { PostCommentRow, RawRow } from "./types";

export async function createComment(
  post: Post,
  userId: string,
  content: string,
): Promise<PostCommentRow | null> {
  const trimmed = content.trim();
  if (!trimmed) return null;

  if (!supabaseConfigured || !userId) {
    toast.error("لا يمكن نشر التعليق دون الاتصال بقاعدة البيانات");
    return null;
  }

  markPending(post.id, userId, 1);

  try {
    const data = await insertCommentAndVerify({
      post_id: post.id,
      user_id: userId,
      content: trimmed,
    });

    toast.success("تم نشر التعليق");
    return normalizeComment(data as RawRow);
  } catch (error) {
    console.error("[comments] خطأ أثناء نشر التعليق:", error);
    toast.error("تعذر نشر التعليق، حاول مرة أخرى");
    return null;
  } finally {
    markPending(post.id, userId, -1);
    void hydratePostIds([post.id], userId, { force: true });
  }
}

export async function deleteComment(
  post: Post,
  userId: string,
  commentId: string,
): Promise<boolean> {
  if (!supabaseConfigured || !userId) {
    toast.error("لا يمكن حذف التعليق دون الاتصال بقاعدة البيانات");
    return false;
  }

  markPending(post.id, userId, 1);

  try {
    const { data, error } = await supabase
      .from("comments")
      .delete()
      .eq("id", commentId)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();

    if (error || !data) {
      toast.error("تعذر حذف التعليق");
      return false;
    }

    toast.success("تم حذف التعليق");
    return true;
  } catch {
    toast.error("تعذر حذف التعليق");
    return false;
  } finally {
    markPending(post.id, userId, -1);
  }
}
