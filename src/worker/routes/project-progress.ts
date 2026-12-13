import { Hono } from 'hono';
import { forbidden } from '../../shared/errors';
import type { AuthContext, Env } from '../types';
import { projectProgressSnapshot } from '../project-progress-data';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const projectProgress = new Hono<AppEnv>();

/** گزارش پروژه فقط برای حساب اصلی؛ کنترل دسترسی روی سرور انجام می‌شود. */
projectProgress.get('/', (c) => {
  if (!c.get('auth').user.isPrimary) {
    throw forbidden('نمایش پیشرفت پروژه فقط برای حساب اصلی در دسترس است.');
  }
  return c.json({ ok: true, data: projectProgressSnapshot });
});

export default projectProgress;
