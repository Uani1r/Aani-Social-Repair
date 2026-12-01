import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, Route, useLocation, useRoute } from 'wouter';
import { KeepAliveRoute } from '@/lib/keepAliveRoute';
import { clearKeepAliveState, usePageKeepAlive } from '@/lib/pageKeepAlive';
import { useEffect, useRef, useLayoutEffect, useState } from 'react';

// Expose clearKeepAliveState for testing
if (typeof window !== 'undefined') {
  (window as any).__clearKeepAliveState = clearKeepAliveState;
}

// Create control objects for each page at module level so they persist
function createPageControls(name: string) {
  const pauseCountRef = { current: 0 };
  const resumeCountRef = { current: 0 };
  const scrollRef = { current: null as HTMLDivElement | null };
  
  if (typeof window !== 'undefined') {
    (window as any)[`__keepalivePauseCountRef_${name}`] = pauseCountRef;
    (window as any)[`__keepaliveResumeCountRef_${name}`] = resumeCountRef;
    (window as any)[`__keepaliveScrollRef_${name}`] = scrollRef;
  }
  
  return {
    onPause: () => {
      console.log(`[${name}] onPause called, count: ${pauseCountRef.current + 1}`);
      pauseCountRef.current += 1;
    },
    onResume: () => {
      console.log(`[${name}] onResume called, count: ${resumeCountRef.current + 1}`);
      resumeCountRef.current += 1;
    },
  };
}

const feedControls = createPageControls('feed');
const reelsControls = createPageControls('reels');

// Media test controls
const mediaControls = createPageControls('reels-video');
const searchControls = createPageControls('search');
const messagesControls = createPageControls('messages');
const profileControls = createPageControls('profile');

// Dynamic route controls - created at module level for each userId
const dynamicProfileControls: Map<string, ReturnType<typeof createPageControls>> = new Map();
const dynamicMessagesControls: Map<string, ReturnType<typeof createPageControls>> = new Map();

function getProfileControls(userId: string) {
  if (!dynamicProfileControls.has(userId)) {
    dynamicProfileControls.set(userId, createPageControls(`profile-${userId}`));
  }
  return dynamicProfileControls.get(userId)!;
}

function getMessagesControls(userId: string) {
  if (!dynamicMessagesControls.has(userId)) {
    dynamicMessagesControls.set(userId, createPageControls(`messages-${userId}`));
  }
  return dynamicMessagesControls.get(userId)!;
}

// Feed page with real React state (controlled input) to test state preservation
function FeedPageWithState() {
  const [inputValue, setInputValue] = useState('initial-value');
  const scrollRef = useRef<HTMLDivElement>(null);
  
  // Expose scroll ref and state for testing
  useLayoutEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__keepaliveScrollRef_feed = scrollRef;
      (window as any).__keepaliveFeedInputRef = { 
        getValue: () => inputValue,
        setValue: (v: string) => setInputValue(v)
      };
    }
    return () => {
      if (typeof window !== 'undefined') {
        delete (window as any).__keepaliveScrollRef_feed;
        delete (window as any).__keepaliveFeedInputRef;
      }
    };
  }, [inputValue]);
  
  return (
    <div data-page="feed" ref={scrollRef} style={{ minHeight: 2000, overflow: 'auto', height: '100vh', padding: '20px' }}>
      <h1>Feed</h1>
      <p>Keep-alive page: feed</p>
      <div>
        <label style={{ display: 'block', marginBottom: '8px' }}>
          Test Input (React state): 
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            data-testid="feed-state-input"
            style={{ marginLeft: '8px', padding: '4px' }}
          />
        </label>
        <p data-testid="feed-state-value">Current value: {inputValue}</p>
      </div>
      <p data-testid="pause-count">Pause: {(window as any).__keepalivePauseCountRef_feed?.current ?? 0}</p>
      <p data-testid="resume-count">Resume: {(window as any).__keepaliveResumeCountRef_feed?.current ?? 0}</p>
      <div data-scroll-marker="feed" style={{ height: 3000 }} />
    </div>
  );
}

