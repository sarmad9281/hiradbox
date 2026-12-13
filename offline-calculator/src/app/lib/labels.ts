/** برچسب‌های فارسی مشترک */
import type { RateMode } from '../../engine/pricing';

export const RATE_MODE_OPTIONS: { value: RateMode; label: string }[] = [
  { value: 'per-sheet', label: 'به‌ازای هر شیت' },
  { value: 'total', label: 'مبلغ کل سفارش' },
];

export const RATE_MODE_LABELS: Record<RateMode, string> = {
  'per-sheet': 'هر شیت',
  total: 'کل سفارش',
};

export const ACCESS_STATE_LABELS = {
  licensed: 'مجوز فعال',
  trial: 'دوره آزمایشی',
  'trial-expired': 'دوره آزمایشی پایان یافته',
} as const;
