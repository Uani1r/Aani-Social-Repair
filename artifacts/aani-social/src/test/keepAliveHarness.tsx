import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, Route, useLocation, useRoute } from 'wouter';
import { KeepAliveRoute } from '@/lib/keepAliveRoute';
import { useEffect, useRef, useLayoutEffect, useState } from 'react';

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
const searchControls = createPageControls('search');
const messagesControls = createPageControls('messages');
const profileControls = createPageControls('profile');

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
    <div data-page={name} ref={scrollRef} style={{ minHeight: 2000, overflow: 'auto', height: '100vh' }}>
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
    <nav>
      {navItems.map(({ href, label, id }) => (
        <a
          key={id}
          href={href}
          onClick={(e) => {
            e.preventDefault();
            setLocation(href);
          }}
          data-nav-id={id}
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
      <KeepAliveRoute path="/feed" pageId="feed" controls={feedControls}>
        <Page name="feed" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/reels" pageId="reels" controls={reelsControls}>
        <Page name="reels" />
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
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);