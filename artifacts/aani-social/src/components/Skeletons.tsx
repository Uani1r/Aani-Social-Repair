import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { IDENTITY_BADGE_GAP_PX, NAME_ROW_GAP_PX } from '@/lib/textLayout';

// مكتبة الهياكل العظمية المركزية (Skeleton Loading):
// تُستبدل بكل نصوص ومؤشرات التحميل القديمة، وتظهر فوراً مكان المحتوى
// الأصلي طالما كانت البيانات قيد التحميل، ثم تُسلَّم للمحتوى الحقيقي
// عبر انتقال ناعم (content-fade-in) دون قفزات في التخطيط.

/** القاعدة: مربع/خط هيكلي مع تأثير الوميض (Shimmer) عبر .skeleton-box في CSS */
export function SkeletonBlock({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('skeleton-box rounded-lg', className)}
      {...props}
    />
  );
}

/** خط أفقي بطول متغير (w-24، w-1/2 ...) */
export function SkeletonLine({ width = 'w-full', className }: { width?: string; className?: string }) {
  return <span aria-hidden="true" className={cn('skeleton-box block h-3 rounded-full', width, className)} />;
}

/** دائرة (صورة شخصية، زر تفاعل...) */
export function SkeletonCircle({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('skeleton-box block rounded-full', className)} />;
}

/** هيكل بطاقة منشور: صورة 4:5 + اسم + وصف + أزرار التفاعل */
export function FeedSkeleton({ count = 3, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('space-y-3', className)} role="status" aria-label="جارٍ تحميل المنشورات">
      {Array.from({ length: count }, (_, index) => (
        <article key={index} className="mx-auto w-full max-w-lg overflow-hidden border-b border-zinc-900 bg-[#0b0b0d] sm:rounded-2xl sm:border sm:border-zinc-900">
          <div className="flex items-center gap-3 px-4 py-3">
            <SkeletonCircle className="h-12 w-12 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonLine width="w-24" />
              <SkeletonLine width="w-16" className="h-2.5 opacity-60" />
            </div>
            <SkeletonCircle className="h-5 w-5 opacity-60" />
          </div>
          <SkeletonBlock className="aspect-[4/5] w-full rounded-none" />
          <div className="flex items-center gap-6 px-4 py-3" aria-hidden="true">
            <SkeletonCircle className="h-6 w-6" />
            <SkeletonCircle className="h-6 w-6" />
            <SkeletonCircle className="h-6 w-6" />
            <SkeletonCircle className="h-6 w-6 opacity-60" />
          </div>
          <div className="space-y-2 px-4 pb-4">
            <SkeletonLine width="w-3/4" />
            <SkeletonLine width="w-1/2" className="opacity-60" />
          </div>
        </article>
      ))}
    </div>
  );
}

