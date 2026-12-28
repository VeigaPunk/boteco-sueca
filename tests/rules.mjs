// Rules, computer players, hidden information and the two languages. Run: node tests/rules.mjs
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import { TABLES } from '../src/i18n.js';
const rng = seed => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const CLUBS = 0, DIAMONDS = 1, HEARTS = 2, SPADES = 3;
const card = (r, s) => s * 10 + L.LABELS.indexOf(r);
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok  ' + name); };
// A table of four people (nothing moves by itself) with chosen hands, seat 0 to lead and a chosen trump.
function table(hands, trump = SPADES, rules = {}) {
  const ids = ['p0', 'p1', 'p2', 'p3'], ctx = { tick: 0, random: rng(5) };
  const s = L.setup(ctx, ids, { rules });
  hands.forEach((h, i) => { s.seats[i].hand = h.slice(); });
  Object.assign(s, { turn: 0, dealer: 3, trump, trumpCard: -1, trick: [], seen: new Array(40).fill(0), pts: [0, 0], tricks: [0, 0] });
  s.ctx = ctx;
  s.can = (i, c) => L.validateAction(s, 'p' + i, { type: 'play', card: c });
  s.play = (i, c) => { const ok = s.can(i, c); L.applyAction(s, 'p' + i, { type: 'play', card: c }, ctx); return ok; };
  s.wait = n => { for (let k = 0; k < n; k++) { ctx.tick = s.tick + 1; L.applyAction(s, null, { type: 'tick' }, ctx); } };
  return s;
}
// Plays a whole match with every seat on the waiter's advice; returns the final state.
function match(seed, rules, check) {
  const ctx = { tick: 0, random: rng(seed) };
  const s = L.setup(ctx, ['you'], { rules });
  for (let guard = 0; s.phase !== 'over' && guard < 200000; guard++) {
    ctx.tick = s.tick + 1;
    if (s.phase === 'handover') { if (check) check(s); L.applyAction(s, 'you', { type: 'continue' }, ctx); continue; }
    if (s.turn === 0 && !s.clearAt) { assert.ok(L.validateAction(s, 'you', { type: 'auto' })); L.applyAction(s, 'you', { type: 'auto' }, ctx); continue; }
    L.applyAction(s, null, { type: 'tick' }, ctx);
  }
  return s;
}

test('forty cards, ten each, 120 points in the deck', () => {
  for (let seed = 1; seed < 40; seed++) {
    const s = L.setup({ tick: 0, random: rng(seed) }, ['a'], {});
    const all = s.seats.flatMap(x => x.hand);
    assert.equal(all.length, 40); assert.equal(new Set(all).size, 40);
    assert.ok(all.every(c => Number.isInteger(c) && c >= 0 && c < 40));
    assert.ok(s.seats.every(x => x.hand.length === 10));
    assert.equal(all.reduce((n, c) => n + L.pointsOf(c), 0), 120);
  }
});

test('the dealer holds the turned-up card, its suit is trump, and the player on the dealer\'s left leads', () => {
  for (let seed = 1; seed < 40; seed++) {
    const s = L.setup({ tick: 0, random: rng(seed) }, ['a'], {});
    assert.ok(s.seats[s.dealer].hand.includes(s.trumpCard));
    assert.equal(s.trump, L.suitOf(s.trumpCard));
    assert.equal(s.turn, (s.dealer + 1) % 4);
  }
});

test('card strength is A, 7, K, J, Q, 6 down to 2, and points are 11, 10, 4, 3, 2', () => {
  const order = ['A', '7', 'K', 'J', 'Q', '6', '5', '4', '3', '2'];
  for (let i = 0; i < order.length - 1; i++) assert.ok(L.beats(card(order[i], HEARTS), card(order[i + 1], HEARTS), SPADES), order[i] + ' beats ' + order[i + 1]);
  assert.deepEqual(['A', '7', 'K', 'J', 'Q', '6', '2'].map(r => L.pointsOf(card(r, CLUBS))), [11, 10, 4, 3, 2, 0, 0]);
});