// Reels page with actual video element for media testing
function ReelsPageWithVideo() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [wasPlayingBeforeHidden, setWasPlayingBeforeHidden] = useState(false);
  const [userWantsToPlay, setUserWantsToPlay] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  
  // Expose video ref and state for testing
  useLayoutEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__keepaliveScrollRef_reels = scrollRef;
      (window as any).__keepaliveVideoRef_reels = videoRef;
      (window as any).__keepaliveVideoState_reels = {
        getIsPlaying: () => isPlaying,
        getWasPlayingBeforeHidden: () => wasPlayingBeforeHidden,
        getUserWantsToPlay: () => userWantsToPlay,
      };
    }
    return () => {
      if (typeof window !== 'undefined') {
        delete (window as any).__keepaliveScrollRef_reels;
        delete (window as any).__keepaliveVideoRef_reels;
        delete (window as any).__keepaliveVideoState_reels;
      }
    };
  }, [isPlaying, wasPlayingBeforeHidden, userWantsToPlay]);
  
  // Use keep-alive hook to track pause/resume
  const { isActive } = usePageKeepAlive('reels-video', {
    onPause: () => {
      console.log('[reels-video] onPause - pausing video, userWantsToPlay:', userWantsToPlay);
      // Capture user's intention before browser might auto-pause
      if (videoRef.current && userWantsToPlay) {
        setWasPlayingBeforeHidden(true);
        videoRef.current.pause();
      }
    },
    onResume: () => {
      console.log('[reels-video] onResume - resuming video if was playing, wasPlayingBeforeHidden:', wasPlayingBeforeHidden);
      if (videoRef.current && wasPlayingBeforeHidden && videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
        setWasPlayingBeforeHidden(false);
      }
    },
  });
  
  // Toggle play/pause
  const togglePlay = () => {
    if (videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
        setIsPlaying(true);
        setUserWantsToPlay(true);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
        setUserWantsToPlay(false);
      }
    }
  };
  
  return (
    <div data-page="reels" ref={scrollRef} style={{ minHeight: 2000, overflow: 'auto', height: '100vh', padding: '20px' }}>
      <h1>Reels (with Video)</h1>
      <p>Keep-alive page: reels with video</p>
      <div style={{ marginBottom: '16px' }}>
        <video
          ref={videoRef}
          src="https://www.w3schools.com/html/mov_bbb.mp4"
          style={{ width: '100%', maxWidth: '400px', background: '#000' }}
          data-testid="reels-video"
          data-user-wants-to-play={userWantsToPlay ? 'true' : 'false'}
          preload="metadata"
        />
        <p data-testid="video-state">Video: {isActive ? 'ACTIVE' : 'HIDDEN'} | Playing: {isPlaying ? 'YES' : 'NO'}</p>
        <button onClick={togglePlay} data-testid="video-toggle" style={{ marginRight: '8px', padding: '8px 16px' }}>
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <button onClick={() => { if (videoRef.current) { videoRef.current.currentTime = 0; videoRef.current.pause(); setIsPlaying(false); }} } data-testid="video-reset" style={{ padding: '8px 16px' }}>
          Reset
        </button>
      </div>
      <p data-testid="pause-count">Pause: {(window as any)['__keepalivePauseCountRef_reels-video']?.current ?? 0}</p>
      <p data-testid="resume-count">Resume: {(window as any)['__keepaliveResumeCountRef_reels-video']?.current ?? 0}</p>
      <div data-scroll-marker="reels" style={{ height: 3000 }} />
    </div>
  );
}

