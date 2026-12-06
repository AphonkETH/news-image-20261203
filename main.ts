// The World in One Day — Thursday 3 December 2026.
// A program that draws the day's world news as one newspaper front page and
// writes it to /output/entry.png (PNG, <=1 MiB, <=1024x1024). Node 22, stdlib
// only: the image is rasterised into a pixel buffer and encoded as PNG by hand
// (zlib deflate + CRC32), and every letter is drawn from a 5x7 bitmap font
// defined below. No network, no fonts, no files read: the picture is fully
// determined by this program, so both runs write identical bytes.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------- PNG encoder

const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}
function encodePNG(w: number, h: number, rgb: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type 2 = RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    rgb.copy(raw, y * (1 + w * 3) + 1, y * w * 3, (y + 1) * w * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------------ canvas

const W = 1024;
const H = 1024;
const px = Buffer.alloc(W * H * 3);

type RGB = [number, number, number];
const INK: RGB = [20, 24, 30];
const PAPER: RGB = [247, 243, 234];
const NAVY: RGB = [20, 33, 61];
const RED: RGB = [178, 34, 34];
const GOLD: RGB = [201, 162, 39];
const SKY: RGB = [135, 178, 214];
const SKY_DUSK: RGB = [232, 148, 88];

function set(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}
function rect(x: number, y: number, w: number, h: number, c: RGB): void {
  for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++)
    for (let xx = Math.max(0, x); xx < Math.min(W, x + w); xx++) set(xx, yy, c);
}
function hline(x0: number, x1: number, y: number, c: RGB): void {
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) set(x, y, c);
}
function vline(x: number, y0: number, y1: number, c: RGB): void {
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) set(x, y, c);
}
function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    set(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}
function disc(cx: number, cy: number, r: number, c: RGB): void {
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++)
      if (x * x + y * y <= r * r) set(cx + x, cy + y, c);
}
function tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minX = Math.max(0, Math.min(x0, x1, x2));
  const maxX = Math.min(W - 1, Math.max(x0, x1, x2));
  const minY = Math.max(0, Math.min(y0, y1, y2));
  const maxY = Math.min(H - 1, Math.max(y0, y1, y2));
  const d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (d === 0) return;
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const a = ((x1 - x) * (y2 - y) - (y1 - y) * (x2 - x)) / d;
      const b = ((x2 - x) * (y0 - y) - (y2 - y) * (x0 - x)) / d;
      const g = 1 - a - b;
      if (a >= 0 && b >= 0 && g >= 0) set(x, y, c);
    }
}

// -------------------------------------------------------------------- font
// 5x7 bitmap font, one row per number, bit 4 = leftmost pixel.

const GLYPHS: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 0x0c, 0x0c],
  ',': [0, 0, 0, 0, 0x0c, 0x04, 0x08],
  ':': [0, 0x0c, 0x0c, 0, 0x0c, 0x0c, 0],
  ';': [0, 0x0c, 0x0c, 0, 0x0c, 0x04, 0x08],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  '?': [0x0e, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
  '-': [0, 0, 0, 0x1f, 0, 0, 0],
  "'": [0x04, 0x04, 0x08, 0, 0, 0, 0],
  '"': [0x0a, 0x0a, 0x0a, 0, 0, 0, 0],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '/': [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  '%': [0x19, 0x19, 0x02, 0x04, 0x08, 0x13, 0x13],
  '$': [0x04, 0x0f, 0x14, 0x0e, 0x05, 0x1e, 0x04],
  '+': [0, 0x04, 0x04, 0x1f, 0x04, 0x04, 0],
  '&': [0x0c, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0d],
  '°': [0x0e, 0x11, 0x11, 0x0e, 0, 0, 0],
  '•': [0, 0x0c, 0x0c, 0x0c, 0, 0, 0],
  '=': [0, 0, 0x1f, 0, 0x1f, 0, 0],
};

function drawChar(x: number, y: number, ch: string, s: number, c: RGB): void {
  const g = GLYPHS[ch] ?? GLYPHS['?'];
  for (let r = 0; r < 7; r++)
    for (let col = 0; col < 5; col++)
      if (g[r] & (1 << (4 - col))) rect(x + col * s, y + r * s, s, s, c);
}
function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}
function drawText(x: number, y: number, s: string, scale: number, c: RGB): number {
  const up = s.toUpperCase().replace(/[–—]/g, '-').replace(/’/g, "'");
  let cx = x;
  for (const ch of up) {
    drawChar(cx, y, ch, scale, c);
    cx += 6 * scale;
  }
  return cx;
}
function wrapText(s: string, scale: number, maxW: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (textWidth(t, scale) <= maxW || !cur) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}
function drawPara(x: number, y: number, s: string, scale: number, maxW: number, c: RGB, leading?: number): number {
  const lh = leading ?? 9 * scale;
  let yy = y;
  for (const ln of wrapText(s, scale, maxW)) {
    drawText(x, yy, ln, scale, c);
    yy += lh;
  }
  return yy;
}
function centerText(y: number, s: string, scale: number, c: RGB, x0 = 0, x1 = W): void {
  drawText(x0 + Math.floor((x1 - x0 - textWidth(s, scale)) / 2), y, s, scale, c);
}

