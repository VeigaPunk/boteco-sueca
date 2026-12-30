// The lobby protocol: a host and guests over in-memory channels, with a clock the test turns. Run: node tests/room.mjs
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import { createHost, createGuest, channelPair, parseRoomCode, cleanAction, cleanSettings, sanitizeView, tablePlan, MAX_HUMANS, LIMITS } from '../src/room.js';
const rng = seed => () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
let t = 0, n = 0; const now = () => t;
const host = createHost({ L, hostName: 'Ana', settings: { goal: 4, partner: 0 }, now, random: rng(3) });
const sent = [];
function join(name, resume) {
  const [a, b] = channelPair();
  const spy = { send: x => { sent.push([name, x]); a.send(x); }, close: a.close };
  const port = host.attach(spy); a.onText = port.receive; a.onClose = port.drop;
  const g = createGuest({ channel: b, name, resume, now }); b.onText = x => g.receive(x); b.onClose = () => g.dropped();
  g.start(); return { g, wire: b };
}
const ok = (name, c) => { assert.ok(c, name); n++; console.log('ok  ' + name); };
const bia = join('Bia'), caio = join('Caio'); await flush();
ok('two guests sit in the lobby', bia.g.status === 'lobby' && host.lobby().players.length === 3);
ok('the lobby shows the pairs before the deal: the host with the first guest', (() => {
  const tb = bia.g.lobby.table; return tb.length === 4 && tb[0].name === 'Ana' && tb[2].name === 'Bia' && tb[2].you && tb.filter(x => x.bot).length === 1;
})());
host.deal(); await flush();
ok('the table is dealt: three people and one computer player', bia.g.status === 'table' && bia.g.view.seats.length === 4 && bia.g.view.seats.filter(s => s.kind === 'bot').length === 1);
ok('partners sit across: Ana with Bia, Caio with the house', bia.g.view.seats[0].name === 'Ana' && bia.g.view.seats[2].name === 'Bia' && bia.g.view.you === 2 && caio.g.view.you === 1);
let left = false, back = null, leaks = 0, acted = 0;
for (let k = 0; k < 40000 && host.state.phase !== 'over'; k++) {
  t += 100; host.pump(); await flush();
  host.act({ type: 'auto' }); if (host.state.phase === 'handover') host.act({ type: 'continue' });
  for (const p of [bia, back || caio]) {
    p.g.pulse(); const v = p.g.view;
    if (!v || p.g.status !== 'table') continue;
    if (v.phase === 'handover' && !v.ready) p.g.act({ type: 'continue' });
    v.seats.forEach((s, i) => { if (i !== v.you && s.hand) leaks++; });
    if (v.advice) { if (p.g.act(v.advice)) acted++; }
  }
  await flush();
  if (!left && host.state.round === 2 && host.state.phase === 'playing') { left = true; caio.wire.close(); await flush(); ok('a guest who drops is played by the house', host.state.seats[1].connected === false); }
  if (left && !back && host.state.round === 3) { back = join('Caio', caio.g.secret); await flush(); ok('and gets the same seat back', back.g.view.you === 1 && host.state.seats[1].connected); }
}
ok(`the match is played out over the wire (${acted} guest moves)`, host.state.phase === 'over' && acted > 15);
ok('everyone sees the same winning pair', bia.g.view.winner === host.state.winner && (back || caio).g.view.winner === host.state.winner);
ok('partners share the result', bia.g.view.result === (host.state.winner === 0 ? 'win' : 'loss') && (back || caio).g.view.result === (host.state.winner === 1 ? 'win' : 'loss'));
ok('no hidden hand was ever sent', leaks === 0 && sent.every(([, x]) => { const m = JSON.parse(x); return m.t !== 'view' || m.view.seats.every((s, i) => i === m.view.you || s.hand === null); }));
ok('actions are rebuilt from scratch', cleanAction({ type: 'play', card: 99 }) === null && cleanAction({ type: 'play', card: '3' }) === null && cleanAction({ type: 'tick' }) === null && JSON.stringify(cleanAction({ type: 'play', card: 7, player: 'p0' })) === '{"type":"play","card":7}' && JSON.stringify(cleanAction({ type: 'auto', player: 'p0' })) === '{"type":"auto"}');
ok('a hostile view is refused or cleaned', sanitizeView({}) === null && sanitizeView({ phase: 'playing', seats: [{}, {}, {}] }) === null && (() => {
  const v = sanitizeView({ phase: 'playing', seats: [{ name: { toString: 1 } }, {}, {}, {}], trick: [{ seat: 9, card: 1 }, { seat: 1, card: 'x' }, { seat: 2, card: 39 }], trump: 44, pts: 'lots', events: [{ kind: 'end', how: '<b>' }, { kind: 'boom' }] });
  return v && v.trick.length === 1 && v.trick[0].card === 39 && (v.trump >= 0 && v.trump <= 3) && v.pts === null && typeof v.seats[0].name === 'string' && v.events.every(e => e.kind !== 'boom' && e.how === undefined);
})());
ok('codes are read from a bare code, a link and a pasted invitation', ['k7mp-2q', 'botecosueca://join?room=K7MP2Q', 'Vem jogar! Código da sala: K7MP2Q'].every(x => parseRoomCode(x).code === 'K7MP2Q') && parseRoomCode('hello').error === 'format');
ok('four chairs, never more: the fifth person waits', MAX_HUMANS === 4 && tablePlan([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }, { name: 'E' }], cleanSettings({})).map(x => x.name).join() === 'A,B,C,D');
ok('swapping pairs changes who sits across from the host', [0, 1, 2].map(p => tablePlan([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], cleanSettings({ partner: p }))[2].name).join() === 'B,C,D');
ok('table settings from outside are cleaned', (() => { const s = cleanSettings({ partner: 9, goal: 3, cast: 'x', level: 7 }); return s.partner === 1 && s.goal === 4 && s.cast.length === 3 && s.level === 'boteco'; })());

