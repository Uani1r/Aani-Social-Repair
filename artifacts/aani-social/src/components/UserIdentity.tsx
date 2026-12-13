import type { ReactNode } from 'react';
import { cleanUsername } from '@/lib/types';
import {
  IDENTITY_NAME_CLASS,
  IDENTITY_USERNAME_CLASS,
  textDirectionOf,
} from '@/lib/textLayout';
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
  // اتجاه الاسم من الاسم نفسه: عربي ⇒ rtl، لاتيني ⇒ ltr، مختلط ⇒ auto — فلا
  // يُفرض rtl على اسم إنجليزي ولا ينقلب الاسم العربي في بطاقة لاتينية.
  const nameDirection = textDirectionOf(typeof name === 'string' ? name : '');

  return (
    <div className={`user-identity-meta ${className}`}>
      {/* الاسم كاملاً وملتفاً: بلا truncate/ellipsis، والشارة بعده على السطر نفسه
          بلا أن تُضغط أو تُغطّى. اسم المستخدم يبقى سطراً مستقلاً أدناه. */}
      <div
        className={`text-right leading-tight ${nameClassName} ${IDENTITY_NAME_CLASS}`}
        dir={nameDirection}
      >
        <span className="break-words">{name}</span>
        {showBadge && <VerifiedBadge />}
      </div>
      {visibleUsername && (
        <div
          className={`text-right leading-tight ${usernameClassName} ${IDENTITY_USERNAME_CLASS}`}
          dir="ltr"
        >
          {visibleUsername}
        </div>
      )}
    </div>
  );
}
