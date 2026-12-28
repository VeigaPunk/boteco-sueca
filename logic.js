// Boteco Sueca: the partnership card game Sueca as it is played in Brazilian bars, with a 40-card deck.
// Pure JSON state. Randomness comes only from ctx.random(); time comes only from ctx.tick.
//
// Cards are numbers 0..39: suit = floor(card / 10) (0 clubs, 1 diamonds, 2 hearts, 3 spades), rank = card % 10 in
// order of strength (2 3 4 5 6 Q J K 7 A). Four seats; seats 0 and 2 play against seats 1 and 3. Play goes clockwise:
// the seat after yours sits on your left.

export const meta = { minPlayers: 1, maxPlayers: 4, tickRate: 10, serverTick: true };

export const LABELS = ['2', '3', '4', '5', '6', 'Q', 'J', 'K', '7', 'A'];
export const POINTS = [0, 0, 0, 0, 0, 2, 3, 4, 10, 11];
export const rankOf = (card) => card % 10;
export const suitOf = (card) => (card / 10) | 0;
export const pointsOf = (card) => POINTS[card % 10];
export const teamOf = (seat) => seat & 1;

export const config = {
  seats: 4,
  turnTimeoutTicks: 300,      // 30 s human clock; running out plays the waiter's card
  botThinkTicks: [7, 15],     // computer players (and absent people) act after this many ticks
  trickTicks: 15,             // a finished trick stays on the table this long
  handoverTicks: 250,         // the hand's result stays up this long unless everybody continues
  goals: [2, 4, 6],           // games that win the match; four is the classic
  // How each regular bends the shared card sense: ruff (+ trumps sooner), draw (+ leads trumps more), noise (how
  // loosely it picks among good plays).
  temperaments: {
    cautious: { ruff: -0.5, draw: -0.4, noise: 0.5 },
    steady:   { ruff: 0,    draw: 0,    noise: 0.4 },
    sly:      { ruff: 0.2,  draw: -0.6, noise: 0.7 },
    bold:     { ruff: 0.5,  draw: 0.6,  noise: 0.8 },
    reckless: { ruff: 1,    draw: 1,    noise: 1.6 },
  },
  botRoster: [
    { name: 'Seu Manoel', temper: 'steady' },
    { name: 'Dona Fátima', temper: 'cautious' },
    { name: 'Zeca', temper: 'bold' },
    { name: 'Tia Lurdes', temper: 'sly' },
    { name: 'Faísca', temper: 'reckless' },
  ],
  // Table level. friendly: card sense with slips. boteco: plays the hand out in its head a few times against random
  // deals of the cards it cannot see. pro: many more deals, and it never forgets who is out of a suit.
  // (The hidden hands themselves are never read.)
  levels: { friendly: { slip: 0.25, search: 0 }, boteco: { slip: 0.03, search: 10 }, pro: { slip: 0, search: 40 } },
  adviceSearch: 60,           // the waiter's advice plays out this many random deals per candidate card
};

const MAX_EVENTS = 40;
const MAX_LOG = 24;

// ---------- small utilities ----------

function randomFloat(ctx) {
  if (!ctx || typeof ctx.random !== 'function') return 0.5;
  const r = ctx.random();
  if (typeof r !== 'number' || !isFinite(r)) return 0.5;
  return r <= 0 ? 0 : r >= 1 ? 0.999999999 : r;
}
function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const t = list[i]; list[i] = list[j]; list[j] = t;
  }
  return list;
}
function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function event(state, kind, extra) {
  state.serial = (state.serial || 0) + 1;
  state.events.push({ id: state.serial, kind, tick: state.tick, ...extra });
  if (state.events.length > MAX_EVENTS) state.events.splice(0, state.events.length - MAX_EVENTS);
}
function seatIndexById(state, playerId) {
  return state.seats.findIndex((s) => s.id === playerId && s.kind === 'human');
}
function thinkDelay(ctx) {
  const [lo, hi] = config.botThinkTicks;
  return lo + Math.floor(randomFloat(ctx) * (hi - lo + 1));
}
// A hand in the order it is held: suits side by side, black and red alternating, each from low to high.
const SUIT_ORDER = [0, 2, 3, 1];
export function sortHand(cards, trump) {
  // Trumps go to the right end, the rest keep alternating colours.
  const order = trump >= 0 && trump <= 3 ? [(trump + 1) % 4, (trump + 2) % 4, (trump + 3) % 4].sort((a, b) => SUIT_ORDER[a] - SUIT_ORDER[b]).concat(trump) : [0, 1, 2, 3].sort((a, b) => SUIT_ORDER[a] - SUIT_ORDER[b]);
  if (trump >= 0 && trump <= 3) {
    // Three side suits: keep two of one colour apart when possible.
    const [a, b, c] = order;
    const red = (s) => s === 1 || s === 2;
    if (red(a) === red(b) && red(b) !== red(c)) { order[1] = c; order[2] = b; }
  }
  const at = [0, 0, 0, 0];
  order.forEach((s, i) => { at[s] = i; });
  return cards.sort((x, y) => at[suitOf(x)] - at[suitOf(y)] || x - y);
}

