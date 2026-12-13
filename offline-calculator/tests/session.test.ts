/**
 * تست نشست دسترسی با bridge و ساعت mock (سند بازبینی §۱ تا §۳).
 *
 * چیزی اینجا به شبکه یا DOM وابسته نیست: trial بومی، مجوز ذخیره‌شده و گذشت
 * زمان شبیه‌سازی می‌شوند تا رفتار «restart»، «قفل بدون restart» و
 * «fail closed» قابل اثبات باشد.
 */
import { describe, expect, it, vi } from 'vitest';
import { createAccessSession, TRIAL_CORRUPT_MESSAGE, trialStatusFromNative } from '../src/app/lib/session';
import type { NativeBridge, NativeTrialStatus } from '../src/app/lib/native';
import { LOCAL_KEY } from '../src/app/lib/storage';
import type { DeviceIdProvider } from '../src/app/lib/device';
import type { LicenseState, LocalState } from '../src/app/lib/types';
import type { Clock } from '../src/app/lib/license';

const DEVICE_FINAL = 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-0000-1111';
const HOUR = 3600;

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

function mutableClock(startIso: string): Clock & { advance(ms: number): void; set(iso: string): void } {
  let now = new Date(startIso).getTime();
  return {
    now: () => new Date(now),
    advance: (ms: number) => {
      now += ms;
    },
    set: (iso: string) => {
      now = new Date(iso).getTime();
    },
  };
}

function license(overrides: Partial<LicenseState> = {}): LicenseState {
  return {
    licenseVersion: 1,
    licenseId: 'lic-restart',
    customerName: 'کارگاه نمونه',
    deviceId: DEVICE_FINAL,
    issuedAt: '2026-01-01T00:00:00Z',
    expiresAt: '2027-01-01T00:00:00Z',
    edition: 'standard',
    signature: 'x'.repeat(88),
    ...overrides,
  };
}

const fixedProvider: DeviceIdProvider = {
  nativeIdentity: async () => ({ finalDeviceId: DEVICE_FINAL, source: 'hardware' }),
};

interface BridgeOptions {
  trial?: NativeTrialStatus | null;
  verify?: (license: LicenseState) => { ok: boolean; reason: string };
  trialThrows?: boolean;
}

function mockBridge(options: BridgeOptions = {}): NativeBridge & { touches: number } {
  const trial =
    options.trial === undefined
      ? { state: 'active' as const, remaining_seconds: 20 * HOUR, started_at: 1_000_000, last_seen_at: 1_000_100 }
      : options.trial;
  const bridge = {
    available: true,
    touches: 0,
    deviceIdentity: async () => ({ finalDeviceId: DEVICE_FINAL, source: 'hardware' as const }),
    verifyLicense: async (value: LicenseState) => {
      const verdict = options.verify
        ? options.verify(value)
        : value.deviceId === DEVICE_FINAL
          ? { ok: true, reason: 'valid' }
          : { ok: false, reason: 'device-mismatch' };
      return {
        ok: verdict.ok,
        reason: verdict.reason as never,
        expiresAt: new Date(value.expiresAt),
        customerName: value.customerName,
      };
    },
    trialStatus: async () => {
      if (options.trialThrows) throw new Error('trial file unreadable');
      return trial;
    },
    trialTouch: async () => {
      bridge.touches += 1;
      if (options.trialThrows) throw new Error('trial file unreadable');
      return trial;
    },
  };
  return bridge;
}

function seedLocal(storage: ReturnType<typeof memoryStorage>, patch: Partial<LocalState>, now = '2026-03-01T08:00:00Z') {
  const trialStart = patch.trial?.startedAt ?? now;
  const state: LocalState = {
    schemaVersion: 1,
    installationId: 'install-1',
    deviceId: null,
    trial: { startedAt: trialStart, lastSeenAt: trialStart, expired: false },
    license: null,
    licenseVerifiedAt: null,
    ...patch,
  };
  storage.setItem(LOCAL_KEY, JSON.stringify(state));
}

