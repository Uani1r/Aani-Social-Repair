import { useEffect, useRef, useState } from 'react';

import { SignedImage } from '@/components/SignedMedia';
import DefaultAvatar from '@/components/DefaultAvatar';
import { useDeferredVisibility } from '@/hooks/useDeferredVisibility';

type ProfileAvatarProps = {
  src?: string | null;
  alt?: string;
  className?: string;
  deferUntilVisible?: boolean;
};

export default function ProfileAvatar({ src, alt = '', className = '', deferUntilVisible = false }: ProfileAvatarProps) {
  const url = typeof src === 'string' ? src.trim() : '';
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const hostRef = useRef<HTMLSpanElement | null>(null);
  const visible = useDeferredVisibility(hostRef as unknown as { current: HTMLElement | null }, deferUntilVisible, url);

  if (!url || failed) {
    return <DefaultAvatar className={className} />;
  }

  if (deferUntilVisible && !visible) {
    return (
      <span ref={hostRef}>
        <DefaultAvatar className={className} />
      </span>
    );
  }

  return (
    <SignedImage
      src={url}
      alt={alt}
      className={className}
      deferUntilVisible={deferUntilVisible}
      onFinalError={() => setFailed(true)}
      onUnavailable={() => setFailed(true)}
    />
  );
}