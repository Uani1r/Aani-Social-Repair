import { Eye } from 'lucide-react';

import { formatCount } from '@/lib/types';

/**
 * شارة عدّاد مشاهدات المنشور: أيقونة عين ورقم داخل خلفية سوداء شفافة في
 * الزاوية السفلية اليمنى من صورة المنشور. للعرض فقط ولا تعترض السحب أو النقر.
 */
export default function PostViewBadge({
  count,
  visible = false,
}: {
  count?: number | null;
  /** يظهر العين والعدد معاً فقط عند true؛ وإلا لا يُرسم أي منهما. */
  visible?: boolean;
}) {
  if (visible !== true) return null;

  const safeCount = typeof count === 'number' && Number.isFinite(count) && count > 0
    ? Math.floor(count)
    : 0;

  return (
    <span
      data-testid="post-view-badge"
      aria-hidden="true"
      className="pointer-events-none absolute bottom-1.5 right-1.5 z-[2] inline-flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] tabular-nums"
    >
      <Eye size={12} strokeWidth={2.2} aria-hidden="true" />
      <span>{formatCount(safeCount)}</span>
    </span>
  );
}
