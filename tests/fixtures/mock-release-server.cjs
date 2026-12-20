/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
// اسکریپت node مستقل (CommonJS) — با `node tests/fixtures/mock-release-server.cjs <port> [dir]` اجرا می‌شود
// سرور mock برای تست‌های دانلود release (پروسهٔ جدا — تا spawnSync مسدودش نکند):
//   - /files/<name>  → فایل‌ها از [dir] (بسته + .sha256 — e2e جریان Cron)
//   - /owner/repo/tar.gz/<shaC> → 404
//   - /tiny/repo/tar.gz/<shaD>  → پاسخ خیلی کوچک
//   - غیر این‌ها → 500
const http = require('http');
const fs = require('fs');
const path = require('path');
const shaC = 'c'.repeat(40), shaD = 'd'.repeat(40);
const staticDir = process.argv[3] || '';
http.createServer((req, res) => {
  const url = req.url || '';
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
}).listen(Number(process.argv[2] || 18101), '127.0.0.1', () => {
  console.log('READY');
});
