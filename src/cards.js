// The deck, drawn here as SVG: ivory cards with thick ink outlines. The court cards are bar regulars: the jack is a
// malandro in a straw hat, the queen a baiana in a turban, the king is Rei Momo with his carnival crown. Cards that
// count carry their points on a brass coin, so nobody has to remember that the 7 is worth ten.
import { LABELS, POINTS, rankOf, suitOf } from '../logic.js';

const INK = '#1c1613', RED = '#c8392b', SKIN = '#b9774a', SKIN2 = '#8a5433', YEL = '#f2b632', GRN = '#1f7a55', BLU = '#2b6ea6';
const SUIT = [
  'M8 1.2a3.3 3.3 0 0 1 3 4.7 3.3 3.3 0 1 1-1.9 6L10.6 15H5.4l1.5-3.1a3.3 3.3 0 1 1-1.9-6A3.3 3.3 0 0 1 8 1.2z',
  'M8 .8 13.4 8 8 15.2 2.6 8z',
  'M8 14.8C2.8 10.6 1 8 1 5.2 1 2.9 2.7 1.4 4.6 1.4 6.1 1.4 7.3 2.3 8 3.6 8.7 2.3 9.9 1.4 11.4 1.4 13.3 1.4 15 2.9 15 5.2 15 8 13.2 10.6 8 14.8z',
  'M8 1c4.2 3.7 6.6 5.9 6.6 8.500a3.1 3.1 0 0 1-5.5 2L10.6 15H5.400l1.5-3.500a3.1 3.1 0 0 1-5.5-2C1.4 6.9 3.8 4.7 8 1z',
];
export const suitColor = s => (s === 1 || s === 2 ? RED : INK);
const suit = (s, x, y, size) => `<path transform="translate(${x} ${y}) scale(${size / 16})" d="${SUIT[s]}" fill="${suitColor(s)}"/>`;
const st = `stroke="${INK}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"`;
const face = `<path d="M26 47q0-13 11-13t11 13v6q0 12-11 12T26 53z" fill="${SKIN}" ${st}/><path d="M44 38q4 4 4 9v6q0 11-9 12 4-5 4-13 0-9 1-14z" fill="${SKIN2}"/>`;
const eyes = `<path d="M31.5 49v1.600M41 49v1.6" ${st}/>`;
const COURT = [
  // Valete
  `<path d="M14 88q2-19 23-19t23 19z" fill="#f6f1e2" ${st}/><path d="M19 80h36M23 74h28M15.5 86h43" stroke="${RED}" stroke-width="3"/><path d="M14 88q2-19 23-19t23 19z" fill="none" ${st}/>${face}`
  + `<path d="M20 38q17 7 34 0l-1-4q-16 5-32 0z" fill="#ecd9a4" ${st}/><path d="M26 35q0-13 11-13t11 13q-11 4-22 0z" fill="#ecd9a4" ${st}/><path d="M26 33q11 4 22 0v-3.500q-11 4-22 0z" fill="${INK}"/>${eyes}<path d="M32 58q5 3.5 10-.5" fill="none" ${st}/><path d="M33 55.500q4-2.5 7.5 0" fill="none" ${st}/>`,
  // Dama
  `<path d="M12 88q2-19 25-19t25 19z" fill="#fff" ${st}/><path d="M28 71q9 8 18 0" fill="none" stroke="${YEL}" stroke-width="3.5"/><path d="M30 73q7 9 14 0" fill="none" stroke="${RED}" stroke-width="2"/>${face}`
  + `<path d="M23 42q-2-19 14-20 16 1 14 20-14-8-28 0z" fill="${BLU}" ${st}/><path d="M37 23q-7-8-11-2 3 5 11 5 8 0 11-5-4-6-11 2z" fill="${YEL}" ${st}/><path d="M25 37q12-7 24 0" fill="none" stroke="#fff" stroke-width="2"/>${eyes}`
  + `<circle cx="24.5" cy="58" r="3" fill="${YEL}" ${st}/><circle cx="49.5" cy="58" r="3" fill="${YEL}" ${st}/><path d="M33 57.500q4 4 8 0z" fill="${RED}" ${st}/>`,
  // Rei
  `<path d="M10 88q3-19 27-19t27 19z" fill="${GRN}" ${st}/><path d="M22 72q15 12 30 0l3 5q-18 14-36 0z" fill="#fff" ${st}/>${face}`
  + `<path d="M26 50q-1 17 11 18 12-1 11-18-3 6-11 6t-11-6z" fill="#4a2f1f" ${st}/><path d="M32.5 59q4.5 3 9 0" fill="none" stroke="#f6f1e2" stroke-width="2" stroke-linecap="round"/><path d="M22 40 19 23l9 7 9-12 9 12 9-7-3 17q-15-5-30 0z" fill="${YEL}" ${st}/>`
  + `<circle cx="37" cy="33" r="2.6" fill="${RED}" ${st}/><circle cx="28" cy="34.5" r="1.8" fill="${BLU}"/><circle cx="46" cy="34.5" r="1.8" fill="${BLU}"/>${eyes}`,
];
const COURT_AT = { 6: 0, 5: 1, 7: 2 }; // jack, queen, king
const coin = p => `<g transform="translate(58.500 16.500)"><circle r="10" fill="${YEL}" stroke="${INK}" stroke-width="2"/><text y="5" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="700" font-size="${p > 9 ? 14 : 15.5}" letter-spacing="${p > 9 ? -0.6 : 0}" fill="${INK}">${p}</text></g>`;
const cache = new Map();
// The card's drawing, 74 x 106.
export function cardSVG(card) {
  let svg = cache.get(card);
  if (svg) return svg;
  const r = rankOf(card), s = suitOf(card), label = LABELS[r], court = r in COURT_AT, p = POINTS[r];
  const index = `<text x="15" y="25" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="700" font-size="27" fill="${suitColor(s)}">${label}</text>${suit(s, 7, 30, 16)}`;
  const mid = court ? `<g transform="translate(3.500 6)">${COURT[COURT_AT[r]]}</g>`
    : r === 9 ? suit(s, 18, 38, 38)
      // The 7, the manilha: its suit inside a brass ring.
      : r === 8 ? `<circle cx="37" cy="58" r="22" fill="none" stroke="${YEL}" stroke-width="3.500"/><circle cx="37" cy="58" r="22" fill="none" stroke="${INK}" stroke-width="1" stroke-dasharray="2 4"/>${suit(s, 23, 44, 28)}`
        : suit(s, 25, 46, 24);
  svg = `<svg viewBox="0 0 74 106" aria-hidden="true" focusable="false"><rect x="1.500" y="1.500" width="71" height="103" rx="8" fill="#d9cba6" stroke="${INK}" stroke-width="3"/>`
    + `<path d="M11 3h50q8 0 8 8v82q0 7-8 7H11q-8 0-8-8V11q0-8 8-8z" fill="#fbf4e2"/>${mid}${index}${p ? coin(p) : ''}<g transform="rotate(180 37 53)">${court ? suit(s, 7, 8, 14) : index}</g></svg>`;
  cache.set(card, svg);
  return svg;
}
export function cardEl(card, tag = 'div') {
  const el = document.createElement(tag);
  el.className = 'card'; el.dataset.card = card; el.innerHTML = cardSVG(card);
  return el;
}
// A suit's mark alone, for the trump badge and the texts.
export const suitSVG = (s, size = 16) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="${SUIT[s]}" fill="${suitColor(s)}"/></svg>`;