// Dynamic Profile page with user-specific state
function DynamicProfilePage({ userId }: { userId: string }) {
  const [inputValue, setInputValue] = useState(`profile-${userId}-initial`);
  const scrollRef = useRef<HTMLDivElement>(null);
  const displayName = `User ${userId}`;
  
  useLayoutEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any)[`__keepaliveScrollRef_profile-${userId}`] = scrollRef;
      (window as any)[`__keepaliveProfileInputRef_${userId}`] = { 
        getValue: () => inputValue,
        setValue: (v: string) => setInputValue(v),
        userId
      };
    }
    return () => {
      if (typeof window !== 'undefined') {
        delete (window as any)[`__keepaliveScrollRef_profile-${userId}`];
        delete (window as any)[`__keepaliveProfileInputRef_${userId}`];
      }
    };
  }, [userId, inputValue]);
  
  return (
    <div data-page={`profile-${userId}`} ref={scrollRef} style={{ minHeight: 2000, overflow: 'auto', height: '100vh', padding: '20px' }}>
      <h1>Profile: {displayName}</h1>
      <p data-testid="profile-user-id">User ID: {userId}</p>
      <div>
        <label style={{ display: 'block', marginBottom: '8px' }}>
          Profile Input (React state): 
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            data-testid={`profile-state-input-${userId}`}
            style={{ marginLeft: '8px', padding: '4px' }}
          />
        </label>
        <p data-testid={`profile-state-value-${userId}`}>Current value: {inputValue}</p>
      </div>
      <p data-testid="pause-count">Pause: {(window as any)[`__keepalivePauseCountRef_profile-${userId}`]?.current ?? 0}</p>
      <p data-testid="resume-count">Resume: {(window as any)[`__keepaliveResumeCountRef_profile-${userId}`]?.current ?? 0}</p>
      <div data-scroll-marker={`profile-${userId}`} style={{ height: 3000 }} />
    </div>
  );
}

// Dynamic Messages page with user-specific state
function DynamicMessagesPage({ userId }: { userId: string }) {
  const [inputValue, setInputValue] = useState(`messages-${userId}-initial`);
  const scrollRef = useRef<HTMLDivElement>(null);
  const displayName = `Conversation with ${userId}`;
  
  useLayoutEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any)[`__keepaliveScrollRef_messages-${userId}`] = scrollRef;
      (window as any)[`__keepaliveMessagesInputRef_${userId}`] = { 
        getValue: () => inputValue,
        setValue: (v: string) => setInputValue(v),
        userId
      };
    }
    return () => {
      if (typeof window !== 'undefined') {
        delete (window as any)[`__keepaliveScrollRef_messages-${userId}`];
        delete (window as any)[`__keepaliveMessagesInputRef_${userId}`];
      }
    };
  }, [userId, inputValue]);
  
  return (
    <div data-page={`messages-${userId}`} ref={scrollRef} style={{ minHeight: 2000, overflow: 'auto', height: '100vh', padding: '20px' }}>
      <h1>Messages: {displayName}</h1>
      <p data-testid="messages-user-id">User ID: {userId}</p>
      <div>
        <label style={{ display: 'block', marginBottom: '8px' }}>
          Messages Input (React state): 
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            data-testid={`messages-state-input-${userId}`}
            style={{ marginLeft: '8px', padding: '4px' }}
          />
        </label>
        <p data-testid={`messages-state-value-${userId}`}>Current value: {inputValue}</p>
      </div>
      <p data-testid="pause-count">Pause: {(window as any)[`__keepalivePauseCountRef_messages-${userId}`]?.current ?? 0}</p>
      <p data-testid="resume-count">Resume: {(window as any)[`__keepaliveResumeCountRef_messages-${userId}`]?.current ?? 0}</p>
      <div data-scroll-marker={`messages-${userId}`} style={{ height: 3000 }} />
    </div>
  );
}

