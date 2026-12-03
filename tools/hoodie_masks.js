// Generates assets/owl/<dir>_hoodie.png: white where the hoodie is, transparent elsewhere.
// Run: node tools/hoodie_masks.js   (no deps). Masks can be touched up by hand afterwards.
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const OUT = path.join(__dirname, '../assets/owl');

// Yellow-ish = hoodie, beak or feet. Regions lying entirely inside one of these boxes
// ([x0, y0, x1, y1] in sprite px) are the beak/feet and get dropped.
const EXCLUDE = {
  down: [[88, 102, 117, 135], [0, 200, 188, 230]],
  down_left: [[31, 93, 55, 123], [0, 177, 47, 210], [0, 205, 169, 256]],
  left: [[0, 66, 22, 99], [0, 200, 173, 256]],
  up_left: [[0, 215, 171, 256]],
  up_right: [[0, 215, 171, 256]],
  right: [[151, 66, 173, 99], [0, 200, 173, 256]],
  down_right: [[104, 85, 131, 117], [128, 191, 188, 226], [0, 212, 188, 256]],
};

function hsv(r, g, b) {
  const M = Math.max(r, g, b), d = M - Math.min(r, g, b);
  const h = !d ? 0 : M === r ? (g - b) / d : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, M ? d / M : 0, M / 255];
}

function decode(file) { // 8-bit RGBA, non-interlaced: what slice.py writes
  const b = fs.readFileSync(file), idat = [];
  let p = 8, w, h;
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('ascii', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      [w, h] = [d.readUInt32BE(0), d.readUInt32BE(4)];
      if (d[8] !== 8 || d[9] !== 6 || d[12]) throw new Error(`${file}: expected 8-bit RGBA non-interlaced`);
    }
    if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * 4, out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1), o = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? out[o + i - 4] : 0, up = y ? out[o + i - stride] : 0, c = i >= 4 && y ? out[o + i - stride - 4] : 0;
      const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f];
      out[o + i] = (src[i] + pred) & 255;
    }
  }
  return { w, h, data: out };
}

function encode(w, h, rgba) {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = buf => { let c = ~0; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (type, d) => {
    const td = Buffer.concat([Buffer.from(type), d]), len = Buffer.alloc(4), sum = Buffer.alloc(4);
    len.writeUInt32BE(d.length); sum.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, sum]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

for (const [dir, boxes] of Object.entries(EXCLUDE)) {
  const { w, h, data } = decode(path.join(OUT, `${dir}.png`)), px = w * h;
  const yellow = new Uint8Array(px), keep = new Uint8Array(px), seen = new Uint8Array(px);
  for (let i = 0; i < px; i++) {
    const [H, S, V] = hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    yellow[i] = data[i * 4 + 3] > 20 && H >= 31 && H <= 55 && S >= 0.6 && V > 0.2;
  }
  for (let s = 0; s < px; s++) if (yellow[s] && !seen[s]) { // flood-fill one region, keep it unless it's inside a box
    const region = [], stack = [s];
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    seen[s] = 1;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      region.push(p);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, q = ny * w + nx;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && yellow[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (!boxes.some(([bx0, by0, bx1, by1]) => x0 >= bx0 && y0 >= by0 && x1 <= bx1 && y1 <= by1)) region.forEach(p => { keep[p] = 1; });
  }
  const out = Buffer.alloc(px * 4);
  for (let i = 0; i < px; i++) {
    let on = keep[i];
    if (!on && data[i * 4 + 3] > 20) { // grow 1px into dark outline / antialiased edge so no yellow fringe stays
      const x = i % w, y = (i / w) | 0, [H, S, V] = hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
      const edge = V < 0.45 || (H >= 25 && H <= 60 && S > 0.5);
      for (let dy = -1; edge && !on && dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && keep[ny * w + nx]) { on = 1; break; }
      }
    }
    if (on) out.fill(255, i * 4, i * 4 + 4);
  }
  fs.writeFileSync(path.join(OUT, `${dir}_hoodie.png`), encode(w, h, out));
  console.log(`${dir}_hoodie.png`);
}
