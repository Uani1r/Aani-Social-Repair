import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cleanUsername } from '@/lib/types';
import {
  IDENTITY_NAME_CLASS,
  IDENTITY_USERNAME_CLASS,
  NAME_ROW_ATTR,
  NAME_ROW_GAP_PX,
  nameNeedsTrailingBelow,
  textDirectionOf,
} from '@/lib/textLayout';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';

interface UserIdentityProps {
  name: ReactNode;
  /** نص الاسم الخام (للاتجاه والقياس عند اختلافه عن المحتوى). */
  nameText?: string;
  username?: ReactNode;
  /**
   * حالة التوثيق من `profiles.is_verified` فقط (true = شارة).
   * تُترك غير معرّفة حيث لا يصل الحقل، فلا تُعرض شارة غير مستحقة.
   */
  verified?: boolean;
  className?: string;
  nameClassName?: string;
  usernameClassName?: string;
  /** عنصر مجاور للاسم (الوقت/التاريخ) — في السطر نفسه، وينزل أسفله عند الحاجة فقط. */
  trailing?: ReactNode;
  trailingClassName?: string;
}

export default function UserIdentity({
  name,
  nameText,
  username,
  verified = false,
  className = '',
  nameClassName = 'text-sm font-bold text-white',
  usernameClassName = 'text-xs text-zinc-400',
  trailing,
  trailingClassName = '',
}: UserIdentityProps) {
  const visibleUsername = typeof username === 'string' ? cleanUsername(username) : username;
  const showBadge = verified === true;
  // اتجاه الاسم من الاسم نفسه: عربي ⇒ rtl، لاتيني ⇒ ltr، مختلط ⇒ auto — فلا
  // يُفرض rtl على اسم إنجليزي ولا ينقلب الاسم العربي في بطاقة لاتينية.
  const rawText = nameText ?? (typeof name === 'string' ? name : '');
  const nameDirection = textDirectionOf(rawText);

  const rowRef = useRef<HTMLDivElement | null>(null);
  const trailingRef = useRef<HTMLDivElement | null>(null);
  const [rowWidth, setRowWidth] = useState(0);
  const [trailingWidth, setTrailingWidth] = useState(0);
  const [nameMinWidth, setNameMinWidth] = useState(0);

  const measureRow = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    setRowWidth(row.clientWidth);
    setTrailingWidth(trailingRef.current?.offsetWidth ?? 0);
  }, []);

  useEffect(() => {
    measureRow();
    if (typeof ResizeObserver === 'undefined' || !rowRef.current) return undefined;
    const observer = new ResizeObserver(() => measureRow());
    observer.observe(rowRef.current);
    return () => observer.disconnect();
  }, [measureRow, trailing]);

  // التاريخ لا يزاحم الاسم: ينزل سطراً أسفله فقط إن لم يتسع الاسم الكامل في السطر
  // عند الحد الأدنى المقروء (قياس فعلي)، وإلا يبقى بجانبه كما في التصميم الحالي.
  const trailingBelow = trailing
    ? nameNeedsTrailingBelow({ nameMinWidth, rowWidth, trailingWidth, gapPx: NAME_ROW_GAP_PX })
    : false;

  const trailingNode = trailing ? (
    <div
      ref={trailingRef}
      className={`user-identity-trailing ${trailingBelow ? 'user-identity-trailing-below' : 'shrink-0'} ${trailingClassName}`}
      data-trailing-below={trailingBelow ? 'true' : 'false'}
    >
      {trailing}
    </div>
  ) : null;

  return (
    <div className={`user-identity-meta ${className}`}>
      {/* الاسم كاملاً في سطر واحد دائماً: بلا التفاف ولا truncate/ellipsis ولا قصّ،
          وحجم خطه يصغر تلقائياً بقياس فعلي للمحتوى والمساحة. والشارة بعده على
          السطر نفسه بلا أن تُضغط أو تُغطّى. */}
      <div
        ref={rowRef}
        className="user-identity-name-row"
        style={{ columnGap: `${NAME_ROW_GAP_PX}px` }}
        {...{ [NAME_ROW_ATTR]: 'true' }}
      >
        <FitSingleLineName
          text={rawText}
          dir={nameDirection}
          className={`user-identity-name ${IDENTITY_NAME_CLASS}`}
          contentClassName={`text-right ${nameClassName}`}
          onMinWidth={setNameMinWidth}
        >
          <span className="break-words">{name}</span>
          {showBadge && <VerifiedBadge />}
        </FitSingleLineName>
        {trailingBelow ? null : trailingNode}
      </div>
      {trailingBelow ? trailingNode : null}
      {visibleUsername && (
        <FitSingleLineName
          text={typeof visibleUsername === 'string' ? visibleUsername : ''}
          dir="ltr"
          className={`user-identity-username text-right leading-tight ${IDENTITY_USERNAME_CLASS}`}
          contentClassName={`text-right leading-tight ${usernameClassName}`}
        >
          {visibleUsername}
        </FitSingleLineName>
      )}
    </div>
  );
}