// ---------- the rules of a trick ----------

// Does card a beat card b, when b is winning the trick so far? A card of another suit only wins if it is a trump.
export function beats(a, b, trump) {
  const sa = suitOf(a), sb = suitOf(b);
  return sa === sb ? a > b : sa === trump;
}
// Index (into plays) of the play that wins the trick so far.
export function winningPlay(plays, trump) {
  let w = 0;
  for (let i = 1; i < plays.length; i++) if (beats(plays[i].card, plays[w].card, trump)) w = i;
  return w;
}
// The cards of a hand that may be played on the trick: follow the suit led when you can, otherwise anything.
export function legalCards(hand, trick) {
  if (!trick.length) return hand.slice();
  const lead = suitOf(trick[0].card);
  const same = hand.filter((c) => suitOf(c) === lead);
  return same.length ? same : hand.slice();
}
// Games a team wins with these card points and tricks, before any games carried over from tied hands.
export function gamesFor(points, tricks) {
  return tricks === 10 ? 4 : points >= 91 ? 2 : points >= 61 ? 1 : 0;
}

// ---------- card sense, shared by the computer players, the advice and the look-ahead ----------
// Everything here reads only what a seat can know: its own hand, the cards already played (`seen`, a 40-entry
// array), and who has shown to be out of a suit (`voids`).

function isBoss(card, hand, seen) {
  const top = suitOf(card) * 10 + 9;
  for (let c = card + 1; c <= top; c++) if (!seen[c] && !hand.includes(c)) return false;
  return true;
}
function countOut(suit, hand, seen) {
  let n = 0;
  for (let c = suit * 10; c < suit * 10 + 10; c++) if (!seen[c] && !hand.includes(c)) n++;
  return n;
}
// The card to throw when nothing is at stake: no points, lowest rank, and not a trump while something else is left.
function lowest(cards, trump) {
  let best = cards[0], bv = Infinity;
  for (const c of cards) {
    const v = POINTS[c % 10] * 10 + (c % 10) + (suitOf(c) === trump ? 45 : 0);
    if (v < bv) { bv = v; best = c; }
  }
  return best;
}
function richest(cards, trump) {
  let best = cards[0], bv = -Infinity;
  for (const c of cards) {
    const v = POINTS[c % 10] * 10 + (c % 10) - (suitOf(c) === trump ? 200 : 0);
    if (v > bv) { bv = v; best = c; }
  }
  return best;
}
const FLAT = { ruff: 0, draw: 0, noise: 0.4 };

