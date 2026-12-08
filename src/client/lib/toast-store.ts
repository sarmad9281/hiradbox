import { createContext } from 'react';

export type ToastKind = 'info' | 'success' | 'error';

/** مقدار context پیام‌های کوتاه؛ جدا از Provider نگه داشته می‌شود */
export interface ToastContextValue {
  show: (message: string, kind?: ToastKind) => void;
  success: (message: string) => void;
  error: (message: string) => void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);
