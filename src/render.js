// The bar behind the cards, on canvas: a corner boteco at dusk with a wine-red wall, blue and white azulejos, a string
// of festa flags, and a wooden table with a green cloth for the cards. Flat vector shapes with thick ink outlines. The
// still parts are drawn once into a bitmap; the flags, the hill's lights and the beer's bubbles move on top. The glasses,
// the dish and the bottle are two small bitmaps of their own: at the card table they stand where the game left them, and
// behind a menu they are pushed to the ends of the cloth, clear of the sign and its buttons. The caller has applied the
// stage transform.
import { STAGE, TABLE, seatSpots } from './layout.js';

const INK = '#1c1613', TAU = Math.PI * 2;
const WALL = '#7c2f2c', WALL_D = '#672522', TILE = '#eef0e8', TILE_D = '#dde3df', AZUL = '#27508f';
const FELT = '#1f7a55', FELT_HI = '#2a9468', FELT_D = '#155c40', WOOD = '#8a5630', WOOD_HI = '#a86c3e', WOOD_D = '#553019';
const DOOR = { x: 292, y: 0, w: 376, h: 100 };
const FLAGS = Array.from({ length: 21 }, (_, i) => 24 + i * 45.6);
const FLAG_COLS = ['#f2b632', '#c8392b', '#1f7a55', '#2b6ea6', '#f6f1e2', '#e0702c'];
const wire = x => 9 + Math.sin(((x % 312) / 312) * Math.PI) * 20;
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function ink(c, w = 2.5) { c.lineWidth = w; c.strokeStyle = INK; c.lineJoin = c.lineCap = 'round'; c.stroke(); }
function ell(c, x, y, a, b) { c.beginPath(); c.ellipse(x, y, a, b, 0, 0, TAU); }
// A small fixed random sequence, so the hill's windows and the scratches stay where they are.
function dice(seed) { return () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; }; }

const WINDOWS = (() => {
  const r = dice(41), out = [];
  for (let i = 0; i < 74; i++) { const u = r(), x = 300 + u * 230; const top = hillY(x); out.push([x, top + 5 + r() * (88 - top), r() < 0.5 ? 2.4 : 3.2, r()]); }
  return out.filter(w => w[1] < 90);
})();
function hillY(x) { const u = (x - 292) / 376; return 74 - 44 * Math.exp(-(((u - 0.2) / 0.17) ** 2)) - 26 * Math.exp(-(((u - 0.47) / 0.12) ** 2)); }

function drawStreet(c) {
  c.save(); c.beginPath(); c.rect(DOOR.x, DOOR.y, DOOR.w, DOOR.h); c.clip();
  const sky = c.createLinearGradient(0, 0, 0, 100);
  sky.addColorStop(0, '#2b2a66'); sky.addColorStop(0.55, '#8a4a7a'); sky.addColorStop(1, '#f08a4b');
  c.fillStyle = sky; c.fillRect(DOOR.x, 0, DOOR.w, 100);
  const r = dice(7); c.fillStyle = '#f7eed8';
  for (let i = 0; i < 26; i++) { c.globalAlpha = 0.3 + r() * 0.6; c.fillRect(296 + r() * 368, r() * 46, 1.6, 1.6); }
  c.globalAlpha = 1;
  // Moon, then the sugar loaf across the bay and the hill with its lights.
  c.beginPath(); c.arc(400, 82, 20, 0, TAU); c.fillStyle = '#ffd98a'; c.fill(); c.beginPath(); c.arc(400, 82, 30, 0, TAU); c.fillStyle = 'rgba(255,217,138,.25)'; c.fill();
  c.fillStyle = '#4a2f5e'; c.beginPath(); c.moveTo(520, 100); c.quadraticCurveTo(540, 74, 556, 72); c.bezierCurveTo(566, 30, 592, 30, 602, 78); c.quadraticCurveTo(640, 76, 668, 88); c.lineTo(668, 100); c.fill();
  c.fillStyle = '#2a1d3c'; c.beginPath(); c.moveTo(292, 100); for (let x = 292; x <= 668; x += 6) c.lineTo(x, hillY(x)); c.lineTo(668, 100); c.fill();
  c.restore();
}

