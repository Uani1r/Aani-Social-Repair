/**
 * هوية الحساب في شاشات التعطيل: الصورة الدائرية (118px بإطار أبيض)، الاسم،
 * والمعرّف — كلها من ملف الجلسة الحقيقي (`profile`) لا من بيانات تجريبية.
 *
 * الصورة تمر عبر `useMediaUrl` (bucket خاص ← رابط موقّع)، وعند غيابها تُعرض
 * الأيقونة الافتراضية نفسها المستخدمة في بقية التطبيق.
 */

import { useEffect, useState } from 'react';

import DefaultAvatar from '@/components/DefaultAvatar';
import FitSingleLineName from '@/components/FitSingleLineName';
import { useMediaUrl } from '@/lib/mediaAccess';
import type { Profile } from '@/lib/types';

export function SuspensionAvatar({ profile }: { profile?: Profile | null }) {
  const avatarUrl = useMediaUrl(profile?.avatar_url);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [profile?.avatar_url]);
  return (
    <div className="aani-susp__avatar" aria-hidden="true">
      {avatarUrl && !failed ? (
        <img src={avatarUrl} alt="" onError={() => setFailed(true)} />
      ) : (
        <DefaultAvatar gender={profile?.gender} className="aani-susp__avatar-fallback" />
      )}
    </div>
  );
}

export default function SuspensionIdentity({
  profile,
  userId,
}: {
  profile?: Profile | null;
  userId: string;
}) {
  const name = profile?.full_name?.trim() || profile?.username?.trim() || 'حسابك';
  const handle = profile?.username?.trim() ? `@${profile.username.trim()}` : `#${userId.slice(0, 8)}`;

  return (
    <>
      <SuspensionAvatar profile={profile} />
      <div className="aani-susp__username" data-testid="suspension-account-name">
        <FitSingleLineName
          text={name}
          className="min-w-0 max-w-full"
        >
          {name}
        </FitSingleLineName>
      </div>
      <div className="aani-susp__handle" data-testid="suspension-account-handle" dir="ltr">
        <FitSingleLineName
          text={handle}
          dir="ltr"
          className="min-w-0 max-w-full"
        >
          {handle}
        </FitSingleLineName>
      </div>
    </>
  );
}
