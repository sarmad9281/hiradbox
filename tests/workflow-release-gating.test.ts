import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// گیت release در web-ci.yml: انتشار عمومی به‌طور پیش‌فرض فقط روی push به main؛
// استثناهای شاخهٔ انتقال فقط با dispatch ورودی‌دار یا marker صریح در commit.
// این تست جلوی انتشار ناخواسته روی push شاخه‌های کاری و PR را می‌گیرد.

const REPO_ROOT = path.resolve(__dirname, '..');
const wf = readFileSync(path.join(REPO_ROOT, '.github/workflows/web-ci.yml'), 'utf8');

const EXPECTED = "(github.event_name == 'push' && github.ref == 'refs/heads/main') || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/arena/64101369-hiradbox' && inputs.publish_netafraz_release) || (github.event_name == 'push' && github.ref == 'refs/heads/arena/64101369-hiradbox' && contains(github.event.head_commit.message, '[publish-netafraz-release]'))";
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

describe('گیت release: push به main یا درخواست صریح انتشار Netafraz', () => {
  it.each(RELEASE_STEPS)('%s → شرط گیت محدود و صریح است', (name) => {
    expect(stepIf(name)).toBe(EXPECTED);
  });

  it.each(RELEASE_STEPS)(
    '%s → فقط شاخهٔ فعال با dispatch تأییدشده یا commit marker منتشر می‌شود',
    (name) => {
      const expr = stepIf(name);
      expect(expr).toContain("github.event_name == 'push' && github.ref == 'refs/heads/main'");
      expect(expr).toContain("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/arena/64101369-hiradbox' && inputs.publish_netafraz_release");
      expect(expr).toContain("github.event_name == 'push' && github.ref == 'refs/heads/arena/64101369-hiradbox' && contains(github.event.head_commit.message, '[publish-netafraz-release]')");
      expect(expr).not.toContain("github.ref == 'refs/heads/develop'");
      expect(expr).not.toContain("github.event_name == 'pull_request'");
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