function drawWall(c) {
  c.fillStyle = WALL; c.fillRect(0, 0, 960, 540);
  c.fillStyle = WALL_D;
  for (let x = 0; x < 960; x += 64) c.fillRect(x, 0, 2, 180);
  // Azulejos from the dado rail down.
  c.fillStyle = TILE; c.fillRect(0, 150, 960, 390);
  const s = 44;
  for (let row = 0, y = 156; y < 540; row++, y += s) for (let col = 0, x = -6; x < 960; col++, x += s) {
    if (x > 200 && x < 720 && y > 110 && y < 330) continue; // under the table
    if ((row + col) % 2) { c.fillStyle = TILE_D; c.fillRect(x, y, s, s); }
    c.fillStyle = AZUL; c.globalAlpha = 0.8;
    const cx = x + s / 2, cy = y + s / 2;
    for (let k = 0; k < 4; k++) { c.save(); c.translate(cx, cy); c.rotate((k * TAU) / 4); c.beginPath(); c.moveTo(0, -3); c.quadraticCurveTo(7, -9, 0, -16); c.quadraticCurveTo(-7, -9, 0, -3); c.fill(); c.beginPath(); c.moveTo(s / 2, -s / 2); c.lineTo(s / 2 - 9, -s / 2); c.quadraticCurveTo(s / 2 - 8, -s / 2 + 8, s / 2, -s / 2 + 9); c.fill(); c.restore(); }
    c.globalAlpha = 1; c.strokeStyle = 'rgba(39,80,143,.3)'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, s, s);
    c.fillStyle = AZUL; c.beginPath(); c.arc(cx, cy, 2.6, 0, TAU); c.fill();
  }
  c.fillStyle = WOOD; c.fillRect(-4, 142, 968, 12); c.strokeStyle = INK; c.lineWidth = 2.5; c.strokeRect(-4, 142, 968, 12);
  c.fillStyle = 'rgba(255,220,160,.25)'; c.fillRect(0, 144, 960, 2.5);
  // Shelves with bottles, left and right of the open shutter.
  const cols = ['#2f7d4b', '#7b3f1d', '#c9a23b', '#9fc3c9', '#a33a2c', '#3f6f9b'];
  const r = dice(23);
  for (const [x0, x1] of [[16, 262], [698, 944]]) {
    for (let x = x0 + 14; x < x1 - 10; x += 23) {
      const h = 34 + r() * 16, w = 13, col = cols[Math.floor(r() * cols.length)], y = 122;
      c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x - w / 2, y - h * 0.62); c.quadraticCurveTo(x - 3, y - h * 0.76, x - 3, y - h); c.lineTo(x + 3, y - h); c.quadraticCurveTo(x + 3, y - h * 0.76, x + w / 2, y - h * 0.62); c.lineTo(x + w / 2, y); c.closePath();
      c.fillStyle = col; c.fill(); ink(c, 2);
      c.fillStyle = '#f4ead0'; c.fillRect(x - w / 2 + 1, y - h * 0.44, w - 2, 9); c.fillStyle = 'rgba(255,255,255,.4)'; c.fillRect(x - w / 2 + 2, y - h * 0.56, 2, h * 0.5);
    }
    c.fillStyle = WOOD; rr(c, x0, 122, x1 - x0, 8, 2); c.fill(); ink(c);
  }
}
function drawDoor(c) {
  c.fillStyle = '#5d6b70'; c.fillRect(DOOR.x - 8, 0, 8, 142); c.fillRect(DOOR.x + DOOR.w, 0, 8, 142);
  c.strokeStyle = INK; c.lineWidth = 2.5; c.strokeRect(DOOR.x - 8, -4, 8, 146); c.strokeRect(DOOR.x + DOOR.w, -4, 8, 146);
  c.fillStyle = '#5a3a4a'; c.fillRect(DOOR.x, 98, DOOR.w, 46); c.strokeStyle = 'rgba(28,22,19,.4)'; c.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) { c.beginPath(); c.moveTo(DOOR.x + i * 34, 98); c.lineTo(DOOR.x + i * 34 - 12, 144); c.stroke(); }
}