// ------------------------------------------------------------------ scenes
// Each scene draws a bold, flat illustration inside its box. Flat colour only
// (keeps the PNG small and the picture readable when scaled down).

function skyline(x: number, y: number, w: number, h: number, c: RGB): void {
  // A row of blocky towers with lit windows.
  const base = y + h;
  let xx = x;
  let i = 0;
  while (xx < x + w - 8) {
    const bw = 26 + ((i * 37) % 30);
    const bh = Math.floor(h * (0.35 + ((i * 53) % 40) / 100));
    rect(xx, base - bh, bw, bh, c);
    for (let wy = base - bh + 8; wy < base - 8; wy += 12)
      for (let wx = xx + 5; wx < xx + bw - 5; wx += 11)
        if ((wx * 7 + wy * 13) % 5 < 2) rect(wx, wy, 3, 4, GOLD);
    xx += bw + 6;
    i++;
  }
}

function kyivScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SKY_DUSK);
  disc(x + Math.floor(w * 0.78), y + Math.floor(h * 0.22), 16, [255, 214, 130]); // low sun
  // explosion glow
  disc(x + Math.floor(w * 0.3), y + Math.floor(h * 0.55), 34, [255, 120, 40]);
  disc(x + Math.floor(w * 0.3), y + Math.floor(h * 0.55), 20, [255, 190, 80]);
  skyline(x, y + Math.floor(h * 0.35), w, Math.floor(h * 0.65), [38, 44, 66]);
  // golden domes of Kyiv
  disc(x + Math.floor(w * 0.62), y + Math.floor(h * 0.42), 12, GOLD);
  rect(x + Math.floor(w * 0.62) - 10, y + Math.floor(h * 0.42), 20, Math.floor(h * 0.3), [70, 76, 100]);
  // smoke columns
  for (const [sx, sw] of [[0.18, 14], [0.42, 18], [0.85, 12]] as const) {
    const cx = x + Math.floor(w * sx);
    let cy = y + Math.floor(h * 0.5);
    let r = sw;
    while (cy > y + 8) {
      disc(cx, cy, Math.floor(r / 2), [74, 74, 82]);
      cy -= 14;
      r += 2;
    }
  }
}

function beijingScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, [214, 48, 49]); // red field
  // five yellow stars, one big, four small
  const star = (cx: number, cy: number, r: number): void => {
    disc(cx, cy, r, GOLD);
    for (let k = 0; k < 5; k++) {
      const a = (k * 4 * Math.PI) / 5 - Math.PI / 2;
      line(cx, cy, Math.floor(cx + Math.cos(a) * r * 1.8), Math.floor(cy + Math.sin(a) * r * 1.8), GOLD);
    }
  };
  star(x + 34, y + 30, 9);
  star(x + 62, y + 18, 4);
  star(x + 72, y + 30, 4);
  star(x + 68, y + 46, 4);
  star(x + 54, y + 54, 4);
  // Great Hall colonnade at the bottom
  rect(x, y + h - 46, w, 46, [150, 30, 32]);
  for (let cx = x + 14; cx < x + w - 10; cx += 26) rect(cx, y + h - 40, 8, 40, [232, 200, 140]);
  rect(x, y + h - 52, w, 6, [232, 200, 140]);
}

function climateScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, [18, 68, 94]); // deep blue
  // globe arc
  disc(x + Math.floor(w * 0.72), y + Math.floor(h * 0.55), 52, [46, 139, 180]);
  disc(x + Math.floor(w * 0.72), y + Math.floor(h * 0.55), 44, [126, 196, 222]);
  // thermometer
  const tx = x + 26;
  rect(tx, y + 16, 22, h - 52, [240, 240, 235]);
  rect(tx + 4, y + 20, 14, h - 60, [178, 34, 34]);
  disc(tx + 11, y + h - 34, 20, [178, 34, 34]);
  disc(tx + 11, y + h - 34, 12, [255, 90, 60]);
  // tick marks
  for (let i = 0; i < 5; i++) hline(tx + 22, tx + 32, y + 24 + i * 18, INK);
  // sun
  disc(x + Math.floor(w * 0.5), y + 26, 14, [255, 200, 60]);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    line(
      Math.floor(x + w * 0.5 + Math.cos(a) * 18), Math.floor(y + 26 + Math.sin(a) * 18),
      Math.floor(x + w * 0.5 + Math.cos(a) * 26), Math.floor(y + 26 + Math.sin(a) * 26),
      [255, 200, 60],
    );
  }
}

function knessetScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, [206, 226, 240]); // pale sky
  // Knesset: white block with a dome
  rect(x + 30, y + h - 62, w - 60, 62, [245, 245, 240]);
  disc(x + Math.floor(w / 2), y + h - 62, 34, [120, 150, 190]);
  rect(x + Math.floor(w / 2) - 34, y + h - 62, 68, 10, [120, 150, 190]);
  for (let cx = x + 44; cx < x + w - 40; cx += 20) rect(cx, y + h - 48, 8, 34, [90, 110, 140]);
  // flag pole
  vline(x + w - 26, y + 18, y + h - 62, INK);
  tri(x + w - 26, y + 18, x + w - 26, y + 34, x + w - 4, y + 26, [0, 56, 184]);
  tri(x + w - 26, y + 18, x + w - 26, y + 34, x + w - 4, y + 26, [255, 255, 255]);
}

function chipScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, [16, 40, 56]); // dark board
  // circuit traces
  for (let i = 0; i < 8; i++) {
    const yy = y + 14 + i * 16;
    hline(x + 10, x + w - 10, yy, [32, 90, 70]);
    disc(x + 14 + ((i * 41) % (w - 40)), yy, 3, [0, 200, 150]);
  }
  // the chip
  const cw = 74;
  const ch = 74;
  const cx = x + Math.floor((w - cw) / 2);
  const cy = y + Math.floor((h - ch) / 2);
  rect(cx, cy, cw, ch, [0, 120, 90]);
  rect(cx + 8, cy + 8, cw - 16, ch - 16, [0, 160, 120]);
  rect(cx + 22, cy + 22, cw - 44, ch - 44, [10, 60, 50]);
  for (let i = 0; i < 6; i++) {
    hline(cx - 12, cx, cy + 12 + i * 11, GOLD);
    hline(cx + cw, cx + cw + 12, cy + 12 + i * 11, GOLD);
  }
}

function riyadhScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, [24, 28, 52]); // night
  // stars
  for (let i = 0; i < 14; i++) {
    const sx = x + 12 + ((i * 67) % (w - 24));
    const sy = y + 10 + ((i * 37) % 40);
    rect(sx, sy, 2, 2, [255, 255, 220]);
  }
  // tower (Kingdom Centre style): tall slab with an arch opening at the top
  const tx = x + Math.floor(w / 2) - 26;
  rect(tx, y + 26, 52, h - 26, [70, 84, 120]);
  for (let wy = y + 40; wy < y + h - 12; wy += 14)
    for (let wx = tx + 6; wx < tx + 46; wx += 12)
      if ((wx + wy) % 3 === 0) rect(wx, wy, 4, 6, [255, 220, 120]);
  disc(x + Math.floor(w / 2), y + 52, 14, [24, 28, 52]);
  // falling debris streaks
  line(x + 30, y + 30, x + 60, y + 90, [255, 170, 60]);
  line(x + w - 40, y + 22, x + w - 70, y + 80, [255, 170, 60]);
  disc(x + 60, y + 90, 5, [255, 170, 60]);
  disc(x + w - 70, y + 80, 5, [255, 170, 60]);
}

function mauritaniaScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, [30, 90, 130]); // sea
  // waves
  for (let r = 0; r < 4; r++) {
    const wy = y + h - 18 - r * 18;
    for (let wx = x + 6; wx < x + w - 6; wx += 4) {
      const yy = wy + Math.floor(4 * Math.sin((wx - x) / 14 + r));
      set(wx, yy, [190, 225, 240]);
      set(wx, yy + 1, [190, 225, 240]);
    }
  }
  // capsized hull, upside down, kept inside the scene box
  const hx = x + 8;
  const hy = y + Math.floor(h * 0.45);
  tri(hx, hy, hx + 130, hy, hx + 65, hy + 30, [120, 72, 32]);
  rect(hx + 6, hy - 6, 118, 8, [90, 54, 24]);
  // life ring
  disc(x + Math.floor(w * 0.74), y + Math.floor(h * 0.62), 16, [240, 240, 235]);
  disc(x + Math.floor(w * 0.74), y + Math.floor(h * 0.62), 10, [30, 90, 130]);
  rect(x + Math.floor(w * 0.74) - 16, y + Math.floor(h * 0.62) - 3, 32, 6, [220, 60, 40]);
  vline(x + Math.floor(w * 0.74), y + Math.floor(h * 0.62) - 16, y + Math.floor(h * 0.62) + 16, [220, 60, 40]);
}