describe('اصلاح ۱ — بررسی خودکار مجوز ذخیره‌شده هنگام راه‌اندازی', () => {
  it('مجوز معتبر ذخیره‌شده پس از restart بدون ورود دوباره فعال است', async () => {
    const storage = memoryStorage();
    seedLocal(storage, { license: license() });
    const bridge = mockBridge();

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-06-01T00:00:00Z'),
      deviceProvider: fixedProvider,
    });
    const snapshot = await session.start();

    expect(snapshot.phase).toBe('ready');
    expect(snapshot.access?.state).toBe('licensed');
    expect(snapshot.access?.canUseApp).toBe(true);
    expect(snapshot.access?.license?.customerName).toBe('کارگاه نمونه');
    session.dispose();
  });

  it('مجوز منقضی ذخیره‌شده پس از restart قفل می‌ماند', async () => {
    const storage = memoryStorage();
    seedLocal(storage, { license: license({ expiresAt: '2026-05-01T00:00:00Z' }) });
    // trial هم تمام شده تا صرفاً مجوز مبنای دسترسی باشد
    const bridge = mockBridge({
      trial: { state: 'expired', remaining_seconds: 0, started_at: 1_000_000, last_seen_at: 1_300_000 },
      verify: () => ({ ok: false, reason: 'expired' }),
    });

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-06-01T00:00:00Z'),
      deviceProvider: fixedProvider,
    });
    const snapshot = await session.start();

    expect(snapshot.access?.canUseApp).toBe(false);
    expect(snapshot.access?.license?.reason).toBe('expired');
    session.dispose();
  });

  it('مجوز صادرشده برای دستگاه دیگر پس از restart قفل می‌ماند', async () => {
    const storage = memoryStorage();
    seedLocal(storage, { license: license({ deviceId: 'OTHER-DEVICE-0000-0000-0000-0000-0000' }) });
    const bridge = mockBridge({
      trial: { state: 'expired', remaining_seconds: 0, started_at: 1_000_000, last_seen_at: 1_300_000 },
      verify: (value) =>
        value.deviceId === DEVICE_FINAL ? { ok: true, reason: 'valid' } : { ok: false, reason: 'device-mismatch' },
    });

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-06-01T00:00:00Z'),
      deviceProvider: fixedProvider,
    });
    const snapshot = await session.start();

    expect(snapshot.access?.canUseApp).toBe(false);
    expect(snapshot.access?.license?.reason).toBe('device-mismatch');
    session.dispose();
  });

  it('تا پایان بررسی، وضعیت loading است و دسترسی null (محاسبه‌گر نمایش داده نمی‌شود)', async () => {
    const storage = memoryStorage();
    seedLocal(storage, { license: license() });

    let releaseTrial: (value: NativeTrialStatus) => void = () => undefined;
    const pending = new Promise<NativeTrialStatus>((resolve) => {
      releaseTrial = resolve;
    });
    const bridge = mockBridge();
    bridge.trialStatus = () => pending;

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-06-01T00:00:00Z'),
      deviceProvider: fixedProvider,
    });

    const started = session.start();
    const during = session.snapshot();
    expect(during.phase).toBe('loading');
    expect(during.access).toBeNull();

    releaseTrial({ state: 'active', remaining_seconds: 10 * HOUR, started_at: 1_000_000, last_seen_at: 1_000_100 });
    const after = await started;
    expect(after.phase).toBe('ready');
    expect(after.access?.state).toBe('licensed');
    session.dispose();
  });

  it('در پیش‌نمایش مرورگر مجوز ذخیره‌شده پذیرفته نمی‌شود (امضا قابل بررسی نیست)', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {
      license: license(),
      trial: { startedAt: '2026-03-01T08:00:00Z', lastSeenAt: '2026-03-01T08:00:00Z', expired: false },
    });
    const browser = mockBridge({ trial: null });
    browser.available = false;

    const session = createAccessSession({
      bridge: browser,
      storage,
      clock: mutableClock('2026-03-01T09:00:00Z'),
    });
    const snapshot = await session.start();

    expect(snapshot.preview).toBe(true);
    expect(snapshot.trialSource).toBe('local');
    expect(snapshot.access?.state).toBe('trial');
    expect(snapshot.access?.license?.ok).toBe(false);
    session.dispose();
  });
});