function drawTable(c) {
  const { x, y, w, h, r } = TABLE;
  c.fillStyle = 'rgba(20,8,6,.45)'; rr(c, x - 8, y + 20, w + 16, h + 16, r + 6); c.fill();
  c.fillStyle = WOOD_D; rr(c, x, y + 12, w, h, r); c.fill(); ink(c, 3);
  c.fillStyle = WOOD; rr(c, x, y, w, h, r); c.fill(); ink(c, 3);
  // Wood grain round the rim.
  c.save(); rr(c, x + 2, y + 2, w - 4, h - 4, r - 2); c.clip();
  const d = dice(99); c.strokeStyle = 'rgba(60,30,12,.35)'; c.lineWidth = 1.4; c.lineCap = 'round';
  for (let i = 0; i < 26; i++) { const b = y + 4 + d() * (h - 8), a = x + d() * w, l = 40 + d() * 120; c.beginPath(); c.moveTo(a, b); c.quadraticCurveTo(a + l / 2, b + (d() - 0.5) * 6, a + l, b); c.stroke(); }
  c.fillStyle = 'rgba(255,220,170,.14)'; c.fillRect(x, y + 3, w, 4);
  c.restore();
  // The green cloth, pinned inside the rim.
  const m = 17;
  c.fillStyle = FELT_D; rr(c, x + m, y + m + 3, w - m * 2, h - m * 2, r - 12); c.fill();
  c.fillStyle = FELT; rr(c, x + m, y + m, w - m * 2, h - m * 2, r - 12); c.fill(); ink(c, 2.5);
  c.save(); rr(c, x + m + 2, y + m + 2, w - m * 2 - 4, h - m * 2 - 4, r - 14); c.clip();
  const g = c.createRadialGradient(480, 210, 30, 480, 210, 340);
  g.addColorStop(0, 'rgba(210,255,200,.34)'); g.addColorStop(0.5, 'rgba(120,220,150,.06)'); g.addColorStop(1, 'rgba(4,40,24,.55)');
  c.save(); c.translate(0, 82); c.scale(1, 0.62); c.fillStyle = g; c.fillRect(x - 20, y - 160, w + 40, h + 330); c.restore();
  // The weave, and where glasses stood.
  const f = dice(17); c.fillStyle = 'rgba(255,255,255,.05)';
  for (let i = 0; i < 260; i++) c.fillRect(x + m + f() * (w - m * 2), y + m + f() * (h - m * 2), 2, 1);
  c.strokeStyle = 'rgba(8,50,30,.35)'; c.lineWidth = 2.5; for (const [a, b, e] of [[300, 180, 15], [662, 176, 14]]) { c.beginPath(); c.arc(a, b, e, 0.4, 5.6); c.stroke(); }
  c.restore();
  rr(c, x + m + 7, y + m + 7, w - m * 2 - 14, h - m * 2 - 14, r - 19); c.strokeStyle = FELT_HI; c.lineWidth = 1.5; c.setLineDash([2, 7]); c.stroke(); c.setLineDash([]);
  // Brass tacks hold the cloth.
  c.fillStyle = '#e8b84a'; c.strokeStyle = INK; c.lineWidth = 1.2;
  for (let i = 0; i <= 12; i++) for (const yy of [y + m + 1, y + h - m - 1]) { const xx = x + m + 34 + (i * (w - m * 2 - 68)) / 12; c.beginPath(); c.arc(xx, yy, 2.6, 0, TAU); c.fill(); c.stroke(); }
}
const GLASS = { x: 300, y: 318 };
// The two groups of things on the cloth: the box each is drawn in, and how far it moves aside behind a menu.
const PROPS = [{ x: 276, y: 268, w: 112, h: 78, aside: -94 }, { x: 634, y: 236, w: 104, h: 106, aside: 40 }];
function glass(c, x, y, fill = 1) {
  c.fillStyle = 'rgba(60,30,5,.3)'; ell(c, x + 5, y + 4, 18, 6); c.fill();
  const p = () => { c.beginPath(); c.moveTo(x - 13, y - 40); c.lineTo(x - 9, y); c.quadraticCurveTo(x, y + 5, x + 9, y); c.lineTo(x + 13, y - 40); c.closePath(); };
  p(); c.fillStyle = 'rgba(236,246,244,.75)'; c.fill(); c.save(); p(); c.clip();
  c.fillStyle = '#eda11f'; c.fillRect(x - 14, y - 32 * fill, 28, 44); c.fillStyle = '#fff6de'; c.fillRect(x - 14, y - 32 * fill - 7, 28, 9);
  c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 1.6; for (let k = -2; k <= 2; k++) { c.beginPath(); c.moveTo(x + k * 5, y - 22); c.lineTo(x + k * 3.6, y + 4); c.stroke(); }
  c.restore(); p(); ink(c);
}
function drawPropsLeft(c) {
  glass(c, GLASS.x, GLASS.y);
  // Tremoços in a steel dish, as the game likes them.
  c.fillStyle = 'rgba(60,30,5,.3)'; ell(c, 355, 330, 27, 9); c.fill();
  c.fillStyle = '#c9d1d0'; ell(c, 352, 324, 25, 11); c.fill(); ink(c); c.fillStyle = '#8e9a9b'; ell(c, 352, 322, 19, 7); c.fill();
  c.fillStyle = '#f0c23c'; for (const [a, b, t] of [[342, 320, 0.4], [350, 318, -0.5], [359, 320, 0.2], [347, 324, 0.1], [356, 324, -0.3]]) { c.beginPath(); c.ellipse(a, b, 5.5, 3.2, t, 0, TAU); c.fill(); c.lineWidth = 1.4; c.stroke(); }
}
function drawPropsRight(c) {
  // The big bottle in its cooler sleeve, with a second glass.
  c.fillStyle = 'rgba(60,30,5,.3)'; ell(c, 666, 327, 24, 8); c.fill();
  c.beginPath(); c.moveTo(647, 286); c.quadraticCurveTo(655, 272, 655, 250); c.lineTo(667, 250); c.quadraticCurveTo(667, 272, 675, 286); c.closePath(); c.fillStyle = '#7b3f1d'; c.fill(); ink(c);
  c.fillStyle = '#d8a93a'; rr(c, 654, 244, 14, 8, 2); c.fill(); ink(c, 2); c.fillStyle = '#f4ead0'; c.fillRect(656, 262, 10, 7);
  rr(c, 643, 282, 36, 44, 5); c.fillStyle = '#2b6ea6'; c.fill(); ink(c); c.fillStyle = '#f7eed8'; c.fillRect(644.5, 296, 33, 13); c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(647, 285, 4, 38);
  glass(c, 708, 322, 0.6);
}
function drawShade(c) {
  const v = c.createRadialGradient(480, 230, 300, 480, 240, 640);
  v.addColorStop(0, 'rgba(20,8,8,0)'); v.addColorStop(1, 'rgba(20,8,8,.82)'); c.fillStyle = v; c.fillRect(0, 0, 960, 540);
  const b = c.createLinearGradient(0, 345, 0, 540); b.addColorStop(0, 'rgba(20,8,8,0)'); b.addColorStop(0.3, 'rgba(20,8,8,.62)'); b.addColorStop(1, 'rgba(20,8,8,.86)');
  c.fillStyle = b; c.fillRect(0, 345, 960, 195);
}

