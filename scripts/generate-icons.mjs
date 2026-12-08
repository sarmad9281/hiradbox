#!/usr/bin/env node
/**
 * تولید آیکون‌های PWA به صورت PNG بدون وابستگی خارجی.
 * اجرا: node scripts/generate-icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
    crc32.table = table;
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i += 1) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

/**
 * آیکون: پس‌زمینه سرمه‌ای تیره، یک مکعب/جعبه ساده با سه وجه و حروف "ه ب" به صورت گرافیکی
 */
function drawIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  const bg = [15, 23, 42]; // #0f172a
  const face1 = [59, 130, 246]; // #3b82f6
  const face2 = [37, 99, 235]; // #2563eb
  const face3 = [147, 197, 253]; // #93c5fd
  const line = [226, 232, 240];

  const set = (x, y, color) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    px[i] = color[0];
    px[i + 1] = color[1];
    px[i + 2] = color[2];
    px[i + 3] = 255;
  };

  // پس‌زمینه تمام‌صفحه (مناسب آیکون maskable)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) set(x, y, bg);
  }

  // مکعب ایزومتریک
  const cx = size / 2;
  const top = size * 0.22;
  const midY = size * 0.47;
  const bottom = size * 0.8;
  const halfW = size * 0.3;
  const inset = size * 0.16;

  for (let y = Math.floor(top); y < Math.floor(bottom); y += 1) {
    for (let x = Math.floor(cx - halfW); x < Math.floor(cx + halfW); x += 1) {
      if (y < midY) {
        const ty = (y - top) / (midY - top);
        const width = inset + (halfW - inset) * ty;
        if (x >= cx - width && x <= cx + width) {
          set(x, y, x < cx ? face3 : face1);
        }
      } else {
        const by = (y - midY) / (bottom - midY);
        const width = halfW - by * inset * 0.4;
        if (x >= cx - width && x <= cx + width) {
          set(x, y, x < cx ? face2 : face1);
        }
      }
    }
  }
  // خطوط لبه
  for (let y = Math.floor(top); y < Math.floor(bottom); y += 1) {
    set(Math.round(cx), y, line);
    if (y >= midY) {
      const by = (y - midY) / (bottom - midY);
      const width = halfW - by * inset * 0.4;
      set(Math.round(cx - width), y, line);
      set(Math.round(cx + width), y, line);
    } else {
      const ty = (y - top) / (midY - top);
      const width = inset + (halfW - inset) * ty;
      set(Math.round(cx - width), y, line);
      set(Math.round(cx + width), y, line);
    }
  }
  return px;
}

function encodePng(size) {
  const raw = drawIcon(size);
  const stride = size * 4;
  const withFilter = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    withFilter[y * (stride + 1)] = 0;
    raw.copy(withFilter, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: truecolor + alpha
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(withFilter, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL('../public/icons', import.meta.url), { recursive: true });
for (const size of [192, 512]) {
  const file = new URL(`../public/icons/icon-${size}.png`, import.meta.url);
  writeFileSync(file, encodePng(size));
  console.log(`generated public/icons/icon-${size}.png`);
}
writeFileSync(new URL('../public/icons/maskable-512.png', import.meta.url), encodePng(512));
console.log('generated public/icons/maskable-512.png');
