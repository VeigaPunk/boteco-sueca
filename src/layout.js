// Stage geometry, in logical pixels of the fixed 960x540 stage. Read by the canvas (src/render.js) and the DOM (client.js).
export const STAGE = { w: 960, h: 540 };
export const TABLE = { x: 168, y: 88, w: 624, h: 262, r: 46 };
export const CENTER = { x: 480, y: 224 };
export const HAND = { y: 424, w: 74, h: 106, left: 22, right: 938 };
export const SELF_PLATE = { x: 100, y: 388 };

// Four chairs. Play goes clockwise, so the seat after yours is on your left, your partner sits across and the seat
// before yours is on your right. (x, y) is the centre of the name plate, (fx, fy) the fan of card backs in front of it,
// `a` the fan's turn, (tx, ty) where that seat's card lies in a trick and `ta` its tilt in degrees.
const SPOTS = [
  { ...SELF_PLATE, fx: 480, fy: 400, a: 0, self: true, tx: 480, ty: 264, ta: 2 },
  { x: 88, y: 226, fx: 206, fy: 226, a: Math.PI / 2, tx: 408, ty: 226, ta: -7 },
  { x: 480, y: 50, fx: 480, fy: 116, a: Math.PI, tx: 480, ty: 188, ta: -3 },
  { x: 872, y: 226, fx: 754, fy: 226, a: -Math.PI / 2, tx: 552, ty: 226, ta: 6 },
];
// Seat i's place as seen from seat `self` (a watcher sees the table from seat 0).
export function seatSpots(self) {
  const you = self >= 0 ? self : 0;
  return [0, 1, 2, 3].map(i => SPOTS[(i - you + 4) % 4]);
}
// Left edges of n cards spread across the bottom.
export function handXs(n) {
  const room = HAND.right - HAND.left - HAND.w, step = n > 1 ? Math.min(HAND.w + 5, room / (n - 1)) : 0;
  const start = (960 - HAND.w - step * (n - 1)) / 2;
  return Array.from({ length: n }, (_, i) => start + i * step);
}
