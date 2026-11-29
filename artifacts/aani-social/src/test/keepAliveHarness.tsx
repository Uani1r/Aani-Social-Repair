import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, Route, useLocation, useRoute } from 'wouter';
import { KeepAliveRoute } from '@/lib/keepAliveRoute';
import { useEffect, useRef, useLayoutEffect } from 'react';

function Page({ name }: { name: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  
  // Expose scroll ref for testing after mount
  useLayoutEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any)[`__keepaliveScrollRef_${name}`] = scrollRef;
    }
    return () => {
      if (typeof window !== 'undefined') {
        delete (window as any)[`__keepaliveScrollRef_${name}`];
      }
    };
  }, [name]);
  
  return (
    <div data-page={name} ref={scrollRef} style={{ minHeight: 2000, overflow: 'auto', height: '100vh' }}>
      <h1>{name}</h1>
      <p>Keep-alive page: {name}</p>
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
      <KeepAliveRoute path="/feed" pageId="feed">
        <Page name="feed" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/reels" pageId="reels">
        <Page name="reels" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/search" pageId="search">
        <Page name="search" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/messages" pageId="messages">
        <Page name="messages" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/profile" pageId="profile">
        <Page name="profile" />
      </KeepAliveRoute>
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);