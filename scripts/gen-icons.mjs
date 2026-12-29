// Generates the MuseSync app icons (PNG + ICO) without external dependencies.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src-tauri", "icons");
mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(size, pixels) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

// Palette: violet -> teal -> pink, dark rounded square with a soft rim glow.
function sampleColor(x, y) {
  const cx = x - 0.5;
  const cy = y - 0.5;
  const r = Math.sqrt(cx * cx + cy * cy);
  const ang = (Math.atan2(cy, cx) + Math.PI) / (Math.PI * 2);
  // rounded square mask
  const bx = Math.max(Math.abs(cx) - 0.34, 0);
  const by = Math.max(Math.abs(cy) - 0.34, 0);
  const boxDist = Math.sqrt(bx * bx + by * by) - 0.11;
  const alpha = 1 - smooth(boxDist / 0.02);
  // base dark background
  let R = 14, G = 12, B = 24;
  // rim glow
  const rim = Math.exp(-Math.pow((r - 0.36) / 0.075, 2));
  const t = ang;
  const c1 = [124, 92, 255];
  const c2 = [25, 227, 192];
  const c3 = [255, 95, 162];
  let col;
  if (t < 0.5) {
    const k = t / 0.5;
    col = [lerp(c1[0], c2[0], k), lerp(c1[1], c2[1], k), lerp(c1[2], c2[2], k)];
  } else {
    const k = (t - 0.5) / 0.5;
    col = [lerp(c2[0], c3[0], k), lerp(c2[1], c3[1], k), lerp(c2[2], c3[2], k)];
  }
  const glow = rim * 0.95;
  R = R + (col[0] - R) * glow;
  G = G + (col[1] - G) * glow;
  B = B + (col[2] - B) * glow;
  // inner soft light
  const inner = Math.exp(-Math.pow(r / 0.16, 2)) * 0.35;
  R += 160 * inner;
  G += 120 * inner;
  B += 255 * inner;
  // centre dot
  const dot = 1 - smooth((r - 0.045) / 0.012);
  R = lerp(R, 255, dot * 0.95);
  G = lerp(G, 250, dot * 0.95);
  B = lerp(B, 255, dot * 0.95);
  return [Math.min(255, R) | 0, Math.min(255, G) | 0, Math.min(255, B) | 0, Math.round(alpha * 255)];
}

function renderPng(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const ss = 3;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = (x + (sx + 0.5) / ss) / size;
          const py = (y + (sy + 0.5) / ss) / size;
          const c = sampleColor(px, py);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      const n = ss * ss;
      const alpha = a / n;
      const i = (y * size + x) * 4;
      if (a > 0) {
        pixels[i] = Math.round(r / a);
        pixels[i + 1] = Math.round(g / a);
        pixels[i + 2] = Math.round(b / a);
      }
      pixels[i + 3] = Math.round(alpha);
    }
  }
  return encodePng(size, pixels);
}

const png32 = renderPng(32);
const png128 = renderPng(128);
const png256 = renderPng(256);
writeFileSync(join(outDir, "32x32.png"), png32);
writeFileSync(join(outDir, "128x128.png"), png128);
writeFileSync(join(outDir, "128x128@2x.png"), png256);

function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16;
  const dirEntries = [];
  for (const { size, data } of entries) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e[2] = 0;
    e[3] = 0;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    dirEntries.push(e);
    offset += data.length;
  }
  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.data)]);
}

writeFileSync(
  join(outDir, "icon.ico"),
  buildIco([
    { size: 16, data: renderPng(16) },
    { size: 32, data: png32 },
    { size: 48, data: renderPng(48) },
    { size: 256, data: png256 },
  ])
);
console.log("icons written to", outDir);
