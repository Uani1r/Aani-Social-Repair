import type { Page } from '@playwright/test';

/**
 * شاشة الترحيب المتحركة تغطي التطبيق في التشغيل البارد ثم تختفي (أو تبقى إن لم
 * تكتمل جاهزية البوابة). ننتظر أول رسم للتطبيق (لحظة ظهور الشاشة في التشغيل
 * البارد) ثم اختفاءها — فلا تعترض النقر ولا تدخل التوقيت. إن كانت قد اختفت قبل
 * النداء (تنقّل بلا إعادة تحميل) تكفي حالة «غير موجودة».
 *
 * مساعد واحد تشترك فيه اختبارات التشغيل والمسارات والرسائل وأداء الريلز: لا نسخ
 * مكررة، والانتظار نفسه قبل القياس وبعده فلا يتغير توقيت اختبارات الأداء.
 */
export async function waitForWelcomeToPass(page: Page): Promise<void> {
  const welcome = page.locator('.aani-welcome');
  await page.locator('#root > *').first().waitFor({ state: 'attached', timeout: 15_000 });
  await welcome.waitFor({ state: 'detached', timeout: 15_000 });
}