test('you must follow the suit led when you can', () => {
  const s = table([[card('A', HEARTS), card('2', CLUBS)], [card('3', HEARTS), card('7', SPADES)], [card('4', CLUBS), card('5', CLUBS)], [card('6', HEARTS), card('K', CLUBS)]]);
  assert.ok(s.play(0, card('A', HEARTS)));
  assert.equal(s.can(1, card('7', SPADES)), false, 'no trumping while holding the suit');
  assert.ok(s.play(1, card('3', HEARTS)));
  assert.ok(s.can(2, card('4', CLUBS)) && s.can(2, card('5', CLUBS)), 'out of the suit: any card');
});

test('out of turn, unknown cards and cards you do not hold are refused', () => {
  const s = table([[card('A', HEARTS)], [card('3', HEARTS)], [card('4', HEARTS)], [card('6', HEARTS)]]);
  assert.equal(s.can(1, card('3', HEARTS)), false);
  assert.equal(s.can(0, card('3', HEARTS)), false);
  assert.equal(L.validateAction(s, 'p0', { type: 'play', card: 99 }), false);
  assert.equal(L.validateAction(s, 'p0', { type: 'play', card: '21' }), false);
  assert.equal(L.validateAction(s, 'nobody', { type: 'play', card: card('A', HEARTS) }), false);
  assert.equal(L.validateAction(s, 'p0', { type: 'tick' }), false);
});

test('the highest card of the suit led takes the trick, and the taker leads the next', () => {
  const s = table([[card('K', HEARTS), card('2', CLUBS)], [card('7', HEARTS), card('3', CLUBS)], [card('A', HEARTS), card('4', CLUBS)], [card('A', CLUBS), card('5', CLUBS)]]);
  s.play(0, card('K', HEARTS)); s.play(1, card('7', HEARTS)); s.play(2, card('A', HEARTS)); s.play(3, card('A', CLUBS));
  s.wait(L.config.trickTicks + 1);
  assert.equal(s.turn, 2); assert.deepEqual(s.pts, [36, 0]); assert.deepEqual(s.tricks, [1, 0]);
});

test('a trump beats any other suit, and a higher trump beats a lower one', () => {
  const s = table([[card('A', HEARTS), card('2', CLUBS)], [card('2', SPADES), card('3', CLUBS)], [card('7', HEARTS), card('4', CLUBS)], [card('3', SPADES), card('5', CLUBS)]]);
  s.play(0, card('A', HEARTS)); s.play(1, card('2', SPADES)); s.play(2, card('7', HEARTS)); s.play(3, card('3', SPADES));
  s.wait(L.config.trickTicks + 1);
  assert.equal(s.turn, 3); assert.deepEqual(s.pts, [0, 21]);
});

test('a card of a third suit never wins', () => {
  assert.equal(L.winningPlay([{ card: card('2', HEARTS) }, { card: card('A', CLUBS) }, { card: card('A', DIAMONDS) }, { card: card('3', HEARTS) }], SPADES), 3);
});

test('61 points is one game, 91 is a capote of two, every trick is a bandeira of four', () => {
  assert.deepEqual([60, 61, 90, 91, 120].map(p => L.gamesFor(p, 5)), [0, 1, 1, 2, 2]);
  assert.equal(L.gamesFor(120, 10), 4);
});

test('a 60 to 60 hand scores nothing and, with the house rule, makes the next hand worth one more', () => {
  const tie = (tieCarries) => {
    const s = table([[card('A', HEARTS)], [card('2', HEARTS)], [card('3', HEARTS)], [card('4', HEARTS)]], SPADES, { tieCarries });
    s.pts = [49, 60]; s.tricks = [4, 5];
    s.play(0, card('A', HEARTS)); s.play(1, card('2', HEARTS)); s.play(2, card('3', HEARTS)); s.play(3, card('4', HEARTS));
    s.wait(L.config.trickTicks + 1);
    return s;
  };
  const a = tie(true);
  assert.equal(a.phase, 'handover'); assert.deepEqual(a.pts, [60, 60]); assert.deepEqual(a.games, [0, 0]); assert.equal(a.carry, 1); assert.equal(a.last.kind, 'tie');
  assert.equal(tie(false).carry, 0);
});

