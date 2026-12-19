// 개발용: 접속 주소 QR 이미지(PNG)를 만든다.  실행: node tools/make-qr.mjs [주소]
// 앱과 같은 vendor/qrcode-generator 를 쓰고, PNG는 Node 기본 기능(zlib)으로 직접 만든다.
import qrcode from '../vendor/qrcode-generator/qrcode.mjs';
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'https://hoonseop.github.io/easy-glass/';
const out = path.join(root, 'qr', 'easy-glass.png');

const qr = qrcode(0, 'M');
qr.addData(url);
qr.make();
const n = qr.getModuleCount();
const scale = 16;
const quiet = 4;
const size = (n + quiet * 2) * scale;

// 흑백(8비트 회색조) 픽셀
const raw = Buffer.alloc((size + 1) * size);
for (let y = 0; y < size; y++) {
  raw[y * (size + 1)] = 0; // 필터 없음
  for (let x = 0; x < size; x++) {
    const mx = Math.floor(x / scale) - quiet;
    const my = Math.floor(y / scale) - quiet;
    const dark = mx >= 0 && my >= 0 && mx < n && my < n && qr.isDark(my, mx);
    raw[y * (size + 1) + 1 + x] = dark ? 0 : 255;
  }
}

const crcTable = Array.from({ length: 256 }, (_, k) => {
  let c = k;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(out, png);
console.log(`wrote ${path.relative(root, out)} (${size}x${size}) for ${url}`);
