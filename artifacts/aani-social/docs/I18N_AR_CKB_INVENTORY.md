# جرد نصوص الترجمة ar / ckb / en

هذا الجرد يوثّق نصوص واجهة تطبيق Aani (`artifacts/aani-social`) التي فُحصت
وحُوّلت إلى مفاتيح i18n في فرع `feat/i18n-ckb-remove-notification-banner`.

## 1. المنهجية

- المصدر الوحيد للمفاتيح هو [`src/i18n/locales/ar.json`](../artifacts/aani-social/src/i18n/locales/ar.json).
- الكردية السورانية (ckb) بالحروف العربية في
  [`src/i18n/locales/ckb.json`](../artifacts/aani-social/src/i18n/locales/ckb.json)
  وتحتوي كل مفاتيح `ar.json` دون نقص، والإنجليزية في `en.json`.
- `fallbackLng = 'ar'`، والعربية هي الافتراضية، والاتجاه: ar/ckb = rtl وen = ltr.
- المفاتيح منظّمة حسب المجالات: common, navigation, settings, auth, onboarding,
  profile, feed, posts, comments, messages, stories, reels, search, notifications,
  privacy, errors, validation, success, admin, gifts, ads, payments, media, calls,
  support, legal.
- الاختبار الآلي [`src/i18n/i18n.test.ts`](../artifacts/aani-social/src/i18n/i18n.test.ts)
  يثبت تطابق المفاتيح، وعدم وجود قيم فارغة أو مفاتيح مكررة، والأولوية والحفظ
  والاتجاه وصيغ الجمع والحروف الكردية الخاصة.

## 2. الملفات المحوَّلة إلى مفاتيح i18n

| الملف | القسم | مصدر النص | الحالة |
|---|---|---|---|
| `src/components/shell/ShellBottomNav.tsx` | navigation | ثابت (أحد عشر نصاً: feed/reels/search/messages/profile) | مترجم إلى ckb |
| `src/components/ProfileSettingsPreferences.tsx` | settings | ثابت (كل شاشات الإشعارات/المظهر/اللغة/جودة الوسائط/الخطوط وحجم النص، ورسائل النجاح والفشل) | مترجم إلى ckb |
| `src/pages/ProfilePage.tsx` (شاشة الإعدادات والمساعدة والأسئلة الشائعة) | settings | ثابت (عناوين الشاشات، قائمة الإعدادات، مركز المساعدة، الأسئلة الشائعة) | مترجم إلى ckb |
| `src/pages/not-found.tsx` | errors | ثابت (404 ووصفها وزرّا العودة) | مترجم إلى ckb |
| `src/App.tsx` (شاشات الانتظار والمعاينة دون اتصال ورسالة MFA) | errors / settings | ثابت | مترجم إلى ckb |

### جدول النصوص المحوَّلة (مقتطف كامل لكل المفاتيح المستخدمة في الواجهة)

| المسار | النص الأصلي (ar) | المفتاح | القسم | ثابت/ديناميكي | ckb |
|---|---|---|---|---|---|
| App.tsx | جارٍ استعادة الجلسة… | `errors.sessionRestore` | errors | ثابت | جارٍ مترجم |
| App.tsx | إعادة المحاولة | `common.retry` | common | ثابت | مترجم |
| App.tsx | معاينة دون اتصال | `errors.offlinePreview` | errors | ثابت | مترجم |
| App.tsx | البيانات المعروضة محفوظة من آخر تحميل ناجح لهذا الحساب… | `errors.offlinePreviewNote` | errors | ثابت | مترجم |
| App.tsx | تسجيل الخروج | `settings.signOut` | settings | ثابت | مترجم |
| not-found.tsx | الصفحة غير موجودة | `errors.notFoundTitle` | errors | ثابت | مترجم |
| not-found.tsx | الرابط الذي فتحته غير صحيح أو تغيّر… | `errors.notFoundDescription` | errors | ثابت | مترجم |
| not-found.tsx | الصفحة الرئيسية | `errors.goHome` | errors | ثابت | مترجم |
| not-found.tsx | تسجيل الدخول | `errors.signInAgain` | errors | ثابت | مترجم |
| ShellBottomNav.tsx | الرئيسية / ريلز / البحث / الرسائل / ملفي | `navigation.feed/reels/search/messages/profile` | navigation | ثابت | مترجم |
| ProfileSettingsPreferences.tsx | الإعدادات واللغة والعربية وکوردی وEnglish ووصف كل خيار | `settings.*` | settings | ثابت | مترجم |
| ProfileSettingsPreferences.tsx | رسائل النجاح والفشل (حفظ الخط، استعادته، مزامنة اللغة والتفضيلات) | `settings.fontSavedToast` … `settings.languageSyncFailed` | settings | ديناميكي (interpolation/persisted) | مترجم |
| ProfileSettingsPreferences.tsx | حالة إذن الإشعارات (مسموح/مرفوض/لم يُطلب/سيُطلب) | `settings.permission*` | settings | ثابت حسب حالة النظام | مترجم |
| ProfilePage.tsx | عناوين شاشات الإعدادات (21 عنواناً) | `settings.*` | settings | ثابت | مترجم |
| ProfilePage.tsx | قائمة الإعدادات الرئيسية وأقسامها | `settings.*` | settings | ثابت | مترجم |
| ProfilePage.tsx | مركز المساعدة والأسئلة الشائعة الثلاثة الأولى | `settings.supportIntro` … `settings.faqA3` | settings | ثابت | مترجم |