function cardBack(c) {
  rr(c, -15, -21, 30, 42, 4); c.fillStyle = '#f7eed8'; c.fill(); ink(c, 2.2);
  rr(c, -11.5, -17.5, 23, 35, 2.5); c.fillStyle = '#a3302a'; c.fill();
  c.fillStyle = '#f7eed8'; c.beginPath(); c.moveTo(0, -11); c.lineTo(7, 0); c.lineTo(0, 11); c.lineTo(-7, 0); c.fill(); c.fillStyle = '#e8b84a'; c.beginPath(); c.arc(0, 0, 3, 0, TAU); c.fill();
}

export function createRenderer(g) {
  let still = null, scale = 0, back = null, props = [];
  function build(s) {
    scale = s;
    still = document.createElement('canvas'); still.width = Math.ceil(STAGE.w * s); still.height = Math.ceil(STAGE.h * s);
    const c = still.getContext('2d'); c.scale(s, s);
    drawWall(c); drawStreet(c); drawDoor(c); drawShade(c); drawTable(c);
    props = PROPS.map((p, i) => {
      const el = document.createElement('canvas'); el.width = Math.ceil(p.w * s); el.height = Math.ceil(p.h * s);
      const pc = el.getContext('2d'); pc.scale(s, s); pc.translate(-p.x, -p.y);
      (i ? drawPropsRight : drawPropsLeft)(pc);
      return el;
    });
    back = document.createElement('canvas'); back.width = Math.ceil(36 * s); back.height = Math.ceil(48 * s);
    const b = back.getContext('2d'); b.scale(s, s); b.translate(18, 24); cardBack(b);
  }
  // Card counts glide to their new value, so a fan closes up instead of jumping.
  const shown = new Map();
  function fans(view, now) {
    const spots = seatSpots(view.you);
    view.seats.forEach((s, i) => {
      const p = spots[i];
      if (p.self) return;
      const n = s.count;
      if (!n) { shown.delete(i); return; }
      const was = shown.get(i) ?? n, cur = Math.abs(was - n) < 0.05 ? n : was + (n - was) * 0.2;
      shown.set(i, cur);
      const spread = Math.min(0.95, 0.085 * cur), R = 92, live = view.turn === i && view.phase === 'playing';
      g.save(); g.translate(p.fx, p.fy); g.rotate(p.a);
      if (live) g.translate(0, -5 + (calm() ? 0 : Math.sin(now / 260) * 1.5));
      for (let k = 0; k < n; k++) {
        const t = n > 1 ? (k / (n - 1) - 0.5) * spread : 0;
        g.save(); g.translate(0, R); g.rotate(t); g.translate(0, -R); g.drawImage(back, -18, -24, 36, 48); g.restore();
      }
      g.restore();
    });
  }
  return {
    // `bare` leaves the glasses and the bottle off the cloth: the result slate lies right where they stand.
    draw(view, now, px, bare) {
      if (!still || px !== scale) build(px);
      g.drawImage(still, 0, 0, still.width / scale, still.height / scale);
      const k = calm() ? 0 : now;
      g.fillStyle = '#ffd98a';
      for (const w of WINDOWS) { g.globalAlpha = 0.55 + 0.4 * Math.sin(k / 1700 + w[3] * 40); g.fillRect(w[0], w[1], w[2], w[2]); }
      g.globalAlpha = 1;
      // The string of flags, stirring in the evening air.
      g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); for (let x = 0; x <= 960; x += 12) g.lineTo(x, wire(x) - 5); g.stroke();
      FLAGS.forEach((x, i) => {
        const y = wire(x) - 5, sway = Math.sin(k / 700 + i * 1.3) * 2.2;
        g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.lineTo(x + sway, y + 21); g.closePath();
        g.fillStyle = FLAG_COLS[i % FLAG_COLS.length]; g.fill(); g.lineWidth = 1.8; g.stroke();
      });
      if (!bare) PROPS.forEach((p, i) => g.drawImage(props[i], p.x + (view ? 0 : p.aside), p.y, p.w, p.h));
      const gx = GLASS.x + (view ? 0 : PROPS[0].aside);
      if (!bare && !calm()) { g.fillStyle = 'rgba(255,248,215,.75)'; for (let i = 0; i < 5; i++) { const u = (now / (1500 + i * 210) + i * 0.37) % 1; g.beginPath(); g.arc(gx - 6 + i * 3, GLASS.y - 3 - u * 26, 1.1, 0, TAU); g.fill(); } }
      if (view) fans(view, now); else shown.clear();
    },
  };
}
