/*
 * Test-only harness for the real cross-account stories Realtime integration
 * test. It mounts the real useStoriesData hook and StoriesStrip component with
 * the real Supabase client/session from src/lib/supabase (no stub) so events
 * arrive over the actual Realtime websocket and RLS is enforced by the test DB.
 */
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import StoriesStrip from '@/components/stories/StoriesStrip';
import { useStoriesData } from '@/components/stories/useStoriesData';
import type { StoriesByUser, StoryRow } from '@/components/stories/types';
import { supabase, supabaseUrl } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import '@/index.css';

type PublishStoryInput = { mediaUrl: string; caption: string };

type StoriesHarnessControl = {
  readonly userId: string | null;
  readonly hasLoaded: boolean;
  readonly supabaseUrl: string;
  readonly realtimeEvents: number;
  readonly probeEvents: number;
  readonly probeNotes: string[];
  channelStates: () => string[];
  realtimeAuthInfo: () => { hasToken: boolean; sub: string | null; role: string | null };
  refetch: () => Promise<void>;
  publishStory: (input: PublishStoryInput) => Promise<string>;
};

declare global {
  interface Window {
    __aaniStoriesTest?: StoriesHarnessControl;
  }
}

function StoriesRealtimeHarness() {
  const [userId, setUserId] = useState<string | null>(null);
  const [currentProfile, setCurrentProfile] = useState<Profile | null>(null);
  const [groupedStories, setGroupedStories] = useState<StoriesByUser>({});
  const [archiveStories, setArchiveStories] = useState<StoryRow[]>([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [profileStoryOwnerId, setProfileStoryOwnerId] = useState<string | null>(null);
  const [profilePreviewStories, setProfilePreviewStories] = useState<StoryRow[]>([]);
  const [activeUserGroup, setActiveUserGroup] = useState<string | null>(null);
  const [activeStoryIndex, setActiveStoryIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [realtimeEvents, setRealtimeEvents] = useState(0);
  const [probeEvents, setProbeEvents] = useState(0);
  const [probeNotes, setProbeNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const initialGroupsRef = useRef(groupedStories);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (!active) return;
      if (sessionError || !session?.user) {
        setError(sessionError?.message || 'No authenticated session');
        return;
      }
      await supabase.realtime.setAuth(session.access_token);
      const { data: profileRow, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .maybeSingle();
      if (!active) return;
      if (profileError) {
        setError(profileError.message);
        return;
      }
      setCurrentProfile(profileRow as Profile);
      setUserId(session.user.id);
    })();
    return () => {
      active = false;
    };
  }, []);

  const { fetchStories } = useStoriesData({
    userId: userId ?? '',
    pendingProfileStoryOwnerId: null,
    pendingStoryId: null,
    groupedStories,
    onProfileStoryHandled: () => undefined,
    setGroupedStories,
    setArchiveStories,
    setArchiveLoading,
    setProfileStoryOwnerId,
    setProfilePreviewStories,
    setActiveUserGroup,
    setActiveStoryIndex,
    setProgress,
    setCurrentTimeSec,
  });

  useEffect(() => {
    if (userId && groupedStories !== initialGroupsRef.current) setHasLoaded(true);
  }, [groupedStories, userId]);

  // Diagnostic only: a second channel proves whether the realtime server sends
  // the stories INSERT to this authenticated session at all.
  useEffect(() => {
    if (!userId) return undefined;
    const probe = supabase
      .channel(`aani-stories-probe-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stories' },
        () => setRealtimeEvents(count => count + 1),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'realtime_probe' },
        (payload) => {
          setProbeEvents(count => count + 1);
          const note = (payload as { new?: { note?: unknown } })?.new?.note;
          if (typeof note === 'string') setProbeNotes(previous => [...previous, note]);
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(probe);
    };
  }, [userId]);

  useEffect(() => {
    if (error) console.error('[storiesRealtimeHarness]', error);
  }, [error]);

  useEffect(() => {
    window.__aaniStoriesTest = {
      get userId() {
        return userId;
      },
      get hasLoaded() {
        return hasLoaded;
      },
      supabaseUrl,
      get realtimeEvents() {
        return realtimeEvents;
      },
      get probeEvents() {
        return probeEvents;
      },
      get probeNotes() {
        return probeNotes;
      },
      channelStates: () => supabase.getChannels().map(channel => channel.state),
      realtimeAuthInfo: () => {
        const token = supabase.realtime.accessTokenValue;
        if (!token) return { hasToken: false, sub: null, role: null };
        try {
          const payload = JSON.parse(atob(token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/') ?? ''));
          return {
            hasToken: true,
            sub: typeof payload?.sub === 'string' ? payload.sub : null,
            role: typeof payload?.role === 'string' ? payload.role : null,
          };
        } catch {
          return { hasToken: true, sub: null, role: null };
        }
      },
      refetch: () => fetchStories(),
      publishStory: async ({ mediaUrl, caption }) => {
        const { data: { session } } = await supabase.auth.getSession();
        const ownerId = session?.user?.id;
        if (!ownerId) throw new Error('No authenticated session for publishing');
        const { data, error: insertError } = await supabase
          .from('stories')
          .insert({
            user_id: ownerId,
            media_url: mediaUrl,
            media_type: 'photo',
            caption,
            is_close_friends: false,
            duration_seconds: 60,
            timed_texts: [],
          })
          .select('id')
          .single();
        if (insertError) throw new Error(insertError.message);
        return String((data as { id: string }).id);
      },
    };
  }, [fetchStories, hasLoaded, probeEvents, probeNotes, realtimeEvents, userId]);

  const orderedUserIds = Object.keys(groupedStories);

  return (
    <div dir="rtl" style={{ minHeight: '100vh', background: '#000', color: '#fff' }}>
      {error ? <p role="alert">{error}</p> : null}
      {userId ? (
        <StoriesStrip
          userId={userId}
          currentProfile={currentProfile}
          groupedStories={groupedStories}
          seenStoryIds={[]}
          orderedUserIds={orderedUserIds}
          uploading={false}
          uploadProgress={0}
          onOpenMyStories={() => undefined}
          onOpenPicker={() => undefined}
          onOpenStoryGroup={() => undefined}
        />
      ) : (
        <div data-testid="stories-harness-loading">جارٍ تحميل الجلسة…</div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StoriesRealtimeHarness />);