// Close reasons: only an explicit host close is 'host-closed'; drops and silence are 'host-left'.
function guestOn(h, clock, name, resume) {
  const [a, b] = channelPair();
  const port = h.attach(a); a.onText = port.receive; a.onClose = port.drop;
  const g = createGuest({ channel: b, name, resume, now: clock }); b.onText = x => g.receive(x); b.onClose = () => g.dropped();
  g.start(); return { g, wire: b };
}
{
  let clockMs = 0; const clock = () => clockMs;
  const h1 = createHost({ L, hostName: 'Ana', settings: {}, now: clock, random: rng(31) });
  const dropped = guestOn(h1, clock, 'Bia'), silent = guestOn(h1, clock, 'Caio'); await flush();
  dropped.g.dropped(); await flush();
  clockMs += LIMITS.silenceMs + 1; silent.g.pulse(); await flush();
  ok('a dropped link and silence are both host-left, not an explicit close', dropped.g.reason === 'host-left' && silent.g.reason === 'host-left' && dropped.g.status === 'closed' && silent.g.status === 'closed');
  const joining = createGuest({ channel: { send() {}, close() {} }, name: 'Davi', now: clock });
  joining.dropped();
  ok('a drop before sitting is lost', joining.reason === 'lost');

  const h2 = createHost({ L, hostName: 'Ana', settings: {}, now: clock, random: rng(32) });
  const closed = guestOn(h2, clock, 'Bia'); await flush();
  h2.close(); await flush();
  ok('an explicit host close is host-closed', closed.g.status === 'closed' && closed.g.reason === 'host-closed');
}
{
  let clockMs = 0; const clock = () => clockMs;
  const h = createHost({ L, hostName: 'Ana', settings: {}, now: clock, random: rng(33) });
  const gs = ['Bia', 'Caio', 'Davi'].map(name => guestOn(h, clock, name)); await flush();
  h.deal(); await flush();
  const seat = gs[2].g.view.you, secret = gs[2].g.secret;
  gs[2].wire.close(); gs[2].g.dropped(); await flush();
  ok('a full four-person table keeps a dropped player’s seat for the house', gs[2].g.reason === 'host-left' && h.lobby().players.length === MAX_HUMANS && !h.state.seats.some(s => s.kind === 'human' && s.id === gs[2].g.id && s.connected));
  const again = guestOn(h, clock, 'Davi', secret); await flush();
  ok('rejoining a full table with the resume secret takes the same seat', again.g.status === 'table' && again.g.view.you === seat && again.g.secret === secret);
}
{
  let clockMs = 0; const clock = () => clockMs;
  const h = createHost({ L, hostName: 'Ana', settings: {}, now: clock, random: rng(34) });
  let closed = false;
  const raw = h.attach({ send() {}, close() { closed = true; } });
  const ping = JSON.stringify({ v: 1, t: 'ping' });
  const normal = guestOn(h, clock, 'Bia'); await flush();
  for (let i = 0; i < 5; i++) {
    clockMs += 8000;
    raw.receive(ping); h.pump(); normal.g.pulse(); await flush();
    if (i === 0) ok('an unauthenticated port is still inside its grace period at 8 s', !closed);
  }
  ok('an unauthenticated port that keeps sending non-hello messages is dropped after silenceMs', closed);
  ok('a normal guest that said hello is never dropped by the unauthenticated timeout', normal.g.status === 'lobby' && normal.g.reason !== 'host-left');
}
console.log(`${n} passed`);