test('the carried game is paid with the next hand that has a winner', () => {
  const s = table([[card('A', HEARTS)], [card('2', HEARTS)], [card('3', HEARTS)], [card('4', HEARTS)]]);
  s.carry = 1; s.pts = [60, 49]; s.tricks = [5, 4];
  s.play(0, card('A', HEARTS)); s.play(1, card('2', HEARTS)); s.play(2, card('3', HEARTS)); s.play(3, card('4', HEARTS));
  s.wait(L.config.trickTicks + 1);
  assert.deepEqual(s.games, [2, 0]); assert.equal(s.carry, 0); assert.equal(s.last.award, 2);
});

test('the match ends when a pair reaches the goal', () => {
  const s = table([[card('A', HEARTS)], [card('2', HEARTS)], [card('3', HEARTS)], [card('4', HEARTS)]], SPADES, { goal: 2 });
  s.games = [1, 0]; s.pts = [60, 49]; s.tricks = [5, 4];
  s.play(0, card('A', HEARTS)); s.play(1, card('2', HEARTS)); s.play(2, card('3', HEARTS)); s.play(3, card('4', HEARTS));
  s.wait(L.config.trickTicks + 1);
  assert.equal(s.phase, 'over'); assert.equal(s.winner, 0);
  assert.deepEqual(L.isGameOver(s).winners.sort(), ['p0', 'p2']);
  assert.equal(L.viewFor(s, 'p1').result, 'loss'); assert.equal(L.viewFor(s, 'p2').result, 'win');
});

test('a view shows your own hand and nobody else\'s', () => {
  const s = L.setup({ tick: 0, random: rng(9) }, ['a', 'b'], {});
  for (const id of ['a', 'b']) {
    const v = L.viewFor(s, id);
    v.seats.forEach((seat, i) => { if (i === v.you) assert.equal(seat.hand.length, 10); else assert.equal(seat.hand, null); });
    assert.ok(!JSON.stringify(v).includes('"seen"') && !JSON.stringify(v).includes('"voids"'));
  }
  assert.equal(L.viewFor(s, 'stranger').seats.every(x => x.hand === null), true);
});

test('with the count off the slate, points stay hidden until the hand is over', () => {
  const s = L.setup({ tick: 0, random: rng(4) }, ['a'], { rules: { showPoints: false } });
  assert.equal(L.viewFor(s, 'a').pts, null);
  s.phase = 'handover';
  assert.deepEqual(L.viewFor(s, 'a').pts, [0, 0]);
});

test('advice is always a card you may play, and only on your turn', () => {
  for (let seed = 1; seed < 25; seed++) {
    const ctx = { tick: 0, random: rng(seed) }, s = L.setup(ctx, ['a'], {});
    for (let k = 0; k < 400 && s.phase === 'playing'; k++) {
      ctx.tick = s.tick + 1;
      const v = L.viewFor(s, 'a');
      if (v.turn === v.you && !v.clearing) { assert.ok(v.legal.includes(v.advice.card)); L.applyAction(s, 'a', v.advice, ctx); } else { assert.equal(v.advice, null); L.applyAction(s, null, { type: 'tick' }, ctx); }
    }
  }
});

test('a player who runs out of time is played by the house', () => {
  const ctx = { tick: 0, random: rng(2) }, s = L.setup(ctx, ['a'], {});
  let guard = 0;
  while (s.turn !== 0 && guard++ < 500) { ctx.tick = s.tick + 1; L.applyAction(s, null, { type: 'tick' }, ctx); }
  const before = s.seats[0].hand.length;
  for (let k = 0; k <= L.config.turnTimeoutTicks + 1; k++) { ctx.tick = s.tick + 1; L.applyAction(s, null, { type: 'tick' }, ctx); }
  assert.equal(s.seats[0].hand.length, before - 1);
});

test('the same seed deals the same match', () => {
  const a = match(77, { goal: 2, level: 'boteco' }), b = match(77, { goal: 2, level: 'boteco' });
  assert.deepEqual(a.log, b.log); assert.deepEqual(a.games, b.games);
});

test('whole matches at every level: every hand adds up to 120, the deal moves to the left, a pair reaches the goal', () => {
  for (const level of Object.keys(L.config.levels)) for (let seed = 1; seed <= 4; seed++) {
    let dealer = -1;
    const s = match(seed * 31, { goal: 4, level }, st => {
      assert.equal(st.pts[0] + st.pts[1], 120); assert.equal(st.tricks[0] + st.tricks[1], 10);
      if (dealer >= 0) assert.equal(st.dealer, (dealer + 1) % 4);
      dealer = st.dealer;
    });
    assert.equal(s.phase, 'over'); assert.ok(s.games[s.winner] >= 4);
  }
});

