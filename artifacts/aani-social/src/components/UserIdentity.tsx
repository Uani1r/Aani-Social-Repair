import type { ReactNode } from 'react';
import { cleanUsername } from '@/lib/types';
import VerifiedBadge from '@/components/VerifiedBadge';

interface UserIdentityProps {
  name: ReactNode;
  username?: ReactNode;
  /**
   * حالة التوثيق من `profiles.is_verified` فقط (true = شارة).
   * تُترك غير معرّفة حيث لا يصل الحقل، فلا تُعرض شارة غير مستحقة.
   */
  verified?: boolean;
  className?: string;
  nameClassName?: string;
  usernameClassName?: string;
}

export default function UserIdentity({
  name,
  username,
  verified = false,
  className = '',
  nameClassName = 'text-sm font-bold text-white',
  usernameClassName = 'text-xs text-zinc-400',
}: UserIdentityProps) {
  const visibleUsername = typeof username === 'string' ? cleanUsername(username) : username;
  const showBadge = verified === true;

  return (
    <div className={`user-identity-meta ${className}`} dir="rtl">
      <div className={`min-w-0 truncate text-right leading-tight ${nameClassName}`}>
        <span className="inline-flex max-w-full items-center gap-1 align-middle">
          <span className="min-w-0 truncate">{name}</span>
          {showBadge && <VerifiedBadge />}
        </span>
      </div>
      {visibleUsername && (
        <div className={`min-w-0 truncate text-right leading-tight ${usernameClassName}`} dir="ltr">
          {visibleUsername}
        </div>
      )}
    </div>
  );
}
