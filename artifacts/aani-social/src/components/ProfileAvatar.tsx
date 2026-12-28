import { useEffect, useState } from 'react';

import { SignedImage } from '@/components/SignedMedia';
import DefaultAvatar from '@/components/DefaultAvatar';

type ProfileAvatarProps = {
  src?: string | null;
  alt?: string;
  className?: string;
};

/**
 * صورة حساب موحدة: تُظهر الصورة الحقيقية عند وجودها، والـSVG الموحد
 * عند غيابها أو فشل توقيعها/تحميلها نهائياً (مع إعادة المحاولة مرة واحدة
 * داخل SignedImage).
 */
export default function ProfileAvatar({ src, alt = '', className = '' }: ProfileAvatarProps) {
  const url = typeof src === 'string' ? src.trim() : '';
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) {
    return <DefaultAvatar className={className} />;
  }

  return (
    <SignedImage
      src={url}
      alt={alt}
      className={className}
      onFinalError={() => setFailed(true)}
      onUnavailable={() => setFailed(true)}
    />
  );
}
