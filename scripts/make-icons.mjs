// Generates the PWA icons in public/icons/ (run: node scripts/make-icons.mjs).
// No dependencies: a tiny PNG encoder (zlib deflate + CRC32) draws an
// isometric emerald cube on the app's dark background at 192, 512 and a
// full-bleed 512 maskable icon. The generated PNGs are committed, so the build
// does not need this script.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = new URL("../public/icons/", import.meta.url);

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(
      raw,
      y * stride + 1
    );
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Point-in-convex-quad test (consistent winding). */
function inQuad(px, py, quad) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = quad[i];
    const [bx, by] = quad[(i + 1) % 4];
    const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (cross === 0) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function roundedRectMask(px, py, size, radius) {
  const r = radius;
  const x = Math.min(px, size - 1 - px);
  const y = Math.min(py, size - 1 - py);
  if (x >= r || y >= r) return 1;
  const dx = r - x;
  const dy = r - y;
  return dx * dx + dy * dy <= r * r ? 1 : 0;
}

/** Render one icon: dark rounded (or full-bleed) tile + isometric cube. */
function renderIcon(size, maskable) {
  const rgba = new Uint8Array(size * size * 4);
  const bg = [9, 9, 11];
  const top = [52, 211, 153];
  const left = [16, 185, 129];
  const right = [5, 150, 105];

  const cx = size / 2;
  const cy = size / 2;
  const R = size * (maskable ? 0.27 : 0.31);
  const dx = R * 0.866;
  const T = [cx, cy - R];
  const UR = [cx + dx, cy - R / 2];
  const LR = [cx + dx, cy + R / 2];
  const B = [cx, cy + R];
  const LL = [cx - dx, cy + R / 2];
  const UL = [cx - dx, cy - R / 2];
  const C = [cx, cy];
  const faces = [
    { quad: [T, UR, C, UL], color: top },
    { quad: [UL, C, B, LL], color: left },
    { quad: [UR, LR, B, C], color: right },
  ];
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      const mask = maskable ? 1 : roundedRectMask(x, y, size, radius);
      if (!mask) continue; // transparent outside the rounded tile
      let color = bg;
      for (const face of faces) {
        if (inQuad(x + 0.5, y + 0.5, face.quad)) {
          color = face.color;
          break;
        }
      }
      rgba[o] = color[0];
      rgba[o + 1] = color[1];
      rgba[o + 2] = color[2];
      rgba[o + 3] = 255;
    }
  }
  return encodePng(size, size, rgba);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(new URL("icon-192.png", OUT), renderIcon(192, false));
writeFileSync(new URL("icon-512.png", OUT), renderIcon(512, false));
writeFileSync(new URL("icon-maskable-512.png", OUT), renderIcon(512, true));
console.log("Wrote public/icons/icon-192.png, icon-512.png, icon-maskable-512.png");