test('settings from outside are cleaned', () => {
  assert.deepEqual(L.cleanRules({ goal: 99, showPoints: 'yes', level: 'god' }), { goal: 4, showPoints: true, tieCarries: true, level: 'boteco' });
  assert.deepEqual(L.cleanCast([4, 4, 'x', 9]), [4, 0, 1]);
  assert.deepEqual([0, 1, 2].map(p => L.seatOrder(p)[1]), [0, 1, 2]);
  assert.deepEqual(L.seatOrder(7), [0, 1, 2]);
});

// ---------- what the regulars and the waiter never do ----------
// Three cards each, everything else already played: seats 1, 2 and 3 play `plays` in turn, then the waiter advises seat 0.
function lastToPlay(hands, plays, trump = SPADES) {
  const s = table(hands, trump);
  for (const h of hands) for (const c of h) s.seen[c] = 0;
  for (let c = 0; c < 40; c++) if (!hands.flat().includes(c)) s.seen[c] = 1;
  s.turn = 1;
  plays.forEach((c, i) => assert.ok(s.play(i + 1, c), 'the set-up play is legal'));
  return L.viewFor(s, 'p0').advice.card;
}

test('the waiter gives the partner\'s trick its points and never trumps it', () => {
  // The partner's ace holds the trick; out of hearts, with a seven the ace of diamonds could still take.
  const a = lastToPlay([[card('2', SPADES), card('7', DIAMONDS), card('4', CLUBS)], [card('2', HEARTS), card('A', DIAMONDS), card('5', CLUBS)], [card('A', HEARTS), card('2', CLUBS), card('3', CLUBS)], [card('3', HEARTS), card('6', CLUBS), card('3', DIAMONDS)]],
    [card('2', HEARTS), card('A', HEARTS), card('3', HEARTS)]);
  assert.equal(a, card('7', DIAMONDS));
  // Following suit: the seven goes on the partner's ace, not the four.
  const b = lastToPlay([[card('7', HEARTS), card('4', HEARTS), card('5', CLUBS)], [card('3', HEARTS), card('A', DIAMONDS), card('6', CLUBS)], [card('A', HEARTS), card('2', CLUBS), card('3', CLUBS)], [card('2', HEARTS), card('6', DIAMONDS), card('3', DIAMONDS)]],
    [card('3', HEARTS), card('A', HEARTS), card('2', HEARTS)]);
  assert.equal(b, card('7', HEARTS));
});

test('the waiter takes a rich trick when playing last, and keeps the ace of trumps while a small one does it', () => {
  // Fourteen points lie there and the ace of hearts takes them.
  const a = lastToPlay([[card('A', HEARTS), card('4', HEARTS), card('5', CLUBS)], [card('7', HEARTS), card('A', DIAMONDS), card('6', CLUBS)], [card('2', HEARTS), card('2', CLUBS), card('3', CLUBS)], [card('K', HEARTS), card('6', DIAMONDS), card('3', DIAMONDS)]],
    [card('7', HEARTS), card('2', HEARTS), card('K', HEARTS)]);
  assert.equal(a, card('A', HEARTS));
  // Out of hearts with the ace and the three of trumps: the three cuts the ace of hearts, the ace stays.
  const b = lastToPlay([[card('A', SPADES), card('3', SPADES), card('5', CLUBS)], [card('A', HEARTS), card('A', DIAMONDS), card('6', CLUBS)], [card('2', HEARTS), card('2', CLUBS), card('3', CLUBS)], [card('3', HEARTS), card('6', DIAMONDS), card('3', DIAMONDS)]],
    [card('A', HEARTS), card('2', HEARTS), card('3', HEARTS)]);
  assert.equal(b, card('3', SPADES));
});

test('the waiter does not lead a seven into an ace that is still out', () => {
  const s = table([[card('7', HEARTS), card('2', CLUBS), card('3', DIAMONDS)], [card('A', HEARTS), card('4', CLUBS), card('5', DIAMONDS)], [card('2', HEARTS), card('5', CLUBS), card('6', DIAMONDS)], [card('3', HEARTS), card('6', CLUBS), card('2', DIAMONDS)]]);
  for (let c = 0; c < 40; c++) s.seen[c] = s.seats.some(x => x.hand.includes(c)) ? 0 : 1;
  assert.notEqual(L.viewFor(s, 'p0').advice.card, card('7', HEARTS));
});