// One seat's card by card sense alone. trick: [{ seat, card }], hand: this seat's cards.
function senseCard(hand, trick, seat, trump, seen, voids, bend) {
  const legal = legalCards(hand, trick);
  if (legal.length === 1) return legal[0];
  const left = (seat + 1) & 3, mate = (seat + 2) & 3, right = (seat + 3) & 3;
  const trumpsOut = countOut(trump, hand, seen);
  const mayRuff = (who, suit) => suit !== trump && voids[who][suit] && !voids[who][trump] && trumpsOut > 0;

  if (!trick.length) {
    let best = legal[0], bv = -Infinity;
    const mine = [0, 0, 0, 0];
    for (const c of hand) mine[suitOf(c)]++;
    for (const c of legal) {
      const s = suitOf(c), p = POINTS[c % 10], boss = isBoss(c, hand, seen);
      let v;
      if (s === trump) {
        const theirs = !(voids[left][trump] && voids[right][trump]) && trumpsOut > 0;
        if (!theirs) v = boss ? 0.5 + p * 0.02 : 0;
        else if (boss) v = 1.1 + (mine[s] >= 4 ? 0.6 : 0) + bend.draw * 0.5;
        else if (p >= 10) v = -1.8;
        else v = -0.3 + (mine[s] >= 5 ? 0.7 : 0) + bend.draw * 0.4 - p * 0.1;
      } else {
        const ruffed = mayRuff(left, s) || mayRuff(right, s), out = countOut(s, hand, seen);
        if (boss && !ruffed) v = 2 + p * 0.08 - (out < 3 && trumpsOut > 0 ? 0.7 : 0);
        else if (p > 0) v = -p * 0.16 - (ruffed ? 0.5 : 0);
        else v = 0.3 + (mine[s] <= 2 && mine[trump] > 0 ? 0.2 : 0) + (mayRuff(mate, s) ? 0.8 : 0) - (ruffed ? 0.6 : 0) - (c % 10) * 0.01;
      }
      if (v > bv) { bv = v; best = c; }
    }
    return best;
  }

  const lead = suitOf(trick[0].card), w = winningPlay(trick, trump), top = trick[w].card;
  const ours = teamOf(trick[w].seat) === teamOf(seat), last = trick.length === 3;
  let pot = 0;
  for (const p of trick) pot += POINTS[p.card % 10];
  // Seats still to play after this one, and whether one of them may beat what lies on the table.
  const after = [];
  for (let k = 1; k <= 3 - trick.length; k++) after.push((seat + k) & 3);
  const foeAfter = after.filter((x) => teamOf(x) !== teamOf(seat));
  const following = suitOf(legal[0]) === lead;
  const topIsBoss = isBoss(top, hand, seen);
  const safe = last || !foeAfter.length || (foeAfter.every((x) => !mayRuff(x, lead) || suitOf(top) === trump) && topIsBoss);

  if (following) {
    const winners = suitOf(top) === lead || lead === trump ? legal.filter((c) => beats(c, top, trump)) : [];
    if (ours) {
      if (safe) return richest(legal, trump === lead ? -1 : trump);
      const boss = winners.find((c) => isBoss(c, hand, seen));
      if (boss !== undefined && foeAfter.every((x) => !mayRuff(x, lead))) return boss;
      return lowest(legal, -1);
    }
    if (winners.length) {
      if (last) return richest(winners, -1);
      const boss = winners.filter((c) => isBoss(c, hand, seen)).pop();
      if (boss !== undefined && foeAfter.every((x) => !mayRuff(x, lead))) return boss;
      const cheap = winners.filter((c) => POINTS[c % 10] <= 4);
      if (cheap.length && (pot >= 4 || lead === trump)) return cheap[0];
    }
    return lowest(legal, -1);
  }

  // Out of the suit led.
  const trumps = lead === trump ? [] : legal.filter((c) => suitOf(c) === trump);
  const others = legal.filter((c) => suitOf(c) !== trump);
  if (ours && safe) return others.length ? richest(others, trump) : lowest(legal, trump);
  if (!ours && trumps.length) {
    const winners = suitOf(top) === trump ? trumps.filter((c) => c > top) : trumps;
    if (winners.length) {
      const worth = pot + (last ? 3 : 0) + bend.ruff * 3;
      if (worth >= 4 || !others.length) {
        if (last) return richest(winners, -1);
        // A foe still to play who is also out of the suit could trump over a small one.
        const over = foeAfter.some((x) => mayRuff(x, lead));
        const plain = winners.filter((c) => POINTS[c % 10] === 0);
        return over && winners.length > 1 ? winners[winners.length - 1] : plain.length ? plain[0] : winners[0];
      }
    }
  }
  return others.length ? lowest(others, trump) : lowest(legal, trump);
}

