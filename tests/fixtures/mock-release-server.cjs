/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
// اسکریپت node مستقل (CommonJS) — با `node tests/fixtures/mock-release-server.cjs <port> [dir]` اجرا می‌شود
// سرور mock برای تست‌های دانلود release (پروسهٔ جدا — تا spawnSync مسدودش نکند):
//   - /repos/<o>/<r>/releases/tags/<tag>  ← شبیه‌سازی GitHub API (digest از فایل واقعی محاسبه می‌شود)
//   - /files/<name>  → فایل‌ها از [dir] (بسته + .sha256 — دانلود asset)
//   - /owner/repo/tar.gz/<shaC> → 404
//   - /tiny/repo/tar.gz/<shaD>  → پاسخ خیلی کوچک
//   - غیر این‌ها → 500
// کنترل رفتار API با فایل [dir]/mock-override.json (در تست‌ها نوشته/حذف می‌شود):
//   { "tag_name": "...", "digest": "sha256:...", "omit_digest": true, "omit_asset": true }
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const shaC = 'c'.repeat(40), shaD = 'd'.repeat(40);
const staticDir = process.argv[3] || '';
const port = Number(process.argv[2] || 18101);

function readOverride() {
  if (!staticDir) return {};
  try {
    return JSON.parse(fs.readFileSync(path.join(staticDir, 'mock-override.json'), 'utf8'));
  } catch {
    return {};
  }
}

function releaseJson(tag) {
  const ov = readOverride();
  const sha = tag.startsWith('release-') ? tag.slice('release-'.length) : '';
  const pkg = `hiradbox-${sha}.tar.gz`;
  let digest = null;
  if (!ov.omit_digest) {
    if (typeof ov.digest === 'string') {
      digest = ov.digest;
    } else if (staticDir) {
      const file = path.join(staticDir, pkg);
      if (fs.existsSync(file)) {
        digest = `sha256:${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`;
      }
    }
  }
  const assets = ov.omit_asset
    ? []
    : [
        {
          name: pkg,
          digest,
          size: 0,
          browser_download_url: `http://127.0.0.1:${port}/files/${pkg}`,
        },
      ];
  return JSON.stringify({
    tag_name: ov.tag_name || tag,
    target_commitish: sha,
    assets,
  });
}

http.createServer((req, res) => {
  const url = req.url || '';
  const tagMatch = url.match(/^\/repos\/[^/]+\/[^/]+\/releases\/tags\/([^/?]+)$/);
  if (tagMatch) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(releaseJson(decodeURIComponent(tagMatch[1])));
    return;
  }
  if (staticDir && url.startsWith('/files/')) {
    // فقط basename — جلوی path traversal
    const name = path.basename(decodeURIComponent(url.slice('/files/'.length)));
    const file = path.join(staticDir, name);
    if (name && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': 'application/gzip' });
      fs.createReadStream(file).pipe(res);
      return;
    }
    res.writeHead(404); res.end('not found');
    return;
  }
  if (url === `/owner/repo/tar.gz/${shaC}`) { res.writeHead(404); res.end('not found'); }
  else if (url === `/tiny/repo/tar.gz/${shaD}`) { res.writeHead(200); res.end('tiny'); }
  else { res.writeHead(500); res.end(); }
}).listen(port, '127.0.0.1', () => {
  console.log('READY');
});
