import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// گیت release در web-ci.yml: انتشار عمومی و E2E فقط هنگام push به main.
// این تست شرط را از خودِ فایل workflow می‌خواند و برای رویدادهای مختلف ارزیابی می‌کند
// تا push شاخه‌های کاری هرگز Release عمومی نسازد.

const REPO_ROOT = path.resolve(__dirname, '..');
const wf = readFileSync(path.join(REPO_ROOT, '.github/workflows/web-ci.yml'), 'utf8');

const EXPECTED = "github.event_name == 'push' && github.ref == 'refs/heads/main'";
const REF_MAIN = 'refs/heads/main';
const REF_BRANCH = 'refs/heads/arena/3aa7c26c-hiradbox';
const REF_PR = 'refs/pull/6/merge';

const RELEASE_STEPS = [
  'Publish package as GitHub Release (immutable asset)',
  'E2E install from GitHub Release + rollback (transfer rehearsal)',
];

/** شرط `if:` یک step را از workflow می‌خواند */
function stepIf(stepName: string): string {
  const at = wf.indexOf(`- name: ${stepName}`);
  if (at < 0) throw new Error(`step not found: ${stepName}`);
  const m = wf.slice(at, at + 1200).match(/^\s+if:\s*(.+)$/m);
  if (!m) throw new Error(`no if: condition on step: ${stepName}`);
  return m[1].trim();
}

/** ارزیابی شرط دقیقاً به شکل `github.event_name == 'x' && github.ref == 'y'` */
function evalCond(expr: string, ev: string, ref: string): boolean {
  const m = expr.match(/^github\.event_name == '([^']+)' && github\.ref == '([^']+)'$/);
  if (!m) throw new Error(`unexpected condition shape: ${expr}`);
  return ev === m[1] && ref === m[2];
}

describe('گیت release: فقط push به refs/heads/main', () => {
  it.each(RELEASE_STEPS)('%s → شرط دقیقاً push به main است', (name) => {
    expect(stepIf(name)).toBe(EXPECTED);
  });

  it.each(RELEASE_STEPS)(
    '%s → push@main=true؛ push@شاخه کاری=false؛ push@رشته دیگر=false؛ PR=false',
    (name) => {
      const expr = stepIf(name);
      // حالت مثبت: فقط push روی main
      expect(evalCond(expr, 'push', REF_MAIN)).toBe(true);
      // حالت منفی: push شاخه‌های کاری (از جمله شاخهٔ این session)
      expect(evalCond(expr, 'push', REF_BRANCH)).toBe(false);
      expect(evalCond(expr, 'push', 'refs/heads/develop')).toBe(false);
      // PR (event غیر از push) حتی اگر ref اصلی باشد
      expect(evalCond(expr, 'pull_request', REF_MAIN)).toBe(false);
      expect(evalCond(expr, 'pull_request', REF_PR)).toBe(false);
    },
  );

  it('کل workflow فقط یک gh release create دارد و همان، همان commit را منتشر می‌کند', () => {
    const creates = wf.match(/gh release create/g) ?? [];
    expect(creates.length).toBe(1);
    // نام برچسب و asset از SHA همین رویداد است — نه شاخه، نه commit دیگر
    expect(wf).toContain('TAG="release-${GITHUB_SHA}"');
    expect(wf).toContain('ASSET="dist-release/hiradbox-${GITHUB_SHA}.tar.gz"');
  });
});