/** هيكل الملف الشخصي: الغلاف + الصورة + الإحصائيات + شبكة 3×3 */
export function ProfileSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn('mx-auto w-full max-w-[600px] pb-8', className)}
      role="status"
      aria-label="جارٍ تحميل الملف الشخصي"
      dir="rtl"
    >
      <SkeletonBlock className="h-[135px] w-full rounded-none" />
      <div className="px-4">
        <div className="-mt-11 flex items-end justify-between">
          <SkeletonCircle className="h-[92px] w-[92px] shrink-0 border-4 border-black" />
          <SkeletonBlock className="h-9 w-[85px] rounded-full" />
        </div>
        <div className="mt-4 space-y-2">
          <SkeletonLine width="w-36" className="h-4" />
          <SkeletonLine width="w-24" className="h-3 opacity-60" />
        </div>
        <div className="mt-4 space-y-2">
          <SkeletonLine className="h-3" />
          <SkeletonLine width="w-2/3" className="h-3 opacity-60" />
        </div>
        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          {[0, 1, 2].map(index => (
            <div key={index} className="space-y-2">
              <SkeletonLine width="w-10" className="mx-auto h-4" />
              <SkeletonLine width="w-14" className="mx-auto h-3 opacity-60" />
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-3 gap-1.5 sm:gap-2">
          {Array.from({ length: 9 }, (_, index) => (
            <SkeletonBlock key={index} className="aspect-[4/5] w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}

/** هيكل الريلز: نسخة من هندسة ReelSlide الحقيقية نفسها (index.css + أصناف الشريحة):
 *  شريحة `.reel-slide` كاملة الارتفاع، تدرّجا الأعلى والأسفل، صف الأزرار العلوية بعينه
 *  (.reel-top-bar/.reel-top-button)، عمود الأزرار العائمة على اليمين (.reel-actions-float
 *  بـ right-4 bottom-28 gap-4)، وصف الحساب `.reel-account-row` بصورته 32px وبنية
 *  PostHeaderIdentity فيه (`.user-identity-name-row` ثم الشارة `.user-identity-badge`
 *  بجوار الاسم ثم `.user-identity-username` أسفله)، ولوحة `.reel-flow-panel` في التدفق
 *  أسفل الصورة (وصف `.reel-caption-preview`) ثم شريط تقدم الفيديو 3px أسفل الشريحة. */
export function ReelsSkeleton({ count = 1, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('h-full w-full', className)} role="status" aria-label="جارٍ تحميل الريلز">
      {Array.from({ length: count }, (_, index) => (
        <section key={index} className="reel-slide relative flex w-full flex-col overflow-hidden bg-black">
          <div className="relative z-0 flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black">
            <SkeletonBlock className="h-full w-full rounded-none opacity-40" />
            <div className="reel-gradient-top" aria-hidden="true" />
            <div className="reel-top-bar" dir="ltr" aria-hidden="true">
              <SkeletonCircle className="h-[30px] w-[30px] shrink-0" />
            </div>
            <div className="reel-gradient-bottom" aria-hidden="true" />
            {/* معلومات الحساب فوق الوسيط: صورته ثم بنية PostHeaderIdentity نفسها —
                صف الاسم وبجواره شارة التوثيق، ثم اسم المستخدم أسفله. */}
            <div className="absolute inset-x-0 bottom-3 z-10 px-4" dir="rtl" aria-hidden="true">
              <div className="reel-account-row">
                <SkeletonCircle className="reel-avatar-frame shrink-0" />
                <div className="user-identity-meta reel-account-identity">
                  <div className="user-identity-name-row" style={{ columnGap: `${NAME_ROW_GAP_PX}px` }}>
                    <div
                      className="user-identity-name-row-badge-inline w-fit max-w-full min-w-0"
                      style={{ columnGap: `${IDENTITY_BADGE_GAP_PX}px` }}
                    >
                      <div className="name-fit-box overflow-visible user-identity-name min-w-0 max-w-full whitespace-nowrap">
                        <span className="name-fit-content inline-block text-right reel-account-name">
                          <SkeletonLine width="w-24" className="inline-block h-3" />
                        </span>
                      </div>
                      {/* الشارة بمقاس خط الاسم نفسه (1.05em) كما في VerifiedBadge */}
                      <span className="user-identity-badge" style={{ fontSize: '15px' }}>
                        <SkeletonCircle className="h-[1.05em] w-[1.05em]" />
                      </span>
                    </div>
                    <div className="user-identity-trailing shrink-0 reel-account-trailing">
                      <time className="reel-created-at">
                        <SkeletonLine width="w-10" className="inline-block h-2" />
                      </time>
                    </div>
                  </div>
                  <div className="name-fit-box overflow-visible user-identity-username text-right leading-tight min-w-0 max-w-full">
                    <span className="name-fit-content inline-block text-right leading-tight reel-account-handle">
                      <SkeletonLine width="w-16" className="inline-block h-2.5" />
                    </span>
                  </div>
                </div>
              </div>
            </div>
            {/* شريط تقدم الفيديو أسفل مساحة الوسيط — نفس موضع .feed-video-timeline */}
            <div className="absolute inset-x-0 bottom-0 z-40 h-[3px] bg-white/30" aria-hidden="true" />
          </div>

          {/* عمود الأزرار العائمة على يمين الشريحة — الموضع والحجم والمسافات نفسها */}
          <div
            className="reel-actions-float pointer-events-none absolute right-4 bottom-28 z-30 flex flex-col items-center gap-4 text-white"
            aria-hidden="true"
          >
            {[0, 1, 2, 3, 4].map(item => (
              <div key={item} className="reel-sidebar-button">
                {item === 4 ? (
                  <SkeletonCircle className="h-6 w-6" />
                ) : (
                  <>
                    <SkeletonCircle className="h-6 w-6" />
                    <SkeletonLine width="w-4" className="h-[11px]" />
                  </>
                )}
              </div>
            ))}
          </div>

          {/* لوحة التدفق أسفل الصورة: وصف الريل (.reel-caption-row/.reel-caption-preview) */}
          <div
            className="reel-flow-panel relative z-20 shrink-0 bg-black px-4 pt-1"
            dir="rtl"
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            aria-hidden="true"
          >
            <div className="reel-caption-row">
              <p className="reel-caption-preview">
                <SkeletonLine width="w-3/4" className="inline-block h-3.5" />
              </p>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}

/** هيكل التعليقات: دوائر الصور الشخصية مع خطوط متدرجة الطول */
export function CommentsSkeleton({ count = 4, compact = false, className }: { count?: number; compact?: boolean; className?: string }) {
  const widths = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6'];
  return (
    <div
      className={cn('space-y-5 py-4', compact && 'space-y-3 py-2', className)}
      role="status"
      aria-label="جارٍ تحميل التعليقات"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-start gap-3">
          <SkeletonCircle className={cn('shrink-0', compact ? 'h-6 w-6' : 'h-9 w-9')} />
          <div className={cn('min-w-0 flex-1 space-y-2', compact ? 'pt-0.5' : 'pt-1')}>
            <SkeletonLine width="w-20" className={compact ? 'h-2' : ''} />
            <SkeletonLine width={widths[index % widths.length]} className={compact ? 'h-2' : ''} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** هيكل المحادثات/الرسائل: دوائر صور شخصية مع خطوط نصوص أفقية متدرجة الطول */
export function MessagesSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('space-y-4 px-4 py-3', className)} role="status" aria-label="جارٍ تحميل المحادثات">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <SkeletonCircle className="h-12 w-12 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonLine width="w-28" />
            <SkeletonLine width={index % 3 === 0 ? 'w-1/2' : index % 3 === 1 ? 'w-2/3' : 'w-3/4'} className="h-2.5 opacity-60" />
          </div>
          <SkeletonLine width="w-10" className="h-2.5 opacity-40" />
        </div>
      ))}
    </div>
  );
}

/** هيكل الإشعارات: نسخة طبق الأصل من بطاقة الإشعار الحقيقية —
 *  نفس min-h وpadding وborder-radius، دائرة الصورة w-11 h-11 في الجهة اليمنى (RTL)،
 *  وسطر الاسم/الفعل ثم صف يحتوي شارة العدد (يميناً) والوقت (يساراً) بلا أي قفزة تخطيط */
export function NotificationsSkeleton({ count = 5, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2.5', className)} role="status" aria-label="جارٍ تحميل الإشعارات">
      {Array.from({ length: count }, (_, index) => (
        <article
          key={index}
          aria-hidden="true"
          className="flex min-h-[80px] w-full select-none items-center gap-3 rounded-[20px] border border-white/[0.04] bg-[#141414] px-3 py-3 text-right"
        >
          {/* صورة المستخدم: دائرة كاملة في الجهة اليمنى (نفس مقاس الكرت الحقيقي) */}
          <SkeletonCircle className="mt-0.5 h-11 w-11 shrink-0" />
          {/* نص الإشعار: سطر الاسم + الفعل بمقاس slot مطابق، ثم شارة العدد والوقت */}
          <div className="min-w-0 flex-1 pl-4">
            <div className="h-6">
              <SkeletonLine width="w-3/4" className="mt-2.5 h-3.5" />
            </div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <SkeletonLine width="w-9" className="h-4 rounded-full opacity-60" />
              <SkeletonLine width="w-12" className="h-2.5 opacity-40" />
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

/** هيكل قائمة أشخاص (بحث، طلبات متابعة، إعجابات، مشاهدين...): دائرة + سطران متدرجان */
export function ListSkeleton({ count = 5, compact = false, avatarClass, className }: { count?: number; compact?: boolean; avatarClass?: string; className?: string }) {
  const widths = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6'];
  return (
    <div
      className={cn('space-y-3 px-1 py-2', compact && 'space-y-2', className)}
      role="status"
      aria-label="جارٍ تحميل القائمة"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-2 py-1">
          <SkeletonCircle className={cn('shrink-0', compact ? 'h-8 w-8' : 'h-12 w-12', avatarClass)} />
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonLine width="w-28" className={compact ? 'h-2.5' : ''} />
            <SkeletonLine width={widths[(index + 1) % widths.length]} className={compact ? 'h-2 opacity-60' : 'h-2.5 opacity-60'} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** هيكل شبكة صور (المحفوظات، أرشيف القصص، شبكة البروفايل): بلاطات 4:5 */
export function GridSkeleton({ count = 9, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('grid grid-cols-3 gap-1.5 sm:gap-2', className)} role="status" aria-label="جارٍ تحميل الشبكة">
      {Array.from({ length: count }, (_, index) => (
        <SkeletonBlock key={index} className="aspect-[4/5] w-full rounded-xl" />
      ))}
    </div>
  );
}

/** هيكل قائمة مقاطع صوتية: مربع غلاف + سطران */
export function MusicTracksSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('space-y-2 px-1 py-2', className)} role="status" aria-label="جارٍ تحميل المكتبة">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-2 py-1.5">
          <SkeletonBlock className="h-11 w-11 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <SkeletonLine width="w-1/2" className="h-2.5" />
            <SkeletonLine width={index % 2 === 0 ? 'w-1/3' : 'w-2/5'} className="h-2 opacity-60" />
          </div>
        </div>
      ))}
    </div>
  );
}
