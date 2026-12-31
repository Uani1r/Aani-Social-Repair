import { useState, type ReactNode } from 'react';
import { cleanUsername } from '@/lib/types';
import {
  IDENTITY_BADGE_GAP_PX,
  IDENTITY_NAME_CLASS,
  IDENTITY_USERNAME_CLASS,
  NAME_ROW_ATTR,
  NAME_ROW_GAP_PX,
  textDirectionOf,
  type NameFitMode,
} from '@/lib/textLayout';
import FitSingleLineName from '@/components/FitSingleLineName';
import UsernamePopover from '@/components/UsernamePopover';
import VerifiedBadge from '@/components/VerifiedBadge';

interface UserIdentityProps {
  name: ReactNode;
  /** نص الاسم الخام (للاتجاه والقياس عند اختلافه عن المحتوى). */
  nameText?: string;
  username?: ReactNode;
  /** نص بديل غير تفاعلي يُعرض عند غياب username الحقيقي (لا يُغلَّف بقائمة الحساب). */
  usernameFallback?: ReactNode;
  /** معرّف صاحب الحساب — يربط قائمة الرقم التأسيسي بالحساب الفعلي لا بالاسم. */
  userId?: string | null;
  /** الرقم التأسيسي إن كان متوفراً في العنصر الأب (الصفر قيمة صحيحة). */
  founderNumber?: number | null;
  /** تاريخ إنشاء الحساب (ISO) إن كان متوفراً في العنصر الأب. */
  createdAt?: string | null;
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
  /** مسافة الاسم والشارة؛ الافتراضي ثابت التوثيق الموحّد 4px (مرجع رأس الملف). */
  badgeGapPx?: number;
  /** فتح الملف الشخصي عند الضغط على الاسم وحده (يبقى username مستقلاً بقائمته). */
  onNameActivate?: () => void;
  nameAriaLabel?: string;
}

