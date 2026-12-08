import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

/** محافظ خطای رابط کاربری؛ جزئیات فنی در کنسول و پیام فارسی در صفحه نمایش داده می‌شود. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'خطای نامشخص',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[hiradbox] UI error', error.name, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="auth-wrap">
          <div className="auth-card">
            <h1 className="auth-card__title">خطای غیرمنتظره</h1>
            <p className="auth-card__subtitle">
              صفحه به‌درستی بارگذاری نشد. داده‌های ثبت‌شده در سرور حفظ شده‌اند.
            </p>
            <button type="button" className="btn btn--primary btn--block" onClick={() => window.location.assign('/')}>
              بازگشت به داشبورد
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