// Plays a deal to its end with card sense in every seat; returns the card points of team 0.
// hands: four arrays (changed in place); trick: plays already on the table; turn: whose move it is.
function playOut(hands, trick, turn, trump, seen, voids, pts0) {
  let pts = pts0;
  for (let guard = 0; guard < 44; guard++) {
    if (trick.length === 4) {
      const w = trick[winningPlay(trick, trump)].seat;
      let p = 0;
      for (const x of trick) p += POINTS[x.card % 10];
      if (!(w & 1)) pts += p;
      trick = []; turn = w;
      if (!hands[w].length) break;
    }
    const hand = hands[turn];
    const c = senseCard(hand, trick, turn, trump, seen, voids, FLAT);
    hand.splice(hand.indexOf(c), 1);
    if (trick.length && suitOf(c) !== suitOf(trick[0].card)) voids[turn][suitOf(trick[0].card)] = true;
    seen[c] = 1;
    trick.push({ seat: turn, card: c });
    turn = (turn + 1) & 3;
  }
  return pts;
}

// One random deal of the cards this seat cannot see, respecting hand sizes, known voids and the turned-up trump card
// (it sits in the dealer's hand until played). Returns four hands, or null when the dice found no fit.
function dealUnseen(state, idx, random) {
  const own = state.seats[idx].hand;
  const hands = [[], [], [], []], room = state.seats.map((s, j) => (j === idx ? 0 : s.hand.length));
  hands[idx] = own.slice();
  const pool = [];
  for (let c = 0; c < 40; c++) if (!state.seen[c] && !own.includes(c)) pool.push(c);
  const fixed = state.trumpCard;
  if (state.dealer !== idx && !state.seen[fixed]) {
    hands[state.dealer].push(fixed); room[state.dealer]--;
    pool.splice(pool.indexOf(fixed), 1);
  }
  shuffle(pool, random);
  // Cards with the fewest possible holders are placed first.
  const options = (c) => { let n = 0; for (let j = 0; j < 4; j++) if (j !== idx && !state.voids[j][suitOf(c)]) n++; return n; };
  pool.sort((a, b) => options(a) - options(b));
  for (const c of pool) {
    let total = 0;
    for (let j = 0; j < 4; j++) if (room[j] > 0 && !state.voids[j][suitOf(c)]) total += room[j];
    if (!total) return null;
    let pick = random() * total, to = -1;
    for (let j = 0; j < 4; j++) {
      if (room[j] <= 0 || state.voids[j][suitOf(c)]) continue;
      pick -= room[j]; to = j;
      if (pick < 0) break;
    }
    hands[to].push(c); room[to]--;
  }
  return hands;
}
function dealAnyhow(state, idx, random) {
  for (let tries = 0; tries < 6; tries++) { const h = dealUnseen(state, idx, random); if (h) return h; }
  // The inferences left no fit (it cannot happen with true voids): deal without them.
  const own = state.seats[idx].hand, pool = [], hands = [[], [], [], []];
  for (let c = 0; c < 40; c++) if (!state.seen[c] && !own.includes(c)) pool.push(c);
  shuffle(pool, random);
  let at = 0;
  for (let j = 0; j < 4; j++) hands[j] = j === idx ? own.slice() : pool.slice(at, at += state.seats[j].hand.length);
  return hands;
}

// What a final count is worth to a team: mostly the points, with steps where the games change hands.
function worth(points) {
  return (points - 60) / 60 + (points > 60 ? 0.5 : points < 60 ? -0.5 : 0) + (points >= 91 ? 0.25 : 0) - (points <= 29 ? 0.25 : 0);
}
// Values each legal card by playing the hand out against random deals. Returns [{ card, v }], best first.
function search(state, idx, deals, random) {
  const hand = state.seats[idx].hand, legal = legalCards(hand, state.trick), team = teamOf(idx);
  const sums = legal.map(() => 0);
  for (let d = 0; d < deals; d++) {
    const dealt = dealAnyhow(state, idx, random);
    // Each candidate meets the same deal, so luck cancels out of the comparison.
    for (let m = 0; m < legal.length; m++) {
      const c = legal[m];
      const hands = dealt.map((h) => h.slice()), seen = state.seen.slice(), voids = state.voids.map((v) => v.slice());
      const trick = state.trick.map((p) => ({ seat: p.seat, card: p.card }));
      hands[idx].splice(hands[idx].indexOf(c), 1);
      if (trick.length && suitOf(c) !== suitOf(trick[0].card)) voids[idx][suitOf(trick[0].card)] = true;
      seen[c] = 1;
      trick.push({ seat: idx, card: c });
      const p0 = playOut(hands, trick, (idx + 1) & 3, state.trump, seen, voids, state.pts[0]);
      sums[m] += worth(team === 0 ? p0 : 120 - p0);
    }
  }
  return legal.map((card, m) => ({ card, v: sums[m] / deals })).sort((a, b) => b.v - a.v);
}