export default function UserIdentity({
  name,
  nameText,
  username,
  usernameFallback,
  userId,
  founderNumber,
  createdAt,
  verified = false,
  className = '',
  nameClassName = 'text-sm font-bold text-white',
  usernameClassName = 'text-xs text-zinc-400',
  trailing,
  trailingClassName = '',
  badgeGapPx,
  onNameActivate,
  nameAriaLabel,
}: UserIdentityProps) {
  const visibleUsername = typeof username === 'string' ? cleanUsername(username) : username;
  const showBadge = verified === true;
  const badgeGap = typeof badgeGapPx === 'number' && Number.isFinite(badgeGapPx) && badgeGapPx >= 0
    ? badgeGapPx
    : IDENTITY_BADGE_GAP_PX;
  // اتجاه الاسم من الاسم نفسه: عربي ⇒ rtl، لاتيني ⇒ ltr، مختلط ⇒ auto — فلا
  // يُفرض rtl على اسم إنجليزي ولا ينقلب الاسم العربي في بطاقة لاتينية.
  const rawText = nameText ?? (typeof name === 'string' ? name : '');
  const nameDirection = textDirectionOf(rawText);

  // حالة تخطيط الاسم من المكوّن نفسه: سطر واحد بجانب المجاور، أو سطر كامل
  // (يأخذ عرض السطر كاملاً) فينزل العنصر المجاور — التاريخ أو الشارة أو الأزرار —
  // إلى سطر آخر. الاسم لا يلتف على سطرين ولا يُقصّ.
  const [nameFitMode, setNameFitMode] = useState<NameFitMode>('single-line');
  /** الحجم الأساسي لخط الاسم: الشارة المجاورة بمقاسه دائماً (لا تتغيّر مع التصغير). */
  const [nameBaseFontSize, setNameBaseFontSize] = useState<number | null>(null);
  const trailingBelow = Boolean(trailing) && nameFitMode !== 'single-line';
  const nameContent = onNameActivate ? (
    <span
      role="link"
      tabIndex={0}
      aria-label={nameAriaLabel}
      className="cursor-pointer"
      onClick={event => {
        event.stopPropagation();
        onNameActivate();
      }}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        onNameActivate();
      }}
    >
      {name}
    </span>
  ) : name;

  const trailingNode = trailing ? (
    <div
      className={`user-identity-trailing ${trailingBelow ? 'user-identity-trailing-below' : 'shrink-0'} ${trailingClassName}`}
      data-trailing-below={trailingBelow ? 'true' : 'false'}
    >
      {trailing}
    </div>
  ) : null;

  return (
    <div className={`user-identity-meta ${className}`}>
      {/* الاسم كاملاً في سطر واحد دائماً: بلا التفاف ولا سطرين ولا truncate/ellipsis
          ولا قصّ؛ وإن لم يتسع بجانب المجاور أخذ المكوّن السطر كاملاً (flex-basis:
          100%) ونزل المجاور — التاريخ/الشارة/الأزرار — إلى سطر آخر، ثم صغّر الخط
          عند الحاجة. والشارة مجاورة للاسم خارج صندوق التمرير، فلا تغيب مع اسم
          طويل يُمرَّر أفقياً ولا تُضغط ولا تُخفى. */}
      <div
        className="user-identity-name-row"
        style={{ columnGap: `${NAME_ROW_GAP_PX}px` }}
        {...{ [NAME_ROW_ATTR]: 'true' }}
      >
        {showBadge ? (
          <div
            className="user-identity-name-row-badge-inline w-fit max-w-full min-w-0"
            style={{ columnGap: `${badgeGap}px` }}
            {...{ [NAME_ROW_ATTR]: 'true' }}
          >
            <FitSingleLineName
              text={rawText}
              dir={nameDirection}
              className={`user-identity-name ${IDENTITY_NAME_CLASS}`}
              contentClassName={`text-right ${nameClassName}`}
              onFitModeChange={setNameFitMode}
              onBaseFontSize={setNameBaseFontSize}
              keepBadgeInline={showBadge}
            >
              {nameContent}
            </FitSingleLineName>
            {showBadge ? (
              <span
                className="user-identity-badge"
                style={nameBaseFontSize ? { /* font-scale: off — الحجم الأساسي مشتق من الخط المحسوم المحجَّم مسبقاً */ fontSize: `${nameBaseFontSize}px` } : undefined}
              >
                <VerifiedBadge />
              </span>
            ) : null}
          </div>
        ) : (
          <FitSingleLineName
            text={rawText}
            dir={nameDirection}
            className={`user-identity-name ${IDENTITY_NAME_CLASS}`}
            contentClassName={`text-right ${nameClassName}`}
            onFitModeChange={setNameFitMode}
            onBaseFontSize={setNameBaseFontSize}
          >
            {nameContent}
          </FitSingleLineName>
        )}
        {trailingNode}
      </div>
      {visibleUsername && (
        <FitSingleLineName
          text={typeof visibleUsername === 'string' ? visibleUsername : ''}
          dir="ltr"
          className={`user-identity-username text-right leading-tight ${IDENTITY_USERNAME_CLASS}`}
          contentClassName={`text-right leading-tight ${usernameClassName}`}
        >
          {userId && typeof visibleUsername === 'string' ? (
            <UsernamePopover
              userId={userId}
              username={visibleUsername}
              founderNumber={founderNumber}
              createdAt={createdAt}
            >
              {visibleUsername}
            </UsernamePopover>
          ) : (
            visibleUsername
          )}
        </FitSingleLineName>
      )}
      {!visibleUsername && usernameFallback ? (
        <FitSingleLineName
          text={typeof usernameFallback === 'string' ? usernameFallback : ''}
          dir="auto"
          className={`user-identity-username text-right leading-tight ${IDENTITY_USERNAME_CLASS}`}
          contentClassName={`text-right leading-tight ${usernameClassName}`}
        >
          {usernameFallback}
        </FitSingleLineName>
      ) : null}
    </div>
  );
}
