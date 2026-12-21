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
 * الإدخال، فيمكن أن يُرشَّح الصف الجديد). يُولَّد معرّف التعليق قبل الإدخال
 * ويُستعمل نفسه للتحقق من الصف المحفوظ، فلا يُختار أحدث تعليق أو تعليق آخر
 * بنفس النص (مثلاً عند إرسال تعليقين متطابقين بالتزامن).
 */
export async function insertCommentAndVerify(
  payload: CommentInsertPayload,
): Promise<Record<string, unknown>> {
  if (!supabaseConfigured) {
    throw new Error("الاتصال بقاعدة البيانات غير متاح");
  }

  const commentId = crypto.randomUUID();

  const { error: insertError } = await supabase
    .from("comments")
    .insert({ ...payload, id: commentId });

  if (insertError) throw insertError;

  const { data, error: verifyError } = await supabase
    .from("comments")
    .select(SAVED_COMMENT_SELECT)
    .eq("id", commentId)
    .eq("post_id", payload.post_id)
    .eq("user_id", payload.user_id)
    .maybeSingle();

  if (verifyError) throw verifyError;
  if (!data) {
    throw new Error("لم يُعَد صف التعليق بعد الحفظ");
  }

  return data as Record<string, unknown>;
}
