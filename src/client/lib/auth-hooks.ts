import { useContext } from 'react';
import { AuthContext } from './auth-session';

/** دسترسی به نشست کاربر جاری */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth باید داخل AuthProvider استفاده شود.');
  return ctx;
}
