// The cards that lie face up: your hand and the trick on the table. Both are DOM cards (src/cards.js) reconciled
// against each view; only this file animates them.
import { cardEl } from './cards.js';
import { LABELS, rankOf, suitOf, winningPlay } from '../logic.js';
import { HAND, CENTER, handXs, seatSpots } from './layout.js';
import { t } from './i18n.js';
import { sideOf } from './ui.js';

const EASE = 'cubic-bezier(.2,.8,.3,1)';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const cardName = c => t('card', { r: t('rank.' + LABELS[rankOf(c)]), s: t('suit.' + suitOf(c)) });

export class Hand {
  constructor(root, onTap) { this.root = root; this.onTap = onTap; this.els = new Map(); this.left = new Map(); this.key = ''; }
  clear() { this.root.textContent = ''; this.els.clear(); this.left.clear(); this.key = ''; }
  // cards: ids in the order held; sel: the raised card or null; dull: a card that cannot be played now; hint: the
  // waiter's card; deal: a new hand slides in; trump: the trump suit, whose cards carry a brass tab.
  update(cards, sel, dull, { deal = false, live = false, hint = null, trump = -1 } = {}) {
    const key = JSON.stringify([cards, sel, cards.map(dull), live, deal, hint, trump]);
    if (key === this.key) return;
    this.key = key;
    if (deal) { this.root.textContent = ''; this.els.clear(); }
    this.left.clear();
    for (const [c, el] of this.els) if (!cards.includes(c)) { this.left.set(c, el.at); el.remove(); this.els.delete(c); }
    const xs = handXs(cards.length);
    cards.forEach((c, i) => {
      let el = this.els.get(c);
      const isNew = !el;
      if (isNew) {
        el = cardEl(c, 'button'); el.type = 'button';
        el.addEventListener('click', () => this.onTap(c));
        this.els.set(c, el);
      }
      // A gap between suits makes the hand read at a glance.
      const on = sel === c, y = HAND.y - (on ? 14 : 0);
      el.at = { x: xs[i], y };
      el.style.setProperty('--at', `translate(${xs[i].toFixed(1)}px, ${y}px)`);
      el.classList.toggle('sel', on); el.classList.toggle('dull', !on && dull(c)); el.classList.toggle('hint', hint === c && !on);
      el.classList.toggle('trump', suitOf(c) === trump);
      el.setAttribute('aria-label', cardName(c)); el.setAttribute('aria-pressed', String(on));
      el.tabIndex = live ? 0 : -1;
      if (this.root.children[i] !== el) this.root.insertBefore(el, this.root.children[i] || null);
      if (isNew && !calm()) el.animate([{ transform: `translate(${CENTER.x - 37}px, ${CENTER.y - 53}px) scale(.5) rotate(-20deg)`, opacity: 0 }, { transform: `translate(${xs[i]}px, ${y}px)`, opacity: 1 }],
        { duration: 300, delay: i * 38, easing: EASE, fill: 'backwards' });
    });
  }
  // A card that cannot be used shakes its head.
  refuse(c) { const el = this.els.get(c); if (!el) return; el.classList.remove('no'); void el.offsetWidth; el.classList.add('no'); setTimeout(() => el.classList.remove('no'), 320); }
  focusBy(d) {
    const list = [...this.root.children], i = list.indexOf(document.activeElement);
    list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length]?.focus({ preventScroll: true });
  }
}

const SCALE = 0.84;
// The trick: one card in front of each seat. When it is complete the winning card lifts, then all four slide to
// whoever took it.
export class Trick {
  constructor(root) { this.root = root; this.els = new Map(); this.taker = -1; }
  clear() { this.root.textContent = ''; this.els.clear(); this.taker = -1; }
  update(view, handLeft, animate) {
    const spots = seatSpots(view.you), keys = new Set(view.trick.map(p => p.seat + ':' + p.card));
    // Cards no longer in the trick go to the seat that took them.
    const gone = [...this.els].filter(([k]) => !keys.has(k));
    if (gone.length) {
      const to = spots[view.lastTrick ? view.lastTrick.winner : this.taker >= 0 ? this.taker : 0];
      gone.forEach(([k, el], i) => {
        this.els.delete(k);
        if (!animate || calm()) { el.remove(); return; }
        const a = el.animate([{ transform: el.style.transform, opacity: 1 }, { transform: `translate(${to.fx - 37}px, ${to.fy - 53}px) scale(.3) rotate(${i * 20 - 30}deg)`, opacity: 0 }], { duration: 330, delay: i * 25, easing: 'ease-in', fill: 'forwards' });
        a.onfinish = () => el.remove();
      });
    }
    view.trick.forEach((p, i) => {
      const k = p.seat + ':' + p.card;
      if (this.els.has(k)) return;
      const s = spots[p.seat], el = cardEl(p.card);
      el.setAttribute('role', 'img'); el.setAttribute('aria-label', cardName(p.card));
      const to = `translate(${s.tx - 37}px, ${s.ty - 53}px) rotate(${s.ta}deg) scale(${SCALE})`;
      el.style.transform = to; el.style.zIndex = i + 1;
      this.root.append(el); this.els.set(k, el);
      if (!animate || calm()) return;
      const own = handLeft.get(p.card);
      const from = own && s.self ? `translate(${own.x}px, ${own.y}px)` : s.self ? `translate(${s.fx - 37}px, ${s.fy}px) scale(.5)` : `translate(${s.fx - 37}px, ${s.fy - 53}px) rotate(${s.a}rad) scale(.42)`;
      el.animate([{ transform: from }, { transform: to }], { duration: 260, easing: EASE, fill: 'backwards' });
    });
    this.taker = view.taker;
    // The card that holds the trick glows in its pair's colour.
    const w = view.trick.length ? view.trick[winningPlay(view.trick, view.trump)] : null, side = w ? sideOf(view, w.seat) : '';
    for (const [k, el] of this.els) {
      const win = !!w && k === w.seat + ':' + w.card;
      el.classList.toggle('us', win && side === 'us'); el.classList.toggle('them', win && side === 'them');
      el.classList.toggle('win', win && view.clearing); el.classList.toggle('top', win && !view.clearing && view.trick.length > 1);
      el.classList.toggle('old', view.clearing && !win);
    }
  }
}
