import { supabase, supabaseConfigured } from "../supabase";

export type CommentInsertPayload = {
  post_id: string;
  user_id: string;
  content: string;
  parent_id?: string | null;
  image_url?: string | null;
};

const SAVED_COMMENT_SELECT =
  "id, post_id, user_id, parent_id, content, image_url, created_at";

/**
 * يحفظ التعليق ثم يتحقق من حفظه فعلياً في استعلام منفصل.
 *
 * INSERT لا يعتمد على RETURNING (الذي يخضع لسياسة قراءة التعليقات أثناء
 * الإدخال، فيمكن أن يُرشَّح الصف الجديد)، ثم يُقرأ الصف في استعلام تالٍ
 * ليتحقق أن الحفظ تم فعلاً قبل إعلان النجاح.
 */
export async function insertCommentAndVerify(
  payload: CommentInsertPayload,
): Promise<Record<string, unknown>> {
  if (!supabaseConfigured) {
    throw new Error("الاتصال بقاعدة البيانات غير متاح");
  }

  const { error: insertError } = await supabase
    .from("comments")
    .insert(payload);

  if (insertError) throw insertError;

  const parentId = payload.parent_id ?? null;
  const imageUrl = payload.image_url ?? null;

  let query = supabase
    .from("comments")
    .select(SAVED_COMMENT_SELECT)
    .eq("post_id", payload.post_id)
    .eq("user_id", payload.user_id)
    .eq("content", payload.content);

  query = parentId ? query.eq("parent_id", parentId) : query.is("parent_id", null);
  query = imageUrl ? query.eq("image_url", imageUrl) : query.is("image_url", null);

  const { data, error: verifyError } = await query
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (verifyError) throw verifyError;
  if (!data) {
    throw new Error("لم يُعَد صف التعليق بعد الحفظ");
  }

  return data as Record<string, unknown>;
}
