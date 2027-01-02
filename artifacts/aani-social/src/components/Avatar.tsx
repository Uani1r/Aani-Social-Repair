import { useEffect, useRef, useState } from 'react';

import type { Profile } from '@/lib/types';
import DefaultAvatar from '@/components/DefaultAvatar';
import { forgetMediaFailure, imageKitSignatureState, useMediaUrl } from '@/lib/mediaAccess';
import { reportSignedImageLoadError } from '@/lib/mediaSignDiagnostics';
import { probeMediaFailureOnce } from '@/lib/mediaProbe';
import { useDeferredVisibility } from '@/hooks/useDeferredVisibility';

export default function Avatar({
  profile,
  large = false,
  small = false,
  storyBorder = false,
  isCloseFriends = false,
  extraLarge = false,
  deferUntilVisible = false,
}: {
  profile?: Partial<Profile> | null;
  large?: boolean;
  small?: boolean;
  storyBorder?: boolean;
  isCloseFriends?: boolean;
  extraLarge?: boolean;
  deferUntilVisible?: boolean;
}) {
  const sizeClass = extraLarge ? 'w-16 h-16 text-lg' : large ? 'w-12 h-12 text-base' : small ? 'w-5 h-5 text-[8px]' : 'w-8 h-8 text-xs';
  const borderClass = isCloseFriends || storyBorder
    ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900'
    : '';
  const baseClass = `rounded-full object-cover flex items-center justify-center shrink-0 ${sizeClass} ${borderClass}`;

  if (!deferUntilVisible) {
    return <AvatarImmediate profile={profile} large={large} small={small} storyBorder={storyBorder} isCloseFriends={isCloseFriends} extraLarge={extraLarge} baseClass={baseClass} />;
  }
  return <AvatarDeferred profile={profile} large={large} small={small} storyBorder={storyBorder} isCloseFriends={isCloseFriends} extraLarge={extraLarge} baseClass={baseClass} />;
}

function AvatarImmediate({
  profile,
  baseClass,
}: {
  profile?: Partial<Profile> | null;
  large?: boolean;
  small?: boolean;
  storyBorder?: boolean;
  isCloseFriends?: boolean;
  extraLarge?: boolean;
  baseClass: string;
}) {
  const [retryCount, setRetryCount] = useState(0);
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
          probeMediaFailureOnce(profile?.avatar_url);
          reportSignedImageLoadError(profile?.avatar_url, imageKitSignatureState(profile?.avatar_url));
          if (retryCount === 0) {
            forgetMediaFailure(profile?.avatar_url);
            setRetryCount(value => value + 1);
            return;
          }
          setFailed(true);
        }}
      />
    );
  }
  return (
    <span
      className={`${baseClass} overflow-hidden bg-white`}
      aria-hidden="true"
    >
      <DefaultAvatar gender={profile?.gender} className="h-full w-full" />
    </span>
  );
}

function AvatarDeferred({
  profile,
  baseClass,
}: {
  profile?: Partial<Profile> | null;
  large?: boolean;
  small?: boolean;
  storyBorder?: boolean;
  isCloseFriends?: boolean;
  extraLarge?: boolean;
  baseClass: string;
}) {
  const hostRef = useRef<HTMLSpanElement | null>(null);
  const visible = useDeferredVisibility(hostRef as unknown as { current: HTMLElement | null }, true, profile?.avatar_url);
  if (!visible) {
    return (
      <span ref={hostRef} className={`${baseClass} overflow-hidden bg-white`} aria-hidden="true">
        <DefaultAvatar gender={profile?.gender} className="h-full w-full" />
      </span>
    );
  }
  return <AvatarImmediate profile={profile} baseClass={baseClass} />;
}