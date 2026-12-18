import { useEffect, useState } from 'react';

import type { Profile } from '@/lib/types';
import DefaultAvatar from '@/components/DefaultAvatar';
import { forgetMediaFailure, imageKitSignatureState, useMediaUrl } from '@/lib/mediaAccess';
import { reportSignedImageLoadError } from '@/lib/mediaSignDiagnostics';
import { probeMediaFailureOnce } from '@/lib/mediaProbe';

export default function Avatar({ profile, large = false, small = false, storyBorder = false, isCloseFriends = false, extraLarge = false }: { profile?: Partial<Profile> | null; large?: boolean; small?: boolean; storyBorder?: boolean; isCloseFriends?: boolean; extraLarge?: boolean }) {
  const sizeClass = extraLarge ? 'w-16 h-16 text-lg' : large ? 'w-12 h-12 text-base' : small ? 'w-5 h-5 text-[8px]' : 'w-8 h-8 text-xs';
  const borderClass = isCloseFriends || storyBorder
    ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900'
    : '';
  const baseClass = `rounded-full object-cover flex items-center justify-center shrink-0 ${sizeClass} ${borderClass}`;
  // صورة الملف قد تكون في bucket خاص: تُحوَّل إلى رابط موقّع، ويبقى الرابط
  // الأصلي معروضاً حتى يصل الموقّع (أو إن كان خارجياً بلا تغيير).
  const [retryCount, setRetryCount] = useState(0);
  // فشل تحميل الصورة في Android (شبكة عابرة أو رابط انتهى) لا يُظهر أيقونة
  // صورة مكسورة: يُعاد الطلب مرة واحدة، ثم تُعرض الأيقونة الافتراضية.
  const [failed, setFailed] = useState(false);
  const avatarUrl = useMediaUrl(profile?.avatar_url, retryCount);

  useEffect(() => {
    setFailed(false);
    setRetryCount(0);
  }, [profile?.avatar_url]);

  if (avatarUrl && !failed) {
    return (
      <img
        className={baseClass}
        src={avatarUrl}
        alt=""
        onError={() => {
          // تشخيص آمن لصورة حساب آخر: التصنيف والحالة والنوع فقط، بلا رابط.
          probeMediaFailureOnce(profile?.avatar_url);
          // فشل عنصر <img> الفعلي: يُبلَّغ عنه في Debug وحده (لا الفحص المستقل).
          reportSignedImageLoadError(profile?.avatar_url, imageKitSignatureState(profile?.avatar_url));
          if (retryCount === 0) {
            // رابط موقّع فشل تحميله: يُمسح من الذاكرة ويُطلب رابط جديد مرة واحدة.
            forgetMediaFailure(profile?.avatar_url);
            setRetryCount(value => value + 1);
            return;
          }
          setFailed(true);
        }}
      />
    );
  }
  // معيار الأيقونة الافتراضية: دائرة بيضاء وشخصية سوداء هندسية
  // تحدد صورتها من جنس الملف (ذكر افتراضياً عند غياب الجنس)
  return (
    <span
      className={`${baseClass} overflow-hidden bg-white`}
      aria-hidden="true"
    >
      <DefaultAvatar gender={profile?.gender} className="h-full w-full" />
    </span>
  );
}
