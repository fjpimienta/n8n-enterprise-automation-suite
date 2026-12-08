// Generates the dashboard PWA icons from the SVG sources in ./src.
// Usage: node generate.mjs            writes the files into the dashboard `public/` folder
//        node generate.mjs --check    renders in memory and fails if a committed file differs
// Output is deterministic: fixed renderer version (lockfile), fixed zlib level, no timestamps.
import { Resvg } from '@resvg/resvg-js';
import { deflateSync } from 'node:zlib';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '../../projects/dashboard/public/assets/images');
const faviconOut = join(outDir, 'favicon-v2.ico'); // inside assets/images: the demo build ignores that folder
const check = process.argv.includes('--check');

const colorSvg = readFileSync(join(here, 'src/icon.svg'), 'utf8');
const monoSvg = readFileSync(join(here, 'src/icon-monochrome.svg'), 'utf8');

/** Rasterizes an SVG to raw RGBA pixels at a square size. */
function raster(svg, size) {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: size }, shapeRendering: 2, imageRendering: 0 }).render();
  if (r.width !== size || r.height !== size) throw new Error(`unexpected size ${r.width}x${r.height}`);
  return r.pixels; // RGBA, straight alpha, length size*size*4
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** Encodes a PNG. `opaque` writes 8-bit RGB (no alpha channel at all) and refuses any non-opaque pixel. */
function png(rgba, size, opaque) {
  const bpp = opaque ? 3 : 4;
  const raw = Buffer.alloc(size * (size * bpp + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * bpp + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4;
      const d = y * (size * bpp + 1) + 1 + x * bpp;
      if (opaque) {
        if (rgba[s + 3] !== 255) throw new Error(`non-opaque pixel at ${x},${y} (alpha ${rgba[s + 3]})`);
        raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2];
      } else {
        raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2]; raw[d + 3] = rgba[s + 3];
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = opaque ? 2 : 6; // bit depth, colour type (2 = RGB, 6 = RGBA)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
/** ICO container holding PNG images (supported by every current browser). */
function ico(images) {
  const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const dirs = [];
  for (const { size, data } of images) {
    const d = Buffer.alloc(16);
    d[0] = size; d[1] = size; d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6);
    d.writeUInt32LE(data.length, 8); d.writeUInt32LE(offset, 12);
    dirs.push(d); offset += data.length;
  }
  return Buffer.concat([head, ...dirs, ...images.map((i) => i.data)]);
}

const files = new Map();
for (const [name, size] of [
  ['icon-v2-192x192.png', 192],
  ['icon-v2-512x512.png', 512],
  ['icon-v2-maskable-512x512.png', 512],
  ['apple-touch-icon-v2-180x180.png', 180],
]) {
  files.set(join(outDir, name), png(raster(colorSvg, size), size, true));
}
files.set(join(outDir, 'icon-v2-monochrome-512x512.png'), png(raster(monoSvg, 512), 512, false));
files.set(faviconOut, ico([16, 32, 48].map((size) => ({ size, data: png(raster(colorSvg, size), size, true) }))));

let drift = 0;
for (const [path, data] of files) {
  if (check) {
    if (!existsSync(path) || !readFileSync(path).equals(data)) { console.error(`DIFFERS: ${path}`); drift++; }
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    console.log(`wrote ${path} (${data.length} bytes)`);
  }
}
if (check) { if (drift) process.exit(1); console.log('All generated files match the committed ones.'); }
