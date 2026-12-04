/**
 * مستمع فتح العنصر المبلّغ عنه من لوحة الإدارة.
 *
 * يعيش داخل الراوتر والشل، فيملك مسار التطبيق الحقيقي: المنشور، الريل (عارض
 * الريلز)، الستوري (عارض القصص)، الحساب (صفحة الملف)، والتعليق (منشور + تعليق
 * محدد). لا يفتح شيئاً من نفسه، ولا يعرف لوحة الإدارة: لوحة الإدارة تُطلق حدثاً
 * واحداً فقط، والمسارات كلها هنا.
 *
 * الخصوصية: الفتح يمرّ بالصفحات القائمة التي تفرض سياسات القراءة (منشور خاص،
 * قصة خارج الجمهور، حساب محجوب)، فلا يمنح هذا المستمع أي صلاحية جديدة.
 */

import { useEffect } from 'react';
import { useLocation } from 'wouter';

import {
  AANI_OPEN_REPORT_TARGET_EVENT,
  parseReportTargetOpenDetail,
} from '@/features/admin-panel/console/reportTarget';

export default function ReportTargetOpener({
  onOpenComments,
  onOpenStory,
}: {
  onOpenComments: (postId: string, commentId?: string) => void;
  onOpenStory: (storyId: string, ownerId: string) => void;
}) {
  const [, setLocation] = useLocation();

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = parseReportTargetOpenDetail((event as CustomEvent<unknown>).detail);
      if (!detail) return;

      if (detail.kind === 'post') {
        setLocation(`/post/${encodeURIComponent(detail.id)}`);
        return;
      }
      if (detail.kind === 'reel') {
        setLocation(`/reels?openReel=${encodeURIComponent(detail.id)}`);
        return;
      }
      if (detail.kind === 'account') {
        setLocation(`/profile/${encodeURIComponent(detail.id)}`);
        return;
      }
      if (detail.kind === 'story' && detail.ownerId) {
        onOpenStory(detail.id, detail.ownerId);
        return;
      }
      if (detail.kind === 'comment' && detail.postId && detail.commentId) {
        onOpenComments(detail.postId, detail.commentId);
      }
    };

    window.addEventListener(AANI_OPEN_REPORT_TARGET_EVENT, handleOpen);
    return () => window.removeEventListener(AANI_OPEN_REPORT_TARGET_EVENT, handleOpen);
  }, [onOpenComments, onOpenStory, setLocation]);

  return null;
}
