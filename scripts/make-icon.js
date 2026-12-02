/**
 * Generate build/icon.ico for the NSIS installer.
 *
 * The mark follows the user-supplied logo idea in local/logo idea.png: a glass
 * charcoal tile, an off-white broken ring open on the right, and a play
 * triangle inside it. Colours come from the design tokens in
 * src/renderer/styles/globals.css; the shape uses capsule-capped ring ends and
 * a rounded play triangle, with ring and play centred on the tile.
 *
 * Drawn from code with 4x supersampling so every icon size stays smooth, with
 * no external dependencies or binary assets in the repo.
 *
 * Usage: node scripts/make-icon.js
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZES = [16, 24, 32, 48, 64, 128, 256];
const SS = 4; // supersampling factor

/** Signed distance from a point to a rounded rectangle, in pixels. */
function roundedRectDistance(x, y, w, h, radius) {
  const halfW = w / 2;
  const halfH = h / 2;
  const dx = Math.abs(x - halfW) - (halfW - radius);
  const dy = Math.abs(y - halfH) - (halfH - radius);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  return outside + Math.min(Math.max(dx, dy), 0) - radius;
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const length = vx * vx + vy * vy || 1;
  const t = clamp((wx * vx + wy * vy) / length, 0, 1);
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

/** Signed distance to a triangle: negative inside. */
function triangleSdf(px, py, p0, p1, p2) {
  const distance = Math.min(
    segmentDistance(px, py, p0[0], p0[1], p1[0], p1[1]),
    segmentDistance(px, py, p1[0], p1[1], p2[0], p2[1]),
    segmentDistance(px, py, p2[0], p2[1], p0[0], p0[1])
  );
  const side = (a, b) => (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
  const s0 = side(p0, p1);
  const s1 = side(p1, p2);
  const s2 = side(p2, p0);
  const inside = (s0 >= 0 && s1 >= 0 && s2 >= 0) || (s0 <= 0 && s1 <= 0 && s2 <= 0);
  return inside ? -distance : distance;
}

function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}

function mix(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function lighten(colour, amount) {
  return [
    colour[0] + (255 - colour[0]) * amount,
    colour[1] + (255 - colour[1]) * amount,
    colour[2] + (255 - colour[2]) * amount,
  ];
}

/**
 * Palette, mirrored from src/renderer/styles/globals.css:
 * surface-1 to a shade below bg for the tile, text-primary to a mid grey for
 * the ring, white to a cool light grey for the play triangle.
 */
const PALETTE = {
  tileTop: [44, 54, 68], // above --color-surface-1 #222A35
  tileBottom: [17, 22, 29], // below --color-bg #161B22
  ringTop: [243, 245, 248], // --color-text-primary #F3F5F8
  ringBottom: [200, 208, 218], // between text-primary and text-secondary
  playTop: [255, 255, 255],
  playBottom: [214, 222, 232],
};

/** Geometry, as fractions of the icon size. */
const GEOMETRY = {
  tileRadius: 0.225,
  ringRadius: 0.305,
  ringStroke: 0.082,
  gap: 0.36, // radians, half the opening on the right
  playWidth: 0.17,
  playHeight: 0.21,
  playRound: 0.022,
  // Optical centring: a triangle's mass sits left of its bounding box and the
  // ring opens on the right, so the glyph is nudged right of the tile centre.
  playOffsetX: 0.02,
  gloss: 0.1,
};

/** Render one size to an RGBA buffer. */
function render(size) {
  const big = size * SS;
  const out = Buffer.alloc(size * size * 4);
  const acc = new Float64Array(size * size * 4);

  const radius = big * GEOMETRY.tileRadius;
  const cx = big * 0.5;
  const cy = big * 0.5;
  const ringRadius = big * GEOMETRY.ringRadius;
  const halfStroke = (big * GEOMETRY.ringStroke) / 2;
  const gap = GEOMETRY.gap;

  const capX = cx + ringRadius * Math.cos(gap);
  const capTopY = cy - ringRadius * Math.sin(gap);
  const capBottomY = cy + ringRadius * Math.sin(gap);

  // Ring is centred on the tile; the play glyph takes a small optical offset.
  const playCentreX = cx + big * GEOMETRY.playOffsetX;
  const playWidth = big * GEOMETRY.playWidth;
  const playHeight = big * GEOMETRY.playHeight;
  const playRound = big * GEOMETRY.playRound;
  const p0 = [playCentreX - playWidth / 2, cy - playHeight / 2];
  const p1 = [playCentreX - playWidth / 2, cy + playHeight / 2];
  const p2 = [playCentreX + playWidth / 2, cy];

  for (let sy = 0; sy < big; sy++) {
    for (let sx = 0; sx < big; sx++) {
      const px = sx + 0.5;
      const py = sy + 0.5;
      const dist = roundedRectDistance(px, py, big, big, radius);
      if (dist > 0) continue;

      const nx = px / big;
      const ny = py / big;
      let colour = mix(PALETTE.tileTop, PALETTE.tileBottom, ny);

      // Glass: top-down gloss, diagonal sheen and an inner rim highlight.
      const gloss = clamp(1 - (ny - 0.02) / 0.6, 0, 1);
      colour = lighten(colour, GEOMETRY.gloss * gloss * gloss);
      colour = lighten(colour, 0.03 * clamp((nx - ny) * 0.5 + 0.5, 0, 1));
      const rim = clamp(1 - (-dist / big) / 0.014, 0, 1);
      colour = lighten(colour, 0.22 * rim * (0.35 + 0.65 * (1 - ny)));

      // Ring: arcs left of the opening plus round caps on both ends.
      const dx = px - cx;
      const dy = py - cy;
      const angle = Math.atan2(dy, dx);
      const onArc =
        Math.abs(angle) >= gap &&
        Math.abs(Math.hypot(dx, dy) - ringRadius) <= halfStroke;
      const inCaps =
        Math.hypot(px - capX, py - capTopY) <= halfStroke ||
        Math.hypot(px - capX, py - capBottomY) <= halfStroke;
      if (onArc || inCaps) {
        colour = lighten(mix(PALETTE.ringTop, PALETTE.ringBottom, ny), 0.06 * (1 - ny));
      }

      if (triangleSdf(px, py, p0, p1, p2) <= playRound) {
        colour = mix(PALETTE.playTop, PALETTE.playBottom, ny);
      }

      const i = (Math.floor(sy / SS) * size + Math.floor(sx / SS)) * 4;
      acc[i] += colour[0];
      acc[i + 1] += colour[1];
      acc[i + 2] += colour[2];
      acc[i + 3] += 255;
    }
  }

  // Average the supersampled samples. Samples outside the rounded box leave
  // the alpha at 0, which is what produces the antialiased corner.
  const perPixel = SS * SS;
  for (let p = 0; p < size * size; p++) {
    const i = p * 4;
    const alpha = acc[i + 3] / perPixel;
    if (alpha === 0) continue;

    // Un-premultiply so the colour stays correct on partially covered pixels.
    const coverage = acc[i + 3] / 255;
    out[i] = Math.round(acc[i] / coverage);
    out[i + 1] = Math.round(acc[i + 1] / coverage);
    out[i + 2] = Math.round(acc[i + 2] / coverage);
    out[i + 3] = Math.round(alpha);
  }

  return out;
}

// ---------------------------------------------------------------------------
// PNG encoding
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // no interlace

  // Each scanline is prefixed with filter type 0 (None).
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// ICO container
// ---------------------------------------------------------------------------

function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  let offset = 6 + images.length * 16;

  for (const { size, png } of images) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size; // width, 0 means 256
    entry[1] = size >= 256 ? 0 : size; // height
    entry[2] = 0; // palette size
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

// ---------------------------------------------------------------------------

const images = SIZES.map((size) => ({ size, png: encodePng(size, render(size)) }));

const outDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(outDir, { recursive: true });

const icoPath = path.join(outDir, 'icon.ico');
fs.writeFileSync(icoPath, buildIco(images));

// A 256 px PNG is handy for the README and for the updater metadata.
fs.writeFileSync(path.join(outDir, 'icon.png'), images[images.length - 1].png);

console.log(`wrote ${icoPath} (${SIZES.join(', ')} px)`);
console.log(`wrote ${path.join(outDir, 'icon.png')}`);
