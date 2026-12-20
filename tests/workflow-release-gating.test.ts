import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// گیت release در web-ci.yml: انتشار عمومی به‌طور پیش‌فرض فقط روی push به main؛
// استثنای workflow_dispatch فقط برای شاخهٔ انتقال فعال و با input صریح مالک.
// این تست جلوی انتشار ناخواسته روی push شاخه‌های کاری و PR را می‌گیرد.

const REPO_ROOT = path.resolve(__dirname, '..');
const wf = readFileSync(path.join(REPO_ROOT, '.github/workflows/web-ci.yml'), 'utf8');

const EXPECTED = "(github.event_name == 'push' && github.ref == 'refs/heads/main') || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/arena/64101369-hiradbox' && inputs.publish_netafraz_release)";
const REF_MAIN = 'refs/heads/main';
const REF_BRANCH = 'refs/heads/arena/64101369-hiradbox';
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

describe('گیت release: push به main یا dispatch صریح برای انتشار Netafraz', () => {
  it.each(RELEASE_STEPS)('%s → شرط گیت محدود و صریح است', (name) => {
    expect(stepIf(name)).toBe(EXPECTED);
  });

  it.each(RELEASE_STEPS)(
    '%s → push@main و dispatch دستیِ شاخهٔ فعالِ با تأیید=true؛ push/PR/شاخهٔ دیگر=false',
    (name) => {
      const expr = stepIf(name);
      // حالت مثبت پیش‌فرض: push روی main
      expect(expr).toContain("github.event_name == 'push' && github.ref == 'refs/heads/main'");
      // push شاخهٔ کاری خودش به‌تنهایی هرگز release نمی‌سازد
      expect(expr).not.toMatch(/github.event_name == 'push' && github.ref == 'refs\/heads\/arena/);
      // استثنا فقط dispatch دستی روی شاخهٔ مجاز، با input صریح true
      expect(expr).toContain("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/arena/64101369-hiradbox' && inputs.publish_netafraz_release");
      // هیچ شرطی برای PR یا dispatch از شاخهٔ دیگر تعریف نشده است
      expect(expr).not.toContain("github.event_name == 'pull_request'");
      expect(expr).not.toContain("github.ref == 'refs/heads/develop'");
      expect(REF_MAIN).not.toBe(REF_BRANCH);
      expect(REF_PR).toBe('refs/pull/6/merge');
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