// ---------- the waiter's advice (also plays for absent people) ----------
function adviseCard(state, idx) {
  const hand = state.seats[idx].hand, legal = legalCards(hand, state.trick);
  if (legal.length === 1) return legal[0];
  const sense = senseCard(hand, state.trick, idx, state.trump, state.seen, state.voids, FLAT);
  const ranked = search(state, idx, config.adviceSearch, mulberry(state.serial * 7919 + idx));
  // Where the look-ahead sees no real difference, plain card sense decides.
  const own = ranked.find((r) => r.card === sense);
  return own && ranked[0].v - own.v < 0.012 ? sense : ranked[0].card;
}
// viewFor runs ten times a second, but the advice only changes when something happens at the table.
const ADVICE = new WeakMap();
function adviceFor(state, idx) {
  let a = ADVICE.get(state);
  if (!a || a.serial !== state.serial || a.idx !== idx) {
    a = { serial: state.serial, idx, card: adviseCard(state, idx) };
    ADVICE.set(state, a);
  }
  return { type: 'play', card: a.card };
}

function botCard(state, idx, ctx) {
  const seat = state.seats[idx], hand = seat.hand, legal = legalCards(hand, state.trick);
  const roll = randomFloat(ctx);
  if (legal.length === 1) return legal[0];
  const bend = config.temperaments[seat.temper] || FLAT;
  const level = config.levels[state.rules.level] || config.levels.boteco;
  // A slip: any card that follows the rules.
  if (roll < level.slip * bend.noise) return legal[Math.floor(((roll * 7919) % 1) * legal.length)];
  // The friendly table forgets who is out of what.
  const voids = level.search ? state.voids : [[], [], [], []];
  const sense = senseCard(hand, state.trick, idx, state.trump, state.seen, voids, bend);
  if (!level.search) return sense;
  const ranked = search(state, idx, level.search, mulberry(Math.floor(roll * 4294967296)));
  // The regular's own habit wins where the look-ahead sees little between the cards.
  const own = ranked.find((r) => r.card === sense), slack = 0.03 + bend.noise * 0.03 * (10 / level.search);
  return own && ranked[0].v - own.v < slack ? sense : ranked[0].card;
}

// ---------- the hand: deal, tricks, count ----------

function startHand(state, ctx) {
  state.round += 1;
  state.trick = []; state.lastTrick = null; state.pts = [0, 0]; state.tricks = [0, 0];
  state.seen = new Array(40).fill(0); state.voids = [0, 1, 2, 3].map(() => [false, false, false, false]);
  state.clearAt = 0; state.ready = []; state.turnEndsAt = 0; state.botActAt = 0;
  // The deal passes to the left; the dealer's last card is turned up and names the trump.
  state.dealer = (state.dealer + 1) & 3;
  const deck = shuffle(Array.from({ length: 40 }, (_, i) => i), () => randomFloat(ctx));
  state.seats.forEach((s) => { s.hand = []; });
  deck.forEach((card, i) => state.seats[(state.dealer + 1 + (i % 4)) & 3].hand.push(card));
  state.trumpCard = deck[39];
  state.trump = suitOf(state.trumpCard);
  state.seats.forEach((s) => sortHand(s.hand, state.trump));
  state.phase = 'playing';
  event(state, 'hand', { round: state.round, seat: state.dealer, card: state.trumpCard });
  state.turn = (state.dealer + 1) & 3;
  beginTurn(state, ctx);
}

function beginTurn(state, ctx) {
  const seat = state.seats[state.turn];
  state.turnEndsAt = 0; state.botActAt = 0;
  if (!seat) return;
  event(state, 'turn', { seat: state.turn });
  if (seat.kind === 'bot' || !seat.connected) state.botActAt = state.tick + thinkDelay(ctx);
  else state.turnEndsAt = state.tick + config.turnTimeoutTicks;
}