// ------------------------------------------------------------------ layout

function panel(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, PAPER);
  rect(x, y, w, 2, INK);
  rect(x, y + h - 2, w, 2, INK);
  rect(x, y, 2, h, INK);
  rect(x + w - 2, y, 2, h, INK);
}
function kicker(x: number, y: number, s: string): number {
  drawText(x, y, s, 2, RED);
  return y + 18;
}
function headline(x: number, y: number, s: string, scale: number, maxW: number): number {
  return drawPara(x, y, s, scale, maxW, INK, 9 * scale);
}
function subline(x: number, y: number, s: string, maxW: number): number {
  return drawPara(x, y, s, 2, maxW, [60, 60, 60], 17);
}

function draw(): void {
  rect(0, 0, W, H, PAPER);

  // Masthead
  rect(0, 0, W, 104, NAVY);
  centerText(16, 'THE WORLD IN ONE DAY', 5, [247, 243, 234]);
  centerText(66, 'THURSDAY 3 DECEMBER 2026', 3, GOLD);
  rect(0, 104, W, 5, RED);

  // ---- Lead: Kyiv (left, large)
  panel(24, 122, 572, 364);
  kyivScene(26, 124, 568, 190);
  let y = kicker(40, 326, 'UKRAINE - THE LEAD');
  y = headline(40, y + 4, '24+ KILLED ACROSS UKRAINE', 4, 540);
  subline(40, y + 4, 'Russian strikes hit Kyiv - German embassy damaged. NATO split on shooting down missiles over Ukraine.', 540);

  // ---- Kim in Beijing (right)
  panel(612, 122, 364, 364);
  beijingScene(614, 124, 360, 190);
  y = kicker(628, 326, 'CHINA');
  y = headline(628, y + 4, 'KIM ENDS BEIJING VISIT', 3, 332);
  subline(628, y + 4, 'First state trip to China. Kim and Xi pledge closer ties.', 332);

  // ---- Row 2: climate, Israel, Nvidia
  panel(24, 502, 317, 240);
  climateScene(26, 504, 313, 100);
  y = kicker(40, 616, 'CLIMATE');
  y = headline(40, y + 4, 'FIRST MONTH PAST 2C', 3, 285);
  subline(40, y + 4, 'November 2.05C above pre-industrial.', 285);

  panel(356, 502, 317, 240);
  knessetScene(358, 504, 313, 100);
  y = kicker(372, 616, 'ISRAEL');
  y = headline(372, y + 4, 'EISENKOT NEARS TOP JOB', 3, 285);
  subline(372, y + 4, 'Coalition deals sealed. 6 outposts razed.', 285);

  panel(688, 502, 312, 240);
  chipScene(690, 504, 308, 100);
  y = kicker(704, 616, 'TECH');
  y = headline(704, y + 4, 'HUANG ON THE HILL', 3, 280);
  subline(704, y + 4, 'Nvidia chief grilled over China chips.', 280);

  // ---- Row 3: Riyadh, Mauritania (scene left, text right)
  panel(24, 758, 488, 154);
  riyadhScene(26, 760, 150, 150);
  y = kicker(192, 772, 'GULF');
  y = headline(192, y + 4, 'HOUTHI DEBRIS HITS RIYADH', 3, 304);
  subline(192, y + 4, '4 hurt as missile falls. Saudi-Qatar defence pact.', 304);

  panel(536, 758, 464, 154);
  mauritaniaScene(538, 760, 150, 150);
  y = kicker(704, 772, 'AFRICA');
  y = headline(704, y + 4, 'TOLL NOW 224 OFF MAURITANIA', 3, 280);
  subline(704, y + 4, 'Migrant boat capsizes. 171 survive of 395 aboard.', 280);

  // ---- Footer: also today
  rect(24, 928, 976, 2, INK);
  drawText(24, 940, 'ALSO TODAY', 2, RED);
  const a1 = 'KIM KEON-HEE TERM UPHELD • SYRIA CLEARED FOR US ARMS • EPSTEIN $35M SETTLEMENT';
  const a2 = 'UK BANS SMART GLASSES • WORD OF THE YEAR: SLOPAGANDA • YEN PAST 160 PER DOLLAR';
  const a3 = 'LEBANON EXTRADITES EX-ASSAD AIDE • UAE QUITS SUDAN PEACE GROUP';
  drawText(24, 962, a1, 2, INK);
  drawText(24, 980, a2, 2, INK);
  drawText(24, 998, a3, 2, INK);
}

function main(): void {
  draw();
  const png = encodePNG(W, H, px);
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'entry.png'), png);
  console.error(`entry.png: ${png.length} bytes, ${W}x${H}`);
}

main();
