import { useContext } from 'react';
import { ToastContext } from './toast-store';

/** دسترسی به نمایش پیام‌های کوتاه (toast) */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast باید داخل ToastProvider استفاده شود.');
  return ctx;
}
