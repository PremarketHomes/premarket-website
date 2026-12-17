/**
 * QR code as a PNG image (for emails, where SVG is not shown), drawn by Premarket itself from utils/qrCode.js: the
 * encoded link is never sent to a third-party image service. Server-only (node:zlib). Greyscale, 8 bits per pixel.
 */
import { deflateSync } from 'node:zlib';
import { encodeQr } from '../../utils/qrCode';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** PNG bytes of the QR code for `text`: `scale` pixels per module, `border` quiet-zone modules. */
export function qrPng(text, { scale = 8, border = 4, ecc = 'M' } = {}) {
  const qr = encodeQr(text, { ecc });
  const modules = qr.size + border * 2;
  const px = modules * scale;
  const rows = Buffer.alloc((px + 1) * px, 0xff);
  for (let y = 0; y < px; y += 1) {
    const rowStart = y * (px + 1);
    rows[rowStart] = 0; // filter: none
    const my = Math.floor(y / scale) - border;
    for (let x = 0; x < px; x += 1) {
      const mx = Math.floor(x / scale) - border;
      if (mx >= 0 && my >= 0 && mx < qr.size && my < qr.size && qr.isDark(mx, my)) rows[rowStart + 1 + x] = 0x00;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(px, 0);
  ihdr.writeUInt32BE(px, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
