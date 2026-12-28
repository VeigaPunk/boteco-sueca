// The name plates round the table and the speech bubbles. Names are player-chosen text: only ever text nodes.
import { seatSpots } from './layout.js';
import { teamOf, winningPlay } from '../logic.js';
import { t } from './i18n.js';

export function make(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const put = (el, s) => { s = String(s); if (el.textContent !== s) el.textContent = s; };
// Which side a seat is on, seen from this view: 'us' or 'them' (a watcher sides with seat 0).
export const sideOf = (view, seat) => (teamOf(seat) === teamOf(view.you >= 0 ? view.you : 0) ? 'us' : 'them');

export class SeatPlates {
  constructor(root) { this.root = root; this.els = []; this.key = ''; this.timers = []; }
  build(view) {
    const key = JSON.stringify([view.seats.map(s => [s.id, s.name]), view.you]);
    if (key === this.key) return;
    this.key = key; this.root.textContent = '';
    const spots = seatSpots(view.you);
    this.els = view.seats.map((s, i) => {
      const el = make('div', 'plate ' + sideOf(view, i) + (spots[i].self ? ' self' : '') + (spots[i].y < 90 ? ' below' : ''));
      el.append(make('div', 'bubble'), make('div', 'nm', s.kind === 'human' && i === view.you ? (s.name === 'You' ? t('you') : s.name) : s.name), make('div', 'tp'), make('div', 'dl', t('dealer')), make('div', 'wn', t('winning')));
      el.style.left = spots[i].x + 'px'; el.style.top = spots[i].y + 'px';
      this.root.append(el);
      return el;
    });
    this.timers = this.els.map(() => 0);
  }
  update(view) {
    this.build(view);
    // Whose card holds the trick so far, once there is more than one card to compare.
    const holds = view.phase === 'playing' && !view.clearing && view.trick.length > 1 ? view.trick[winningPlay(view.trick, view.trump)].seat : -1;
    view.seats.forEach((s, i) => {
      const el = this.els[i], playing = view.phase === 'playing';
      el.classList.toggle('holds', holds === i);
      el.classList.toggle('turn', playing && view.turn === i);
      el.classList.toggle('taker', playing && view.clearing && view.taker === i);
      el.classList.toggle('away', s.kind === 'human' && !s.connected);
      el.classList.toggle('dealer', view.dealer === i);
      const role = i === view.you ? 'yourSeat' : view.you < 0 ? (teamOf(i) ? 'team.b' : 'team.a') : teamOf(i) === teamOf(view.you) ? 'mate' : 'foe';
      put(el.querySelector('.tp'), s.kind === 'human' && !s.connected ? t('away') : t(role));
    });
  }
  say(seat, text, cls = '', ms = 1500) {
    const b = this.els[seat]?.querySelector('.bubble');
    if (!b) return;
    b.className = 'bubble ' + cls; b.textContent = text; void b.offsetWidth; b.classList.add('show');
    clearTimeout(this.timers[seat]); this.timers[seat] = setTimeout(() => b.classList.remove('show'), ms);
  }
  hush() { this.els.forEach(el => el.querySelector('.bubble').classList.remove('show')); }
}