describe('اصلاح ۲ — مرجع بومی trial', () => {
  it('trial بومی با ۲۰ ساعت باقی‌مانده بر localStorage تازه مقدم است', async () => {
    const storage = memoryStorage();
    // localStorage تازه: trial همین حالا شروع شده (۷۲ ساعت)
    seedLocal(storage, {}, '2026-03-01T08:00:00Z');
    const bridge = mockBridge({
      trial: { state: 'active', remaining_seconds: 20 * HOUR, started_at: 1_000_000, last_seen_at: 1_000_100 },
    });

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-03-01T08:00:00Z'),
      deviceProvider: fixedProvider,
    });
    const snapshot = await session.start();

    expect(snapshot.trialSource).toBe('native');
    expect(snapshot.access?.state).toBe('trial');
    expect(Math.round((snapshot.access?.trial.remainingMs ?? 0) / 3_600_000)).toBe(20);
    // زمان شروع واقعی بومی (۱_۰۰۰_۰۰۰ ثانیه) نه زمان localStorage
    expect(snapshot.access?.trial.startedAt.getTime()).toBe(1_000_000 * 1000);
    session.dispose();
  });

  it('trial بومی با remaining ۰ (expired) حتی با localStorage تازه قفل است', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {}, '2026-03-01T08:00:00Z');
    const bridge = mockBridge({ trial: { state: 'expired', remaining_seconds: 0, started_at: 1_000_000, last_seen_at: 1_300_000 } });

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-03-01T08:00:00Z'),
      deviceProvider: fixedProvider,
    });
    const snapshot = await session.start();

    expect(snapshot.access?.canUseApp).toBe(false);
    expect(snapshot.access?.state).toBe('trial-expired');
    session.dispose();
  });

  it('clock rollback بومی قفل می‌کند', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const bridge = mockBridge({ trial: { state: 'clock-rollback', remaining_seconds: 0, started_at: 1_000_000, last_seen_at: 1_500_000 } });

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-03-01T08:00:00Z'),
      deviceProvider: fixedProvider,
    });
    const snapshot = await session.start();

    expect(snapshot.access?.canUseApp).toBe(false);
    expect(snapshot.access?.message).toContain('عقب');
    session.dispose();
  });

  it('خطای خواندن فایل trial موجود → fail closed و بدون صدور trial تازه', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const bridge = mockBridge({ trialThrows: true });

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-03-01T08:00:00Z'),
      deviceProvider: fixedProvider,
    });
    const snapshot = await session.start();

    expect(snapshot.phase).toBe('trial-unavailable');
    expect(snapshot.access?.canUseApp).toBe(false);
    expect(snapshot.error).toBe(TRIAL_CORRUPT_MESSAGE);
    session.dispose();
  });

  it('پاسخ corrupt از Rust هم fail closed است', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const bridge = mockBridge({ trial: { state: 'corrupt', remaining_seconds: 0, started_at: 0, last_seen_at: 0, error: true } });

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-03-01T08:00:00Z'),
      deviceProvider: fixedProvider,
    });
    const snapshot = await session.start();

    expect(snapshot.access?.canUseApp).toBe(false);
    expect(snapshot.error).toBe(TRIAL_CORRUPT_MESSAGE);
    session.dispose();
  });

  it('خرابی trial مجوز امضاشده معتبر را از کار نمی‌اندازد', async () => {
    const storage = memoryStorage();
    seedLocal(storage, { license: license() });
    const bridge = mockBridge({
      trial: { state: 'corrupt', remaining_seconds: 0, started_at: 0, last_seen_at: 0, error: true },
    });
    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-03-01T08:00:00Z'),
      deviceProvider: fixedProvider,
    });

    const snapshot = await session.start();
    expect(snapshot.phase).toBe('trial-unavailable');
    expect(snapshot.access?.state).toBe('licensed');
    expect(snapshot.access?.canUseApp).toBe(true);
    session.dispose();
  });

  it('تبدیل ثانیه‌های بومی به مدل UI درست است', () => {
    const status = trialStatusFromNative({
      state: 'active',
      remaining_seconds: 2 * HOUR,
      started_at: 1_700_000_000,
      last_seen_at: 1_700_001_000,
    });
    expect(status.remainingMs).toBe(2 * HOUR * 1000);
    expect(status.startedAt.getTime()).toBe(1_700_000_000 * 1000);
    expect(status.expiresAt.getTime() - status.startedAt.getTime()).toBe(72 * HOUR * 1000);
  });
});

