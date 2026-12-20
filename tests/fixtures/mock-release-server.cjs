/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
// اسکریپت node مستقل (CommonJS) — با `node tests/fixtures/mock-release-server.cjs <port>` اجرا می‌شود
// سرور mock برای تست‌های دانلود release (پروسهٔ جدا — تا spawnSync مسدودش نکند)
const http = require('http');
const shaC = 'c'.repeat(40), shaD = 'd'.repeat(40);
http.createServer((req, res) => {
  if (req.url === `/owner/repo/tar.gz/${shaC}`) { res.writeHead(404); res.end('not found'); }
  else if (req.url === `/tiny/repo/tar.gz/${shaD}`) { res.writeHead(200); res.end('tiny'); }
  else { res.writeHead(500); res.end(); }
}).listen(Number(process.argv[2] || 18101), '127.0.0.1', () => {
  console.log('READY');
});
