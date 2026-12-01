/*
 * صفحة اختبار حقيقية لحاجز الأخطاء: طفل يرمي أثناء الريندر برسالة تحمل بيانات
 * شخصية (بريد، هاتف، رمز JWT) لإثبات أن الحاجز يلتقط الخطأ فعلاً، وأن السجل
 * التشخيصي لا يحمل الرسالة الخام ولا stack ولا componentStack.
 *
 * لا Supabase، لا شبكة، لا أسرار: React وحدها.
 */
import { createRoot } from 'react-dom/client';

import { ErrorBoundary } from '@/components/error-boundary';
import { exposeDiagnosticLog } from '@/lib/messagesDiagnostic';

type TestWindow = {
  /** false بعد الاختبار: يسمح بإثبات أن «Try again» يعيد المحتوى. */
  __aaniThrowOnRender?: boolean;
};

const testWindow = window as unknown as TestWindow;
testWindow.__aaniThrowOnRender = true;

exposeDiagnosticLog();

function ThrowingChild() {
  if (testWindow.__aaniThrowOnRender !== false) {
    throw new Error(
      'secret-render-message user@example.test +966501234567 eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
    );
  }
  return <p>المحتوى عاد بعد الاستعادة</p>;
}

const container = document.getElementById('error-boundary-harness');

if (container) {
  createRoot(container).render(
    <ErrorBoundary>
      <ThrowingChild />
    </ErrorBoundary>,
  );
}