function playCard(state, ctx, idx, card) {
  const seat = state.seats[idx];
  const lead = state.trick.length ? suitOf(state.trick[0].card) : -1;
  seat.hand.splice(seat.hand.indexOf(card), 1);
  state.seen[card] = 1;
  if (lead >= 0 && suitOf(card) !== lead) state.voids[idx][lead] = true;
  state.trick.push({ seat: idx, card });
  // cut: a trump on another suit's trick that takes the lead.
  const w = winningPlay(state.trick, state.trump);
  const cut = lead >= 0 && lead !== state.trump && suitOf(card) === state.trump && state.trick[w].seat === idx;
  event(state, 'play', { seat: idx, card, cut });
  if (state.trick.length < 4) { state.turn = (idx + 1) & 3; beginTurn(state, ctx); return; }
  const winner = state.trick[w].seat;
  let points = 0;
  for (const p of state.trick) points += pointsOf(p.card);
  state.pts[teamOf(winner)] += points; state.tricks[teamOf(winner)] += 1;
  state.turn = -1; state.turnEndsAt = 0; state.botActAt = 0;
  state.taker = winner;
  state.clearAt = state.tick + config.trickTicks;
  event(state, 'trick', { seat: winner, count: points, team: teamOf(winner) });
}
function finishTrick(state, ctx) {
  const winner = state.taker;
  let points = 0;
  for (const p of state.trick) points += pointsOf(p.card);
  state.lastTrick = { plays: state.trick, winner, points };
  state.trick = []; state.clearAt = 0;
  event(state, 'clear', { seat: winner });
  if (!state.seats[winner].hand.length) { endHand(state); return; }
  state.turn = winner;
  beginTurn(state, ctx);
}

function endHand(state) {
  const [a, b] = state.pts;
  state.turn = -1; state.turnEndsAt = 0; state.botActAt = 0; state.clearAt = 0; state.ready = [];
  let team = -1, award = 0, kind = 'tie';
  if (a === b) {
    // Sixty all: nobody scores, and with the house rule the next hand is worth one game more.
    if (state.rules.tieCarries) state.carry += 1;
  } else {
    team = a > b ? 0 : 1;
    const base = gamesFor(state.pts[team], state.tricks[team]);
    kind = base === 4 ? 'bandeira' : base === 2 ? 'capote' : 'jogo';
    award = base + state.carry;
    state.carry = 0;
    state.games[team] += award;
  }
  state.last = { round: state.round, pts: [a, b], tricks: state.tricks.slice(), team, award, kind };
  state.log.push(state.last);
  if (state.log.length > MAX_LOG) state.log.shift();
  event(state, 'end', { round: state.round, team, count: award, how: kind });
  state.phase = 'handover';
  state.handoverEndsAt = state.tick + config.handoverTicks;
  if (team >= 0 && state.games[team] >= state.rules.goal) {
    state.phase = 'over';
    state.winner = team;
    event(state, 'over', { team });
  }
}

const automatic = (s) => s.kind === 'bot' || !s.connected;

function runTick(state, ctx) {
  if (state.phase === 'handover') {
    if (state.tick >= state.handoverEndsAt) startHand(state, ctx);
    return;
  }
  if (state.phase !== 'playing') return;
  if (state.clearAt) { if (state.tick >= state.clearAt) finishTrick(state, ctx); return; }
  const idx = state.turn, seat = state.seats[idx];
  if (!seat) return;
  if (automatic(seat)) {
    state.turnEndsAt = 0;
    if (!state.botActAt) state.botActAt = state.tick + thinkDelay(ctx);
    if (state.tick >= state.botActAt) playCard(state, ctx, idx, seat.kind === 'bot' ? botCard(state, idx, ctx) : adviseCard(state, idx));
    return;
  }
  state.botActAt = 0;
  if (!state.turnEndsAt) state.turnEndsAt = state.tick + config.turnTimeoutTicks;
  if (state.tick >= state.turnEndsAt) {
    // Out of time: the waiter's card goes down.
    event(state, 'timeout', { seat: idx });
    playCard(state, ctx, idx, adviseCard(state, idx));
  }
}

