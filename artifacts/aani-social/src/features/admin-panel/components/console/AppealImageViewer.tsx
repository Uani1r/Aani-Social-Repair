/**
 * عارض صورة مرفق الطعن — نافذة كاملة الشاشة **داخل التطبيق** (لا تبويب جديد).
 *
 * * الصورة تُعرض بحجم كبير مناسب للهاتف: بعرض الشاشة عند 1×، وتُكبَّر إلى 4×
 *   بخطوات، فتُقرأ التفاصيل الصغيرة في لقطة الشاشة.
 * * التكبير/التصغير والتمرير داخل المسرح (`overflow: auto`) يعملان باللمس أيضاً.
 * * الإغلاق: زر «إغلاق الصورة»، وEscape، والنقر خارج الصورة.
 * * الرابط الموقّع يبقى في `src` الصورة وحدها — لا يُعرض نصاً ولا كرابط في الصفحة.
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, X } from 'lucide-react';
import {
  APPEAL_IMAGE_MAX_ZOOM,
  APPEAL_IMAGE_MIN_ZOOM,
  nextAppealImageZoom,
} from '../../console/appealAttachmentDisplay';

export default function AppealImageViewer({
  open,
  src,
  onClose,
}: {
  open: boolean;
  /** رابط موقّع قصير الصلاحية يصل من appealAttachmentSignedUrl وحده. */
  src: string | null;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(APPEAL_IMAGE_MIN_ZOOM);

  // كل فتح يبدأ بحجم يلائم الشاشة، فلا يبقى تكبير الطعن السابق.
  useEffect(() => {
    if (open) setZoom(APPEAL_IMAGE_MIN_ZOOM);
  }, [open, src]);

  useEffect(() => {
    if (!open) return undefined;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open || !src) return null;
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="aani-console-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="عرض الصورة"
      data-testid="appeal-image-viewer"
      data-zoom={zoom}
    >
      <div className="aani-console-viewer__bar">
        <span className="aani-console-viewer__title">عرض الصورة</span>
        <div className="aani-console-viewer__tools">
          <button
            type="button"
            className="aani-console-viewer__tool"
            data-testid="appeal-image-zoom-out"
            aria-label="تصغير الصورة"
            disabled={zoom <= APPEAL_IMAGE_MIN_ZOOM}
            onClick={() => setZoom((current) => nextAppealImageZoom(current, -1))}
          >
            <Minus size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="aani-console-viewer__tool"
            data-testid="appeal-image-zoom-in"
            aria-label="تكبير الصورة"
            disabled={zoom >= APPEAL_IMAGE_MAX_ZOOM}
            onClick={() => setZoom((current) => nextAppealImageZoom(current, 1))}
          >
            <Plus size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="aani-console-viewer__tool"
            data-testid="appeal-image-close"
            aria-label="إغلاق الصورة"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
      {/* النقر على المسرح (خارج الصورة) يغلق العارض. */}
      <div
        className="aani-console-viewer__stage"
        data-testid="appeal-image-stage"
        style={{ touchAction: 'pan-x pan-y' }}
        onClick={onClose}
        role="presentation"
      >
        <img
          className="aani-console-viewer__image"
          data-testid="appeal-image"
          data-zoom={zoom}
          src={src}
          alt="مرفق الطعن"
          style={{ width: `${zoom * 100}%` }}
          onClick={(event) => event.stopPropagation()}
        />
      </div>
    </div>,
    document.body,
  );
}
