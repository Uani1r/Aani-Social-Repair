import { X } from 'lucide-react';

import AaniBrandLogo from '@/components/AaniBrandLogo';
import VerifiedBadge from '@/components/VerifiedBadge';
import { ADMIN_BROADCAST_TITLE } from './adminBroadcast';
import './admin-broadcast.css';

export type AdminBroadcastBubbleProps = {
  message: string;
  onDismiss?: () => void;
};

/** الفقاعة البيضاء الموحّدة: تُستخدم في الرئيسية وفي معاينة لوحة الإدارة. */
export default function AdminBroadcastBubble({ message, onDismiss }: AdminBroadcastBubbleProps) {
  return (
    <article className="aani-admin-broadcast-bubble" dir="rtl" data-testid="admin-broadcast-bubble">
      <header className="aani-admin-broadcast-header">
        <AaniBrandLogo background className="aani-admin-broadcast-logo" />
        <span className="aani-admin-broadcast-name">{ADMIN_BROADCAST_TITLE}</span>
        <VerifiedBadge size={17} className="aani-admin-broadcast-badge" />
        <button
          type="button"
          className="aani-admin-broadcast-close"
          aria-label="إغلاق الإشعار"
          onClick={onDismiss}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <p className="aani-admin-broadcast-text" data-testid="admin-broadcast-text">{message}</p>
    </article>
  );
}
