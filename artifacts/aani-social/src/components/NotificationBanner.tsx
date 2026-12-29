import { useEffect, useState } from 'react';

import {
  bannerInitial,
  bannerItems,
  dismissNotificationBanner,
  openNotificationBanner,
  subscribeNotificationBanner,
  type BannerItem,
} from '@/lib/notificationBanner';

/**
 * بطاقة الإشعار داخل التطبيق — Glass Card بهوية آني السوداء/البيضاء.
 *
 * لا مسار عرض جديد موازٍ: هي نفس معالجة الإشعارات الحقيقية التي كانت تُعرض
 * كـtoast عام في Shell، صارت بطاقة زجاجية. الضغط يفتح الوجهة التي حددها مصدر
 * الحدث، والعدّاد يعكس أحداثاً فعلية مجمّعة للشخص نفسه فقط.
 *
 * منع التكرار: مفتاح البطاقة معرّف الحدث (notificationBanner)، ولا يمسّ منع
 * تكرار Push (notificationDedupe).
 */
export default function NotificationBanner() {
  const [items, setItems] = useState<BannerItem[]>(() => bannerItems());

  useEffect(() => subscribeNotificationBanner(setItems), []);

  if (items.length === 0) return null;

  return (
    <div className="aani-banner-stack" dir="rtl" role="status" aria-live="polite">
      {items.map(item => (
        <div key={item.id} className="aani-banner">
          <button
            type="button"
            className="aani-banner-main"
            onClick={() => openNotificationBanner(item.id)}
          >
            <span className="aani-banner-avatar" aria-hidden="true">
              {item.actorAvatar ? (
                <img src={item.actorAvatar} alt="" loading="lazy" decoding="async" />
              ) : (
                <span className="aani-banner-initial">{bannerInitial(item.actorName)}</span>
              )}
              {item.count > 1 && <span className="aani-banner-count">{item.count}</span>}
            </span>
            <span className="aani-banner-text">
              <span className="aani-banner-line">
                <strong className="aani-banner-name">{item.actorName || 'آني'}</strong>
                <span className="aani-banner-body">{item.body}</span>
              </span>
              <span className="aani-banner-time">الآن</span>
            </span>
          </button>
          <button
            type="button"
            className="aani-banner-close"
            aria-label="إغلاق الإشعار"
            onClick={() => dismissNotificationBanner(item.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
