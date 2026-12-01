import {
  Component,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from 'react';

import GlobalErrorToast from '@/components/GlobalErrorToast';
import { handleAppError } from '@/lib/appErrors';
import { captureRenderError, safeErrorSummary } from '@/lib/messagesDiagnostic';

export interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  FallbackComponent?: ComponentType<ErrorFallbackProps>;
  /** Changing this clears a caught error. Pass the route to recover on navigation. */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  if (typeof value === 'string') {
    return new Error(value);
  }
  try {
    return new Error(JSON.stringify(value));
  } catch {
    return new Error(String(value));
  }
}

function DefaultFallback({ error, resetError }: ErrorFallbackProps) {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gray-50 p-6">
      <GlobalErrorToast />
      <div className="max-w-lg w-full text-center">
        <h1 className="text-xl font-semibold text-gray-900">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm text-gray-600">
          This part of the app hit an error. The rest of the app is still
          running.
        </p>
        {/* Dev only, and still a safe allowlisted summary: the raw message can
            carry API responses, personal data or tokens. */}
        {import.meta.env.DEV ? (
          <pre className="mt-4 overflow-x-auto rounded bg-gray-100 p-3 text-left text-xs text-gray-800">
            {safeErrorSummary(error) ?? 'type:unknown'}
          </pre>
        ) : null}
        <button
          type="button"
          onClick={resetError}
          className="mt-4 rounded bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-700"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: toError(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    const normalizedError = toError(error);
    // تسجيل خطأ React rendering في السجل التشخيصي (مأمون — safeErrorSummary، stack دائماً null،
    // componentStack لا يُمرّر إلى السجل التشخيصي).
    captureRenderError(normalizedError, info.componentStack);
    // لا يُمرَّر message الخام ولا componentStack إلى معالج الأخطاء العام: يُبنى
    // ملخص آمن من قائمة السماح وحدها (نوع، رمز، رقم HTTP)، فيبقى تنبيه المستخدم
    // ومسار handleAppError كما هو بلا تسريب تفاصيل.
    handleAppError(
      'تعطل جزء من التطبيق',
      { message: safeErrorSummary(normalizedError) ?? 'type:unknown' },
      'حدث خطأ غير متوقع. أعد المحاولة.',
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.error !== null &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.resetError();
    }
  }

  resetError = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    const Fallback = this.props.FallbackComponent ?? DefaultFallback;
    return <Fallback error={error} resetError={this.resetError} />;
  }
}
