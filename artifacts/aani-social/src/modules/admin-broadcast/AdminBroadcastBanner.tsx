import { useEffect, useState } from 'react';

import { supabase, supabaseConfigured } from '@/lib/supabase';
import AdminBroadcastBubble from './AdminBroadcastBubble';
import {
  ADMIN_BROADCAST_TYPE,
  adminBroadcastFromRow,
  dismissAdminBroadcast,
  isAdminBroadcastDismissed,
  type AdminBroadcastNotification,
} from './adminBroadcast';

/**
 * فقاعة إشعار الإدارة في الرئيسية: أحدث إشعار إداري للمستخدم الحالي عبر
 * استعلام مقيّد بمعرّفه + Realtime INSERT، مع إخفاء محلي دائم لكل مستخدم.
 */
export default function AdminBroadcastBanner({ userId }: { userId: string }) {
  const [broadcast, setBroadcast] = useState<AdminBroadcastNotification | null>(null);

  useEffect(() => {
    setBroadcast(null);
    if (!userId || !supabaseConfigured) return undefined;
    let active = true;

    const accept = (row: unknown) => {
      if (!active) return;
      const parsed = adminBroadcastFromRow(row);
      if (!parsed) return;
      if (isAdminBroadcastDismissed(userId, parsed.id)) return;
      setBroadcast(current => {
        if (!current) return parsed;
        if (current.id === parsed.id) return parsed;
        return current.createdAt <= parsed.createdAt ? parsed : current;
      });
    };

    void (async () => {
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('id, content, type, created_at, metadata')
          .eq('user_id', userId)
          .eq('type', ADMIN_BROADCAST_TYPE)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!error) accept(data);
      } catch {
        /* فشل القراءة لا يكسر الرئيسية */
      }
    })();

    const channel = supabase.channel(`aani-admin-broadcast-${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, payload => {
        accept(payload.new);
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  if (!broadcast) return null;
  return (
    <div className="aani-admin-broadcast-wrap">
      <AdminBroadcastBubble
        message={broadcast.content}
        onDismiss={() => {
          dismissAdminBroadcast(userId, broadcast.id);
          setBroadcast(null);
        }}
      />
    </div>
  );
}
