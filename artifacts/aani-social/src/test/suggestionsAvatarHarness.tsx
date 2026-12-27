/*
 * Test-only harness for the suggestion card avatar path.
 *
 * It mounts the real UserSuggestionCard with the real SignedImage (the Vite
 * test config only skips the SignedMedia stub when
 * AANI_TEST_REAL_SIGNED_MEDIA=1), real Tailwind CSS and the same avatar URL
 * formats the app stores: an ImageKit URL, a Supabase Storage URL, a storage
 * path and no avatar at all. No Supabase project, no ImageKit and no network:
 * the Playwright spec answers the image requests itself.
 */
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter } from 'wouter';

import UserSuggestionCard from '@/components/UserSuggestionCard';
import type { UserSuggestion } from '@/lib/userSuggestions';
import '@/index.css';

const CURRENT_USER_ID = 'a0000000-0000-4000-8000-00000000000a';

const suggestion = (id: string, avatarUrl: string | null): UserSuggestion => ({
  id,
  username: `user_${id}`,
  full_name: `حساب ${id}`,
  display_name: `حساب ${id}`,
  avatar_url: avatarUrl,
  is_verified: false,
  is_private: false,
  follows_me: false,
  mutual_count: 0,
  reason: 'discovery',
  reason_name: 'حساب مقترح لك',
});

const SUGGESTIONS: UserSuggestion[] = [
  // رابط ImageKit بالصيغة التي يخزّنها التطبيق (بلا توقيع مؤقت).
  suggestion('imagekit-user', 'https://ik.imagekit.io/anisocial/aani/u-imagekit/profile/avatar.webp'),
  // رابط تخزين Supabase عام بصيغة الصفوف القديمة.
  suggestion(
    'storage-user',
    'https://auqqqwfjxrxizlmeweka.supabase.co/storage/v1/object/public/aani-media/u-storage/profile/avatar.webp',
  ),
  // مسار تخزين داخلي بلا مضيف.
  suggestion('storage-path-user', 'u-path/profile/avatar.webp'),
  // رابط ImageKit بتوقيع مخزَّن منتهٍ (صيغة الصفوف القديمة قبل حفظ الرابط بلا توقيع).
  suggestion(
    'expired-signature-user',
    `https://ik.imagekit.io/anisocial/aani/u-signed/profile/avatar.webp?ik-t=1700000000&ik-s=${'a'.repeat(40)}`,
  ),
  // بلا صورة: يبقى البديل الحالي (أيقونة المستخدم).
  suggestion('no-avatar-user', null),
  // صورة يفشل تحميلها: يجب أن يبقى البديل الحالي أيضاً.
  suggestion('broken-user', 'https://ik.imagekit.io/anisocial/aani/u-broken/profile/missing.webp'),
];

function Harness() {
  return (
    <main style={{ minHeight: '100vh', padding: '16px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '560px', margin: '0 auto' }}>
        {SUGGESTIONS.map(user => (
          <div key={user.id} data-suggestion-id={user.id}>
            <UserSuggestionCard
              user={user}
              currentUserId={CURRENT_USER_ID}
              onOpenProfile={() => undefined}
              onDismiss={() => undefined}
              onResolved={() => undefined}
            />
          </div>
        ))}
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <WouterRouter>
    <Harness />
  </WouterRouter>,
);