## 3. النصوص المستثناة (لا تُترجم)

| النوع | السبب | مثال |
|---|---|---|
| أسماء المستخدمين والأسماء الشخصية | محتوى مستخدم | `full_name`, `username`, `display_name` |
| المنشورات والتعليقات والرسائل والقصص | محتوى حر يكتبه المستخدم | محتوى `posts`/`comments`/`messages`/`stories` |
| أوصاف الملفات الشخصية | محتوى حر | `bio` |
| أسماء الملفات والصور | بيانات | أسماء الوسائط |
| أسماء العلامات التجارية | لا تترجم | Aani، Google، Apple، Supabase، AdMob |
| معرفات النظام والسجلات التقنية | غير ظاهرة للمستخدم | `console.error`، أكواد الحالة |
| نصوص قانونية طويلة (صفحة الشروط والخصوصية) | تحتاج مراجعة قانونية مستقلة | `ProfilePage.tsx` قسم legal |
| ثوابت رسائل داخلية قديمة (`AUTH_GATE_MESSAGES` وغيرها) | لم تُحوَّل في هذا الفرع | تبقى عربية كما هي |

## 4. الملفات التي تحتوي نصوصاً عربية ولم تُحوَّل بعد (شفافية)

> ملاحظة: الجرد أدناه آلي بالبحث عن الحروف العربية في `src` (استثناء الاختبارات
> وCSS). هذه الملفات ما زالت تعرض نصوصها العربية الثابتة بالعربية في اللغات
> الثلاث؛ تحويلها الكامل يحتاج دفعة تالية. لم تُدَّعَ ترجمة كاملة لها.

| الملف | ملاحظة |
|---|---|
| `src/pages/MessagesPage.tsx` | نصوص المحادثات والرسائل |
| `src/pages/ProfilePage.tsx` (بقية الصفحة) | نصوص الملف الشخصي والنوافذ |
| `src/pages/AuthPage.tsx` | تسجيل الدخول/إنشاء الحساب |
| `src/pages/OnboardingPage.tsx` | إكمال التسجيل |
| `src/pages/SearchPage.tsx`, `src/pages/ReelsPage.tsx`, `src/pages/FeedPage.tsx` | البحث والريلز والخلاصة |
| `src/pages/AdminSandbox.tsx`, `src/features/admin-panel/**` | لوحة الإدارة |
| `src/components/NotificationsModal.tsx` | واجهة الإشعارات |
| `src/components/CallManager.tsx` | المكالمات |
| `src/components/CreatePostModal.tsx`, `CommentsDrawer.tsx`, `StoryViewer.tsx`, `StoriesBar.tsx` | المنشورات والتعليقات والقصص |
| `src/components/ads/**`, `gifts/**`, `qi-payments/**` | الإعلانات والهدايا والدفع |
| `src/lib/*` (رسائل الأخطاء والثوابت) | ثوابت ورسائل قد تظهر للمستخدم |

## 5. اختبار الحروف الكردية

- الحروف المختبرة: ڤ گ چ پ ژ ڵ ڕ ێ ۆ ە.
- وحدة الاختبار تتحقق من وجودها داخل `ckb.json` ومن إدراجها في نص مع interpolation
  وأرقام.
- في CSS أُضيف بديل خطوط للكردية وحدها:
  `html[lang="ckb"] body * { font-family: var(--app-font-family), 'Noto Sans Arabic',
  'IBM Plex Sans Arabic', 'Vazirmatn', sans-serif !important; }` — لا يمسّ العربية
  ولا أحجام الخطوط ولا ارتفاعات الأسطر.