describe('اصلاح ۳ — قفل‌شدن بدون restart', () => {
  it('با گذشت زمان trial بدون restart قفل می‌شود (timer تزریق‌شده)', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const clock = mutableClock('2026-03-01T08:00:00Z');
    const ticks: (() => void)[] = [];
    // ۴۳ ساعت باقی‌مانده
    let remaining = 43 * HOUR;
    const bridge = mockBridge({ trial: { state: 'active', remaining_seconds: remaining, started_at: 1_000_000, last_seen_at: 1_000_100 } });
    bridge.trialTouch = async () => ({
      state: remaining > 0 ? 'active' : 'expired',
      remaining_seconds: Math.max(0, remaining),
      started_at: 1_000_000,
      last_seen_at: 1_000_100,
    });

    const session = createAccessSession({
      bridge,
      storage,
      clock,
      deviceProvider: fixedProvider,
      refreshMs: 30_000,
      schedule: (tick) => {
        ticks.push(tick);
        return () => undefined;
      },
    });
    await session.start();
    expect(session.snapshot().access?.canUseApp).toBe(true);

    // ۴۳ ساعت بعد: بدون restart
    remaining = 0;
    clock.advance(43 * HOUR * 1000);
    await ticks[0]();
    const after = session.snapshot();

    expect(after.access?.canUseApp).toBe(false);
    expect(after.access?.state).toBe('trial-expired');
    session.dispose();
  });

  it('انقضای مجوز در همان نشست قفل می‌کند (بدون restart)', async () => {
    const storage = memoryStorage();
    seedLocal(storage, { license: license({ expiresAt: '2026-06-01T01:00:00Z' }) });
    const clock = mutableClock('2026-06-01T00:00:00Z');
    // trial تمام شده؛ پس قفل فقط به مجوز وابسته است
    const bridge = mockBridge({
      trial: { state: 'expired', remaining_seconds: 0, started_at: 1_000_000, last_seen_at: 1_300_000 },
    });
    const ticks: (() => void)[] = [];

    const session = createAccessSession({
      bridge,
      storage,
      clock,
      deviceProvider: fixedProvider,
      schedule: (tick) => {
        ticks.push(tick);
        return () => undefined;
      },
    });
    await session.start();
    expect(session.snapshot().access?.state).toBe('licensed');

    clock.advance(2 * HOUR * 1000);
    await ticks[0]();
    const after = session.snapshot();

    expect(after.access?.canUseApp).toBe(false);
    expect(after.access?.message).toContain('به پایان رسید');
    session.dispose();
  });

  it('اگر trial هنوز فعال باشد، انقضای مجوز فقط وضعیت مجوز را برمی‌دارد (قفل نمی‌شود)', async () => {
    const storage = memoryStorage();
    seedLocal(storage, { license: license({ expiresAt: '2026-06-01T01:00:00Z' }) });
    const clock = mutableClock('2026-06-01T00:00:00Z');
    const ticks: (() => void)[] = [];
    const session = createAccessSession({
      bridge: mockBridge(),
      storage,
      clock,
      deviceProvider: fixedProvider,
      schedule: (tick) => {
        ticks.push(tick);
        return () => undefined;
      },
    });
    await session.start();
    expect(session.snapshot().access?.state).toBe('licensed');

    clock.advance(2 * HOUR * 1000);
    await ticks[0]();

    const after = session.snapshot();
    expect(after.access?.state).toBe('trial');
    expect(after.access?.canUseApp).toBe(true);
    session.dispose();
  });

  it('rollback ساعت در refresh بعدی قفل می‌کند', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const clock = mutableClock('2026-03-01T08:00:00Z');
    const ticks: (() => void)[] = [];
    const bridge = mockBridge({ trial: { state: 'active', remaining_seconds: 40 * HOUR, started_at: 1_000_000, last_seen_at: 1_000_100 } });

    const session = createAccessSession({
      bridge,
      storage,
      clock,
      deviceProvider: fixedProvider,
      schedule: (tick) => {
        ticks.push(tick);
        return () => undefined;
      },
    });
    await session.start();
    expect(session.snapshot().access?.canUseApp).toBe(true);

    // بومی می‌گوید ساعت عقب رفته
    bridge.trialTouch = async () => ({ state: 'clock-rollback', remaining_seconds: 0, started_at: 1_000_000, last_seen_at: 1_400_000 });
    await ticks[0]();

    expect(session.snapshot().access?.canUseApp).toBe(false);
    session.dispose();
  });

  it('timer هنگام dispose پاک می‌شود', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const clear = vi.fn();
    const bridge = mockBridge();

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-03-01T08:00:00Z'),
      deviceProvider: fixedProvider,
      schedule: () => clear,
    });
    await session.start();
    session.dispose();

    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('در Tauri بازبینی از trial_touch استفاده می‌کند (last_seen_at به‌روز می‌شود)', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const ticks: (() => void)[] = [];
    const bridge = mockBridge();

    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-03-01T08:00:00Z'),
      deviceProvider: fixedProvider,
      schedule: (tick) => {
        ticks.push(tick);
        return () => undefined;
      },
    });
    await session.start();
    await ticks[0]();

    expect(bridge.touches).toBeGreaterThan(0);
    session.dispose();
  });
});