test('at every level the regulars keep to the plain rules of the table', () => {
  // Four computer seats; each play is checked against what that seat could see when it played.
  const boss = (c, hand, seen) => { for (let x = c + 1; x <= L.suitOf(c) * 10 + 9; x++) if (!seen[x] && !hand.includes(x)) return false; return true; };
  const faults = [];
  let plays = 0;
  for (const level of Object.keys(L.config.levels)) for (let seed = 1; seed <= 12; seed++) {
    const ctx = { tick: 0, random: rng(seed * 13) }, s = L.setup(ctx, ['you'], { rules: { level } });
    Object.assign(s.seats[0], { kind: 'bot', temper: 'reckless' });
    for (let guard = 0; guard < 4000 && s.phase === 'playing'; guard++) {
      ctx.tick = s.tick + 1;
      const seat = s.turn, hand = seat >= 0 ? s.seats[seat].hand.slice() : [], trick = s.trick.map(p => ({ ...p })), seen = s.seen.slice(), trump = s.trump;
      L.applyAction(s, null, { type: 'tick' }, ctx);
      const c = seat >= 0 ? hand.find(x => !s.seats[seat].hand.includes(x)) : undefined;
      if (c === undefined) continue;
      plays++;
      const legal = L.legalCards(hand, trick), pts = x => L.pointsOf(x), where = `${level}/${seed}: seat ${seat} played ${c} from ${hand} on ${trick.map(p => p.card)}`;
      // The turned-up trump in the partner's hand covers a seven of trumps.
      const mates = s.dealer === ((seat + 2) & 3) && !seen[s.trumpCard] ? hand.concat(s.trumpCard) : hand;
      const bare = x => pts(x) >= 10 && !boss(x, mates, seen);
      if (!trick.length) { if (bare(c) && legal.some(x => !bare(x))) faults.push('led a seven into the ace. ' + where); continue; }
      if (trick.length < 3) continue;
      const lead = L.suitOf(trick[0].card), w = L.winningPlay(trick, trump), top = trick[w].card, ours = L.teamOf(trick[w].seat) === L.teamOf(seat);
      const follows = L.suitOf(legal[0]) === lead;
      const winners = follows ? (L.suitOf(top) === lead || lead === trump ? legal.filter(x => L.beats(x, top, trump)) : []) : legal.filter(x => L.suitOf(x) === trump && lead !== trump && L.beats(x, top, trump));
      const pot = trick.reduce((n, p) => n + pts(p.card), 0);
      if (ours && !follows && L.suitOf(c) === trump && legal.some(x => L.suitOf(x) !== trump)) faults.push('trumped the partner\'s trick. ' + where);
      if (ours && !follows && pts(c) < 10 && legal.some(x => L.suitOf(x) !== trump && bare(x))) faults.push('kept a seven the ace can take off the partner\'s trick. ' + where);
      if (!ours && !winners.length && pts(c) >= 10 && legal.some(x => pts(x) < 10)) faults.push('gave ten points away. ' + where);
      if (!ours && winners.length && !winners.includes(c) && pot >= 10) faults.push('let a rich trick go. ' + where);
      if (!ours && winners.includes(c) && c === trump * 10 + 9 && winners.some(x => L.suitOf(x) === trump && x < c)) faults.push('spent the ace of trumps for nothing. ' + where);
    }
  }
  assert.ok(plays > 1000, 'the tables were played');
  assert.deepEqual(faults, []);
});

test('both languages have the same keys and the same blanks to fill', () => {
  const keys = Object.keys(TABLES.pt).sort();
  assert.deepEqual(Object.keys(TABLES.en).sort(), keys);
  const blanks = x => (x.match(/\{\w+\}/g) || []).sort().join();
  for (const k of keys) { assert.equal(blanks(TABLES.en[k]), blanks(TABLES.pt[k]), k); assert.ok(TABLES.pt[k].trim() && TABLES.en[k].trim(), k); }
});

console.log(`${passed} passed`);
