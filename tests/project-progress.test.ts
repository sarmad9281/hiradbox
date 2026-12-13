import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, type TestClient } from './helpers/harness';

let client: TestClient;

beforeEach(() => {
  client = createClient();
});

afterEach(() => {
  client.close();
});

describe('گزارش موقت پیشرفت پروژه در پنل مالک', () => {
  it('بدون نشست قابل دریافت نیست', async () => {
    const response = await client.request('/api/project-progress');
    expect(response.status).toBe(401);
  });

  it('حساب اصلی snapshot فازها، مدل‌ها و تاریخچه را دریافت می‌کند', async () => {
    const primary = await client.setupAdmin();
    const response = await client.request('/api/project-progress', { cookie: primary.cookie });

    expect(response.status).toBe(200);
    expect(response.raw.headers.get('cache-control')).toContain('no-store');
    expect(response.data.data.totalPercent).toBeNull();
    expect(response.data.data.workstreams.find((item: { id: string }) => item.id === 'P0').percent).toBe(60);
    expect(response.data.data.workstreams.find((item: { id: string }) => item.id === 'P8').percent).toBe(80);
    expect(response.data.data.models).toHaveLength(11);
    expect(response.data.data.changes.length).toBeGreaterThan(0);
  });

  it('مدیر غیر اصلی حتی با نشست معتبر اجازه دریافت snapshot را ندارد', async () => {
    const primary = await client.setupAdmin();
    const manager = await client.createAdminWith(primary, 'progressmanager', []);
    const response = await client.request('/api/project-progress', { cookie: manager.cookie });

    expect(response.status).toBe(403);
    expect(response.data.error.message).toContain('حساب اصلی');
  });
});
