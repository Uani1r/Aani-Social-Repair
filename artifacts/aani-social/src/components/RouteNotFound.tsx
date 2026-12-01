/**
 * بديل الصفحة غير المعروفة — مكوّن مستقل يعمل داخل WouterRouter.
 *
 * الخطأ الذي يمنعه: كان App يحسب هذا القرار بنفسه:
 *
 *   const isNotFoundRoute = !knownRoutes.some(path => {
 *     const [match] = useRoute(path);
 *     return match;
 *   });
 *
 * وهذا يكسر قاعدتين:
 *   1. `useRoute` خطاف React، فاستدعاؤه داخل Array.some يجعل عدد الخطافات
 *      يعتمد على المسار الحالي (يتوقف عند أول تطابق).
 *   2. `useLocation` في App كان يأتي بعد شروط العودة المبكرة (authLoading /
 *      legalDocument)، فتختلف عدد الخطافات بين رسم وآخر.
 *
 * النتيجة في الحالتين: «Rendered more hooks than during the previous render»
 * أثناء الرسم، فيُلتقط الخطأ في حاجز الأخطاء العام وتظهر «Something went
 * wrong» بدل التطبيق.
 *
 * الحل: `Switch` مع `Route` لكل مسار معروف (قائمة ثابتة في مستوى الوحدة،
 * فعدد الخطافات ثابت في كل رسم)، و`Route` بلا path في النهاية يعرض NotFound
 * فقط عندما لا يطابق أي مسار.
 */
import { Route, Switch } from 'wouter';

import NotFound from '@/pages/not-found';

/**
 * المسارات المعروفة كلها. تُطابق تماماً المسارات المسجّلة في App: إضافة مسار
 * هناك تتطلب إضافته هنا، وإلا عُرض NotFound على صفحة موجودة.
 */
export const KNOWN_ROUTE_PATHS = [
  '/feed',
  '/',
  '/post/:postId',
  '/reels',
  '/search',
  '/messages',
  '/messages/:userId',
  '/admin/sandbox',
  '/admin/panel',
  '/admin/notification-diagnostics',
  '/core/founder',
  '/core/admin',
  '/core/official',
  '/settings/account',
  '/profile',
  '/profile/:userId',
] as const;

export default function RouteNotFound() {
  return (
    <Switch>
      {KNOWN_ROUTE_PATHS.map(path => (
        // بلا محتوى: دوره الوحيد أن يمنع وصول التحكم إلى NotFound.
        <Route key={path} path={path} />
      ))}
      {/* بلا path: يُطابق كل شيء، فلا يُعرض إلا إذا لم يطابق أي مسار أعلاه. */}
      <Route component={NotFound} />
    </Switch>
  );
}
