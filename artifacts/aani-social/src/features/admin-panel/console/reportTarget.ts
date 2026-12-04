/**
 * زر «عرض العنصر المبلّغ عنه» — اشتقاق الهدف وتسميته وفتحه.
 *
 * لا يُفتح إلا العنصر الأصلي نفسه الذي يتعلّق به البلاغ، بهوية المصدر الأصلية:
 *   * reports        → منشور/ريل عبر content.id (لا يخلط معرّفات القصص أو الحسابات).
 *   * story_reports  → قصة عبر content.id، وصاحبها عبر target.id (عارض القصص يحتاجه).
 *   * user_reports   → حساب عبر target.id.
 *   * comment_reports (غير مُدرج في القائمة الموحّدة بعد) → تعليق عبر postId+commentId.
 *
 * الخصوصية: الهدف يُعدّ متاحاً بالحالة التي استنتجها الخادم (صف موجود، وهدف موثوق،
 * وجمهور القصة مرئي)، ولا يُفتح عند الحجب؛ والفتح نفسه يمرّ بمسارات التطبيق التي
 * تفرض سياسات القراءة، فلا يُمنح المشرف أي صلاحية جديدة بهذا الزر.
 */

import type { AdminReportDetails, AdminReportRow } from './types';

/** حدث واحد يفتح العنصر من الشل: كل المسارات معروفة في مكان واحد. */
export const AANI_OPEN_REPORT_TARGET_EVENT = 'aani:open-report-target';

/** رسالة الحالة حين لم يعد العنصر موجوداً. */
export const REPORT_TARGET_UNAVAILABLE = 'العنصر المبلّغ عنه لم يعد متاحاً';

/** ما يُفتح فعلاً في التطبيق. */
export type ReportTargetKind = 'post' | 'reel' | 'story' | 'account' | 'comment';

export interface ReportTargetItem {
  /** طريقة الفتح (الريل يفتح في عارض الريلز، والفيديو يفتح كمنشور وسائطه). */
  kind: ReportTargetKind;
  /** نوع التسمية (فيديو المنشور يُسمّى «عرض الريل» حسب الطلب). */
  labelKind: ReportTargetKind;
  id: string | null;
  postId: string | null;
  commentId: string | null;
  ownerId: string | null;
  available: boolean;
  unavailableReason: string | null;
}

/** نص الزر بحسب نوع العنصر الأصلي. */
export function reportTargetActionLabel(item: ReportTargetItem | null): string {
  switch (item?.labelKind) {
    case 'post':
      return 'عرض المنشور';
    case 'reel':
      return 'عرض الريل';
    case 'story':
      return 'عرض الستوري';
    case 'account':
      return 'عرض الملف الشخصي';
    case 'comment':
      return 'عرض التعليق';
    default:
      return 'عرض العنصر';
  }
}

const nonEmpty = (value: string | null | undefined): string | null => {
  const text = (value ?? '').trim();
  return text ? text : null;
};

/**
 * اشتقاق العنصر الهدف من تفاصيل البلاغ (أو صفّه إن لم تُقرأ التفاصيل بعد).
 *
 * لا استنتاج هوية من بيانات غير موثوقة: هدف غير موثوق أو محتوى محذوف أو قصة خارج
 * الجمهور ⇒ `available: false` ورسالة واضحة، ولا يُفتح شيء.
 */