describe('فعال‌سازی', () => {
  it('مجوز نامعتبر پیام فارسی می‌دهد و ذخیره نمی‌شود', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const bridge = mockBridge({ verify: () => ({ ok: false, reason: 'bad-signature' }) });
    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-06-01T00:00:00Z'),
      deviceProvider: fixedProvider,
    });
    await session.start();

    const message = await session.activate(license());
    expect(message).toContain('امضای مجوز معتبر نیست');
    expect(session.snapshot().access?.state).toBe('trial');
    session.dispose();
  });

  it('مجوز معتبر فعال می‌شود و در storage ذخیره می‌گردد', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const bridge = mockBridge();
    const session = createAccessSession({
      bridge,
      storage,
      clock: mutableClock('2026-06-01T00:00:00Z'),
      deviceProvider: fixedProvider,
    });
    await session.start();

    expect(await session.activate(license())).toBeNull();
    expect(session.snapshot().access?.state).toBe('licensed');
    expect(JSON.parse(storage.getItem(LOCAL_KEY) ?? '{}').license.licenseId).toBe('lic-restart');
    session.dispose();
  });
});

describe('شناسه دستگاه (اصلاح ۵)', () => {
  it('شناسه نهایی بومی بدون هش دوباره استفاده می‌شود', async () => {
    const storage = memoryStorage();
    seedLocal(storage, {});
    const session = createAccessSession({
      bridge: mockBridge(),
      storage,
      clock: mutableClock('2026-06-01T00:00:00Z'),
    });
    const snapshot = await session.start();

    expect(snapshot.device?.deviceId).toBe(DEVICE_FINAL);
    expect(snapshot.device?.source).toBe('hardware');
    session.dispose();
  });
});