function Page({ name }: { name: string }) {
  // Get the module-level refs
  const scrollRef = typeof window !== 'undefined' 
    ? (window as any)[`__keepaliveScrollRef_${name}`] 
    : { current: null as HTMLDivElement | null };
  const pauseCountRef = typeof window !== 'undefined' 
    ? (window as any)[`__keepalivePauseCountRef_${name}`] 
    : { current: 0 };
  const resumeCountRef = typeof window !== 'undefined' 
    ? (window as any)[`__keepaliveResumeCountRef_${name}`] 
    : { current: 0 };
  
  return (
    <div data-page={name} ref={scrollRef} style={{ minHeight: 2000, overflow: 'auto', height: '100vh', padding: '20px' }}>
      <h1>{name}</h1>
      <p>Keep-alive page: {name}</p>
      <p data-testid="pause-count">Pause: {pauseCountRef.current}</p>
      <p data-testid="resume-count">Resume: {resumeCountRef.current}</p>
      <div data-scroll-marker={name} style={{ height: 3000 }} />
    </div>
  );
}

function BottomNav() {
  const [, setLocation] = useLocation();
  const navItems = [
    { href: '/feed', label: 'Feed', id: 'feed' },
    { href: '/reels', label: 'Reels', id: 'reels' },
    { href: '/search', label: 'Search', id: 'search' },
    { href: '/messages', label: 'Messages', id: 'messages' },
    { href: '/profile', label: 'Profile', id: 'profile' },
  ] as const;

  return (
    <nav style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: 'white', padding: '10px', display: 'flex', justifyContent: 'space-around', borderTop: '1px solid #eee', zIndex: 1000 }}>
      {navItems.map(({ href, label, id }) => (
        <a
          key={id}
          href={href}
          onClick={(e) => {
            e.preventDefault();
            setLocation(href);
          }}
          data-nav-id={id}
          style={{ textDecoration: 'none', color: 'black' }}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

// Redirect from any unknown path to /feed on initial load
function RootRedirect() {
  const [, setLocation] = useLocation();
  const [, navigate] = useLocation();
  const redirected = useRef(false);
  
  // Expose setLocation for programmatic navigation in tests
  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__testSetLocation = setLocation;
    }
    return () => {
      if (typeof window !== 'undefined') {
        delete (window as any).__testSetLocation;
      }
    };
  }, [setLocation]);
  
  useEffect(() => {
    if (!redirected.current) {
      redirected.current = true;
      // Check if current path is one of our known routes
      const knownPaths = ['/feed', '/reels', '/search', '/messages', '/profile'];
      const currentPath = window.location.pathname;
      if (!knownPaths.includes(currentPath)) {
        setLocation('/feed');
      }
    }
  }, [setLocation]);
  
  return null;
}

function Harness() {
  return (
    <WouterRouter>
      <RootRedirect />
      <BottomNav />
      {/* Static routes */}
      <KeepAliveRoute path="/feed" pageId="feed" controls={feedControls}>
        <FeedPageWithState />
      </KeepAliveRoute>
      <KeepAliveRoute path="/reels" pageId="reels" controls={reelsControls}>
        <ReelsPageWithVideo />
      </KeepAliveRoute>
      {/* Media test route for video pause/resume */}
      <KeepAliveRoute path="/reels-video" pageId="reels-video" controls={mediaControls}>
        <ReelsPageWithVideo />
      </KeepAliveRoute>
      <KeepAliveRoute path="/search" pageId="search" controls={searchControls}>
        <Page name="search" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/messages" pageId="messages" controls={messagesControls}>
        <Page name="messages" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/profile" pageId="profile" controls={profileControls}>
        <Page name="profile" />
      </KeepAliveRoute>
      {/* Dynamic routes - only work with programmatic navigation via setLocation */}
      {/* For testing, we create separate KeepAliveRoute components for each test userId */}
      <KeepAliveRoute path="/profile/A" pageId="profile-A" controls={getProfileControls('A')}>
        <DynamicProfilePage userId="A" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/profile/B" pageId="profile-B" controls={getProfileControls('B')}>
        <DynamicProfilePage userId="B" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/messages/A" pageId="messages-A" controls={getMessagesControls('A')}>
        <DynamicMessagesPage userId="A" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/messages/B" pageId="messages-B" controls={getMessagesControls('B')}>
        <DynamicMessagesPage userId="B" />
      </KeepAliveRoute>
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);