export function reportTargetItem(
  details: AdminReportDetails | null,
  row: AdminReportRow | null = null,
): ReportTargetItem {
  const source = (details?.source ?? row?.source ?? '') as string;
  const kind = details?.kind ?? row?.kind;
  const contentId = nonEmpty(details?.content?.id ?? row?.target_content_id ?? null);
  const contentAvailable = details?.content
    ? details.content.available === true
    : row?.content_available === true;
  const accountId = nonEmpty(details?.target?.id ?? row?.target_user_id ?? null);
  const accountAvailable = details?.target
    ? details.target.available === true
    : row?.target_available === true;
  const preview = details?.content?.preview ?? null;

  if (source === 'comment_reports') {
    // تعليق: يحتاج المنشور والتعليق معاً (من الخادم: details.comment، أو صفّه)،
    // ويُفتح على التعليق المحدد لا صفحة المنشور.
    const postId = nonEmpty(details?.comment?.post_id ?? row?.target_post_id ?? null);
    const commentId = nonEmpty(details?.comment?.id ?? row?.target_comment_id ?? null);
    const available = Boolean(postId && commentId) && contentAvailable;
    return {
      kind: 'comment',
      labelKind: 'comment',
      id: commentId,
      postId,
      commentId,
      ownerId: accountId,
      available,
      unavailableReason: available
        ? null
        : (preview?.reason ?? REPORT_TARGET_UNAVAILABLE),
    };
  }

  if (source === 'user_reports') {
    return {
      kind: 'account',
      labelKind: 'account',
      id: accountId,
      postId: null,
      commentId: null,
      ownerId: accountId,
      available: Boolean(accountId) && accountAvailable,
      unavailableReason: REPORT_TARGET_UNAVAILABLE,
    };
  }

  if (source === 'story_reports') {
    // القصة تُفتح بعارض القصص: تحتاج صاحبها، ولا تُفتح خارج جمهورها.
    const audienceVisible = preview ? preview.available === true : true;
    const available = Boolean(contentId) && contentAvailable && accountAvailable && audienceVisible;
    return {
      kind: 'story',
      labelKind: 'story',
      id: contentId,
      postId: null,
      commentId: null,
      ownerId: accountId,
      available,
      unavailableReason: available
        ? null
        : (preview?.reason ?? REPORT_TARGET_UNAVAILABLE),
    };
  }

  // منشور أو ريل: الريل يُفتح في عارض الريلز، وفيديو المنشور يفتح كمنشور بوسائطه.
  const isReel = kind === 'reel' || preview?.type === 'reel' || preview?.destination === 'reels';
  const isVideo = preview?.post_type === 'video' || preview?.media_type === 'video';
  const available = Boolean(contentId) && contentAvailable;

  return {
    kind: isReel ? 'reel' : 'post',
    labelKind: isReel || isVideo ? 'reel' : 'post',
    id: contentId,
    postId: contentId,
    commentId: null,
    ownerId: null,
    available,
    unavailableReason: available ? null : REPORT_TARGET_UNAVAILABLE,
  };
}

/** حمولة الحدث: هوية العنصر وطريقة فتحه فقط (لا بيانات محتوى). */
export interface ReportTargetOpenDetail {
  kind: ReportTargetKind;
  id: string;
  postId: string | null;
  commentId: string | null;
  ownerId: string | null;
}

/** هل يمكن فتح هذا العنصر فعلاً (معرّفات لازمة موجودة)؟ */
export function canOpenReportTarget(item: ReportTargetItem | null): boolean {
  if (!item || !item.available) return false;
  if (!item.id) return false;
  if (item.kind === 'story' && (!item.ownerId || !item.id)) return false;
  if (item.kind === 'comment' && (!item.postId || !item.commentId)) return false;
  return true;
}

/**
 * إطلاق حدث الفتح: الشل وحده يعرف المسارات، فيبقى هذا القسم بلا توجيه محلي.
 *
 * يُعيد false حين لا يكون العنصر متاحاً أو حين لا توجد نافذة (اختبار/SSR)، ولا يفتح
 * شيئاً في هذه الحالة.
 */
export function openReportTarget(
  item: ReportTargetItem | null,
  dispatch: ((event: string, detail: ReportTargetOpenDetail) => void) | null = null,
): boolean {
  if (!canOpenReportTarget(item) || !item) return false;
  const detail: ReportTargetOpenDetail = {
    kind: item.kind,
    id: item.id as string,
    postId: item.postId,
    commentId: item.commentId,
    ownerId: item.ownerId,
  };

  if (dispatch) {
    dispatch(AANI_OPEN_REPORT_TARGET_EVENT, detail);
    return true;
  }
  if (typeof window === 'undefined') return false;
  window.dispatchEvent(new CustomEvent(AANI_OPEN_REPORT_TARGET_EVENT, { detail }));
  return true;
}

/** قراءة حمولة الحدث كما تصل إلى الشل (تحقّق صريح، لا ثقة بالشكل). */
export function parseReportTargetOpenDetail(value: unknown): ReportTargetOpenDetail | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const kind = record.kind;
  if (kind !== 'post' && kind !== 'reel' && kind !== 'story' && kind !== 'account' && kind !== 'comment') {
    return null;
  }
  const id = typeof record.id === 'string' ? record.id.trim() : '';
  if (!id) return null;
  const optional = (key: string): string | null => {
    const raw = record[key];
    return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  };
  const postId = optional('postId');
  const commentId = optional('commentId');
  const ownerId = optional('ownerId');
  if (kind === 'story' && !ownerId) return null;
  if (kind === 'comment' && (!postId || !commentId)) return null;
  return { kind, id, postId, commentId, ownerId };
}
