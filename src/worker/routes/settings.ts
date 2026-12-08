import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { forbidden } from '../../shared/errors';
import { nowIso } from '../lib/util';
import { Validator, parseBody } from '../lib/validation';
import { SETTING_KEYS, SETTING_LABELS, loadSettings, settingsToRowValues, type SettingKey } from '../lib/settings';
import { writeAudit } from '../lib/db';
import type { AppSettings } from '../../shared/types';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const settings = new Hono<AppEnv>();

settings.get('/', async (c) => {
  const data = await loadSettings(c.env.DB);
  return c.json({ ok: true, data });
});

settings.put('/', async (c) => {
  const auth = c.get('auth');
  if (auth.user.role !== 'admin') throw forbidden('تغییر تنظیمات پایه فقط برای مدیر مجاز است.');

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const boardTrim = v.number('boardTrimMm', 'حاشیه برش مقوا', { required: true, min: 0, max: 200 });
  const lidClearance = v.number('lidClearanceMm', 'لقی درب', { required: true, min: 0, max: 200 });
  const coverTurnIn = v.number('coverTurnInMm', 'تا خوردگی روکش', { required: true, min: 0, max: 500 });
  const profit = v.number('defaultProfitPercent', 'درصد سود پیش‌فرض', { required: true, min: 0, max: 1000 });
  const tax = v.number('defaultTaxPercent', 'درصد مالیات پیش‌فرض', { required: true, min: 0, max: 100 });
  const validity = v.number('quoteValidityDays', 'مدت اعتبار پیش‌فاکتور', { required: true, min: 1, max: 365, integer: true });
  const companyName = v.string('companyName', 'نام شرکت', { required: true, min: 2, max: 150 });
  const companyPhone = v.string('companyPhone', 'تلفن شرکت', { max: 60 });
  const companyAddress = v.string('companyAddress', 'آدرس شرکت', { max: 300 });
  const companyNationalId = v.string('companyNationalId', 'شناسه ملی', { max: 40 });
  const companyNote = v.string('companyNote', 'توضیح سربرگ', { max: 500 });
  v.throwIfInvalid();

  const next: AppSettings = {
    boardTrimMm: boardTrim!,
    lidClearanceMm: lidClearance!,
    coverTurnInMm: coverTurnIn!,
    defaultProfitPercent: profit!,
    defaultTaxPercent: tax!,
    quoteValidityDays: Math.round(validity!),
    companyName: companyName!,
    companyPhone: companyPhone ?? '',
    companyAddress: companyAddress ?? '',
    companyNationalId: companyNationalId ?? '',
    companyNote: companyNote ?? '',
    updatedAt: nowIso(),
  };

  const previous = await loadSettings(c.env.DB);
  const values = settingsToRowValues(next);
  const timestamp = nowIso();

  const statements = SETTING_KEYS.map((key) =>
    c.env.DB.prepare(
      `INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(key, values[key], timestamp, auth.user.id),
  );
  await c.env.DB.batch(statements);

  const changes: Record<string, { from: string; to: string }> = {};
  const previousValues = settingsToRowValues(previous);
  for (const key of SETTING_KEYS) {
    if (previousValues[key] !== values[key]) {
      changes[SETTING_LABELS[key as SettingKey]] = { from: previousValues[key], to: values[key] };
    }
  }

  if (Object.keys(changes).length > 0) {
    await writeAudit(c.env.DB, {
      actorId: auth.user.id,
      actorName: auth.user.fullName,
      action: 'settings.update',
      entityType: 'app_settings',
      entityId: null,
      details: changes,
    });
  }

  return c.json({ ok: true, data: await loadSettings(c.env.DB) });
});

export default settings;
