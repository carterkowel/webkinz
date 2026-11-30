// Checks that jbf-camera.js tells a Fly from a Moonberry, on drawn jars (no game art), on a normal camera and on
// one that renders a screen's blues violet.   Run:  node site/test_jars.js      (CAMERA=path tests another copy)
// The Fly's body and the face's outline are dark indigo. Filmed off a screen, many phone cameras turn that indigo
// violet, the Moonberry's hue; the reader once read such a Fly as a Moonberry. What tells them apart is lightness:
// the Moonberry is light purple next to the face, the Fly's body is dark.
const path = require('path');
require(process.env.CAMERA || path.join(__dirname, 'src', 'jbf-camera.js'));
const C = globalThis.JBFCamera;

// colours as a phone camera sees the game; 'violet' is the same screen through a camera that shifts blues ~30 degrees
const PALETTES = {
  normal: { outline: [73, 82, 108], fly: [70, 84, 136], moon: [150, 115, 205], calyx: [70, 72, 120] },
  violet: { outline: [92, 76, 124], fly: [96, 70, 150], moon: [168, 108, 205], calyx: [98, 72, 140] },
};
const BG = [186, 172, 157], FACE = [133, 210, 224], FACET = [120, 195, 215], WING = [238, 240, 246], STAR = [206, 192, 240];
const BERRY = { J: [205, 45, 40], S: [240, 200, 40], P: [120, 195, 60] };

function draw(row, pal, R) {
  const w = 1280, h = 720, data = new Uint8ClampedArray(w * h * 4);
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h) return; const i = 4 * (y * w + x); data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; };
  const ellipse = (cx, cy, rx, ry, c) => { for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1) put(cx + x, cy + y, c); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, BG);
  const gap = 1.65 * (2 * R + 1);
  row.split('').forEach((b, k) => {
    const cx = 640 + (k - 2) * gap, cy = 400, u = R / 60;
    // the face: a cyan diamond with a darker lower-right facet and a dark outline
    for (let y = -R - 4; y <= R + 4; y++) for (let x = -R - 4; x <= R + 4; x++) {
      const d = Math.abs(x) + Math.abs(y);
      if (d <= R) put(cx + x, cy + y, x + y > R / 3 ? FACET : FACE); else if (d <= R + 4 * u) put(cx + x, cy + y, pal.outline);
    }
    if (BERRY[b]) ellipse(cx, cy, 16 * u, 16 * u, BERRY[b]);
    if (b === 'M') {
      ellipse(cx, cy, 16 * u, 16 * u, pal.moon);
      for (const [dx, dy] of [[5, -4], [-6, 5], [4, 8], [-3, -9]]) ellipse(cx + dx * u, cy + dy * u, 2 * u, 2 * u, STAR);
      ellipse(cx - 9 * u, cy - 11 * u, 4 * u, 3 * u, pal.calyx);
    }
    if (b === 'F') {
      for (const s of [-1, 1]) {
        ellipse(cx + s * 10 * u, cy - 2 * u, 8 * u, 12 * u, pal.fly);           // wing outline
        ellipse(cx + s * 10 * u, cy - 2 * u, 7 * u, 11 * u, WING);
        for (const dy of [-4, 2, 8]) for (let t = 0; t < 9 * u; t++) put(cx + s * (4 * u + t), cy + dy * u + t * 0.4, pal.fly);   // legs
      }
      ellipse(cx, cy + 2 * u, 4 * u, 15 * u, pal.fly);                          // body
      ellipse(cx, cy - 14 * u, 5 * u, 5 * u, pal.fly);                          // head
    }
  });
  return { data, w, h, src: null, scale: 1 };
}

let bad = 0;
const ROWS = ['JMFSF', 'FMPMJ', 'FFFFF', 'MMMMM', 'SPFJM'];
for (const [name, pal] of Object.entries(PALETTES)) {
  for (const R of [60, 34]) {                   // close up, and a game further from the camera
    for (const row of ROWS) {
      const r = C._jars(draw(row, pal, R)), got = (r.jars || []).map((j) => j || '-').join('');
      if (got !== row) { bad++; console.log(`${name} camera, ${R === 60 ? 'close' : 'far'}: ${row} read as ${got || r.status}`); }
    }
  }
}
if (bad) { console.error(`${bad} rows misread`); process.exit(1); }
console.log('jars OK');
