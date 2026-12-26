import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';

import PostOptionsSheet from '@/components/PostOptionsSheet';
import { setAdminPanelSupabaseClient } from '@/features/admin-panel/services/client';
import '@/index.css';

const params = new URLSearchParams(window.location.search);
const allow = params.get('allow') === '1';
const isOwner = params.get('owner') === '1';

const state = { deleted: 0, rpcCalls: 0 };
(window as unknown as { __postOptionsHarness: typeof state }).__postOptionsHarness = state;

const fakeClient = {
  rpc: (name: string) => {
    state.rpcCalls += 1;
    if (name === 'aani_admin_has_permission') {
      return Promise.resolve({ data: allow, error: null });
    }
    return Promise.resolve({ data: null, error: { message: 'unexpected rpc' } });
  },
};
setAdminPanelSupabaseClient(fakeClient as never);

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <div dir="rtl">
      <PostOptionsSheet
        open={open}
        onOpenChange={setOpen}
        isOwner={isOwner}
        onEdit={() => undefined}
        onOpenPrivacySettings={() => undefined}
        onPromote={() => undefined}
        onDelete={() => {
          state.deleted += 1;
        }}
        onReport={() => undefined}
        onFeedback={() => undefined}
      />
    </div>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