// ---------- table construction ----------

function makeSeat(id, name, kind, temper) {
  return { id, name, kind, temper: temper || null, hand: [], connected: true };
}
export function cleanRules(o, base) {
  const b = base || { goal: 4, showPoints: true, tieCarries: true, level: 'boteco' };
  const s = o && typeof o === 'object' ? o : {};
  const bool = (k) => (typeof s[k] === 'boolean' ? s[k] : b[k]);
  return {
    goal: config.goals.includes(s.goal) ? s.goal : b.goal,
    showPoints: bool('showPoints'), tieCarries: bool('tieCarries'),
    level: typeof s.level === 'string' && Object.prototype.hasOwnProperty.call(config.levels, s.level) ? s.level : b.level,
  };
}
// Three different regulars, in the order they fill the empty chairs.
export function cleanCast(cast) {
  const n = config.botRoster.length, out = [];
  for (const x of Array.isArray(cast) ? cast : []) if (Number.isInteger(x) && x >= 0 && x < n && !out.includes(x) && out.length < 3) out.push(x);
  for (let i = 0; out.length < 3; i++) if (!out.includes(i)) out.push(i);
  return out;
}
// Who sits where. `others` are the people after the first one, then the computer players, up to three; `partner` is
// the index among them of the first person's partner. Returns their indices for seats 1, 2 and 3.
export function seatOrder(partner) {
  const p = Number.isInteger(partner) && partner >= 0 && partner <= 2 ? partner : 1;
  const rest = [0, 1, 2].filter((i) => i !== p);
  return [rest[0], p, rest[1]];
}

// options (all optional): { rules, cast, partner, names: { [playerId]: displayName } }.
export function setup(ctx, players, options) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  const o = options && typeof options === 'object' ? options : {};
  let ids = (Array.isArray(players) ? players : []).filter((id) => typeof id === 'string' && id.length > 0);
  ids = ids.filter((id, i) => ids.indexOf(id) === i).slice(0, config.seats);
  if (!ids.length) ids = ['player-1'];
  const names = o.names && typeof o.names === 'object' ? o.names : {};
  const people = ids.map((id, i) => {
    const given = typeof names[id] === 'string' ? names[id].trim().slice(0, 16) : '';
    return makeSeat(id, given || (ids.length === 1 ? 'You' : 'Player ' + (i + 1)), 'human');
  });
  const cast = cleanCast(o.cast), others = people.slice(1);
  for (let i = 0; others.length < 3; i++) {
    let id = 'bot-' + (i + 1);
    while (ids.includes(id)) id += 'x';
    const b = config.botRoster[cast[i]];
    others.push(makeSeat(id, b.name, 'bot', b.temper));
  }
  const order = seatOrder(o.partner);
  const seats = [people[0], others[order[0]], others[order[1]], others[order[2]]];
  const state = {
    selfId: ids[0], tick: Number.isFinite(c.tick) ? c.tick : 0, serial: 0, round: 0,
    rules: cleanRules(o.rules), seats, phase: 'playing', turn: -1, dealer: Math.floor(randomFloat(c) * 4),
    trump: 0, trumpCard: 0, trick: [], lastTrick: null, taker: -1, pts: [0, 0], tricks: [0, 0], games: [0, 0], carry: 0,
    seen: [], voids: [], last: null, log: [], clearAt: 0, turnEndsAt: 0, botActAt: 0, handoverEndsAt: 0, ready: [], winner: null, events: [],
  };
  startHand(state, c);
  return state;
}

function applyMembership(state, action, ctx) {
  const idx = seatIndexById(state, action.player);
  if (idx < 0) return;
  const seat = state.seats[idx], was = seat.connected;
  if (typeof action.connected === 'boolean') seat.connected = action.connected;
  if (state.phase === 'playing' && state.turn === idx && was !== seat.connected) {
    if (seat.connected) { state.botActAt = 0; state.turnEndsAt = state.tick + config.turnTimeoutTicks; }
    else { state.turnEndsAt = 0; state.botActAt = state.tick + thinkDelay(ctx); }
  }
}

// ---------- public actions ----------

