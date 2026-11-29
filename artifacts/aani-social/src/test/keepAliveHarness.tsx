import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, Route, useLocation } from 'wouter';
import { KeepAliveRoute } from '@/lib/keepAliveRoute';

function Page({ name }: { name: string }) {
  return (
    <div data-page={name} style={{ minHeight: 2000 }}>
      <h1>{name}</h1>
      <p>Keep-alive page: {name}</p>
    </div>
  );
}

function BottomNav() {
  const [, setLocation] = useLocation();
  return (
    <nav>
      <a href="/feed" onClick={(e) => { e.preventDefault(); setLocation('/feed'); }}>Feed</a>
      <a href="/search" onClick={(e) => { e.preventDefault(); setLocation('/search'); }}>Search</a>
      <a href="/reels" onClick={(e) => { e.preventDefault(); setLocation('/reels'); }}>Reels</a>
    </nav>
  );
}

function Harness() {
  return (
    <WouterRouter>
      <BottomNav />
      <KeepAliveRoute path="/feed" pageId="feed">
        <Page name="feed" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/search" pageId="search">
        <Page name="search" />
      </KeepAliveRoute>
      <KeepAliveRoute path="/reels" pageId="reels">
        <Page name="reels" />
      </KeepAliveRoute>
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
