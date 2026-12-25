import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  path.join(__dirname, '../netafraz/public_html/deploy-status.php'),
  'utf8',
);

describe('public deploy status page', () => {
  it('reads only the private deploy status file and disables caching', () => {
    expect(source).toContain("dirname(__DIR__) . '/var/status.json'");
    expect(source).toContain("header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0')");
    expect(source).toContain("header('Pragma: no-cache')");
  });

  it('whitelists harmless release metadata and escapes dynamic values', () => {
    for (const field of ['result', 'sha', 'tag', 'time', 'cronRemovalRequired']) {
      expect(source).toContain(`'${field}'`);
    }
    expect(source).toContain('htmlspecialchars($value');
    expect(source).not.toContain("'/var/logs/deploy.log'");
    expect(source).not.toContain("'config.local.php'");
    expect(source).not.toContain('password');
  });

  it('shows the last-result time in Iran time as a Jalali date', () => {
    expect(source).toContain("new DateTimeZone('Asia/Tehran')");
    expect(source).toContain('(به وقت ایران)');
    expect(source).toContain('dsToJalaali');
    expect(source).toContain('dsFaDigits');
  });

  it('tells the owner to remove the temporary Cron after success', () => {
    expect(source).toContain('انتشار با موفقیت انجام شده است');
    expect(source).toContain('job موقت را از DirectAdmin');
    expect(source).toContain('location.reload()');
  });
});