export function validateAction(state, playerId, action) {
  if (!state || !Array.isArray(state.seats) || !action || typeof action !== 'object' || Array.isArray(action)) return false;
  const type = action.type;
  if (type === 'tick') return playerId === null;
  if (type === 'membership') return playerId === null && typeof action.player === 'string' && typeof action.connected === 'boolean';
  if (typeof playerId !== 'string') return false;
  const idx = seatIndexById(state, playerId);
  if (idx < 0) return false;
  if (state.phase === 'handover') return type === 'continue';
  if (state.phase !== 'playing' || state.turn !== idx || state.clearAt) return false;
  if (type === 'auto') return true;
  return type === 'play' && Number.isInteger(action.card) && legalCards(state.seats[idx].hand, state.trick).includes(action.card);
}

export function applyAction(state, playerId, action, ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  if (!validateAction(state, playerId, action)) return state;
  if (Number.isFinite(c.tick)) state.tick = Math.max(state.tick || 0, c.tick);
  else if (action.type === 'tick') state.tick += 1;
  if (action.type === 'tick') { runTick(state, c); return state; }
  if (action.type === 'membership') { applyMembership(state, action, c); return state; }
  const idx = seatIndexById(state, playerId);
  if (action.type === 'continue') {
    if (!state.ready.includes(playerId)) state.ready.push(playerId);
    if (state.seats.every((s) => automatic(s) || state.ready.includes(s.id))) startHand(state, c);
    return state;
  }
  playCard(state, c, idx, action.type === 'auto' ? adviseCard(state, idx) : action.card);
  return state;
}

export function isGameOver(state) {
  const over = !!state && state.phase === 'over';
  return { over, winners: over ? state.seats.filter((s, i) => s.kind === 'human' && teamOf(i) === state.winner).map((s) => s.id) : [] };
}

// ---------- view: what one seat may see ----------

export function viewFor(state, playerId) {
  const you = seatIndexById(state, playerId);
  const over = state.phase === 'handover' || state.phase === 'over';
  const yourTurn = you >= 0 && state.phase === 'playing' && state.turn === you && !state.clearAt;
  const players = {};
  for (const s of state.seats) if (s.kind === 'human') players[s.id] = { connected: s.connected };
  return {
    selfId: playerId, you, phase: state.phase, round: state.round, tick: state.tick,
    result: state.phase === 'over' && you >= 0 ? (state.winner === teamOf(you) ? 'win' : 'loss') : null,
    rules: { ...state.rules, turnTimeoutTicks: config.turnTimeoutTicks, tickRate: meta.tickRate },
    seats: state.seats.map((s, i) => ({
      id: s.id, name: s.name, kind: s.kind, temper: s.temper, connected: s.connected, count: s.hand.length,
      hand: i === you ? s.hand.slice() : null,
    })),
    turn: state.turn, dealer: state.dealer, trump: state.trump, trumpCard: state.trumpCard,
    // The turned-up card lies with the dealer until it is played.
    trumpHeld: !state.seen[state.trumpCard],
    trick: state.trick.map((p) => ({ seat: p.seat, card: p.card })),
    clearing: !!state.clearAt, taker: state.clearAt ? state.taker : -1,
    lastTrick: state.lastTrick ? { plays: state.lastTrick.plays.map((p) => ({ seat: p.seat, card: p.card })), winner: state.lastTrick.winner, points: state.lastTrick.points } : null,
    // The running count is public only where the house says so; the tricks each side took are always on the table.
    pts: state.rules.showPoints || over ? state.pts.slice() : null,
    tricks: state.tricks.slice(), games: state.games.slice(), carry: state.carry,
    last: over && state.last ? { ...state.last, pts: state.last.pts.slice(), tricks: state.last.tricks.slice() } : null,
    log: state.log.map((h) => ({ round: h.round, pts: h.pts.slice(), team: h.team, award: h.award, kind: h.kind })),
    legal: yourTurn ? legalCards(state.seats[you].hand, state.trick) : null,
    turnEndsAt: state.turnEndsAt, handoverEndsAt: state.handoverEndsAt,
    winner: state.winner, ready: you >= 0 && state.ready.includes(playerId),
    advice: yourTurn ? adviceFor(state, you) : null,
    players, events: state.events.map((e) => ({ ...e })),
  };
}
