// Boteco Sueca room protocol (after Bluff Harbour's and Boteco Presidente's): a host-authoritative lobby over an abstract string channel.
// No DOM and no transport in here, so the same code runs in the browser (over PeerJS, see net.js) and in Node
// (over in-memory channels, see tests/room.mjs).
//
// The host owns the full logic.js state, derives its 10 Hz ticks from elapsed time, applies every action and sends
// each guest only viewFor(state, thatGuestsId). Everything a guest sends is untrusted; everything a host sends is
// untrusted for the guest. Messages are JSON strings with `v` (protocol version) and `t` (type).
//
// A channel is `{ send(text), close() }`. The transport feeds a host connection through the port returned by
// `host.attach(channel)` (`port.receive(text)`, `port.drop()`), and a guest through `guest.receive(text)` and
// `guest.dropped()`.

import { cleanRules, cleanCast, seatOrder, config } from '../logic.js';

export const PROTOCOL = 1;
export const MAX_HUMANS = config.seats;
export const NAME_MAX = 16;
export const TICK_MS = 100;
export const LIMITS = {
  guestBytes: 2048,      // largest message a host accepts from a guest
  hostBytes: 65536,      // largest message a guest accepts from a host
  burst: 20,             // per-connection token bucket: burst size ...
  perSecond: 10,         // ... and refill rate (messages per second)
  strikes: 200,          // rate-limited messages before the host drops the connection
  silenceMs: 10000,      // no message for this long: the other side is gone
  pingMs: 2000,          // keep-alive interval when nothing else was sent
  viewEveryMs: 1000,     // a guest gets its view at least this often (for the turn clock)
  maxCatchUp: 600,       // ticks applied per pump at most; a longer stall catches up over several pumps
};

const GUEST_TYPES = new Set(['hello', 'name', 'act', 'ping', 'bye']);
const GUEST_ACTIONS = new Set(['play', 'auto', 'continue']);
const HOST_TYPES = new Set(['welcome', 'lobby', 'view', 'refuse', 'closed', 'nack', 'ping']);
const REFUSALS = new Set(['full', 'version', 'replaced', 'closed']);

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const isInt = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
const str = (x, max) => (typeof x === 'string' && x.length <= max ? x : null);

// Display names are attacker-controlled text: control characters go, the rest is kept as given (the DOM only
// ever receives names as text nodes). Same trim-then-16 rule as logic.js setup(), so lobby and table agree.
export function cleanName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').trim().slice(0, NAME_MAX).trim();
  return s || fallback;
}

// The host's table: which regulars fill the empty chairs (in that order), who of the other three is the host's partner,
// and the house rules.
export function cleanSettings(s, base) {
  const o = isObj(s) ? s : {}, b = isObj(base) ? base : {};
  return {
    cast: cleanCast(Array.isArray(o.cast) ? o.cast : b.cast),
    partner: isInt(o.partner, 0, 2) ? o.partner : isInt(b.partner, 0, 2) ? b.partner : 1,
    ...cleanRules(o, b.goal ? b : undefined),
  };
}

// The four chairs for these people (the first one hosts): names in seat order, the computer filling the rest.
export function tablePlan(people, settings) {
  const others = people.slice(1, MAX_HUMANS).map(p => ({ name: p.name, bot: false, you: !!p.you, host: false }));
  for (let i = 0; others.length < 3; i++) others.push({ name: config.botRoster[settings.cast[i]].name, bot: true, you: false, host: false });
  const order = seatOrder(settings.partner), first = people[0];
  return [{ name: first.name, bot: false, you: !!first.you, host: true }, others[order[0]], others[order[1]], others[order[2]]];
}

// Room codes: six characters from an alphabet without look-alikes (no 0/O, 1/I/L). net.js generates them; people
// type them, so parseRoomCode() accepts a bare code in any case with spaces or dashes, or any text carrying
// `room=CODE` (a page link, the app's own join link, a whole share message).
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
// Returns { code } or { error }: 'empty' (nothing typed), 'link' (a link without a room code) or 'format'.
export function parseRoomCode(input) {
  const text = String(input ?? '').trim();
  if (!text) return { error: 'empty' };
  // A whole pasted invitation ("... room: K7MP2Q", "... sala: K7MP2Q").
  const said = /(?:room|sala|code|c[oó]digo)\s*:\s*([A-Z2-9]{6})\b/i.exec(text);
  if (said && CODE_RE.test(said[1].toUpperCase())) return { code: said[1].toUpperCase() };
  const m = /(?:^|[?&#\s])room=([^&#\s]*)/i.exec(text);
  let raw = text;
  if (m) { try { raw = decodeURIComponent(m[1]); } catch { raw = m[1]; } }
  else if (/^[a-z][a-z0-9+.-]*:|[/?=]/i.test(text)) return { error: 'link' };
  const code = raw.toUpperCase().replace(/[\s-]+/g, '');
  return CODE_RE.test(code) ? { code } : { error: 'format' };
}

export function parseMessage(text, maxBytes) {
  if (typeof text !== 'string' || text.length > maxBytes) return null;
  let m;
  try { m = JSON.parse(text); } catch { return null; }
  return isObj(m) && typeof m.t === 'string' ? m : null;
}

// Only the three player actions, rebuilt from scratch: extra fields (a spoofed `player`, `playerId`, ...) never pass.
export function cleanAction(a) {
  if (!isObj(a) || !GUEST_ACTIONS.has(a.type)) return null;
  if (a.type !== 'play') return { type: a.type };
  return isInt(a.card, 0, 39) ? { type: 'play', card: a.card } : null;
}

function defaultToken() {
  const b = new Uint8Array(18);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- host

export function createHost({ L, hostName, settings, now, random, token = defaultToken }) {
  const ctx = { tick: 0, now: 0, random };
  let state = null, mode = 'lobby', deals = 0, dealAt = 0, nextId = 1, closed = false;
  let opts = cleanSettings(settings);
  const self = { id: 'p0', name: cleanName(hostName, 'Host'), host: true, secret: null, port: null, connected: true };
  const members = [self];
  const ports = new Set();
  const host = { onChange: null, stats: { accepted: 0, refused: 0, dropped: 0 } };

  const seated = m => !!state && mode === 'table' && state.seats.some(s => s.kind === 'human' && s.id === m.id);
  const visible = m => m.connected || seated(m);
  const changed = () => { if (host.onChange) host.onChange(); };
  const msg = (t, body) => JSON.stringify(Object.assign({ v: PROTOCOL, t }, body));

  function lobbyFor(m) {
    const here = members.filter(x => x.connected).slice(0, MAX_HUMANS);
    return {
      mode, deal: deals, settings: { ...opts, cast: opts.cast.slice() }, max: MAX_HUMANS,
      players: members.filter(visible).map(x => ({ name: x.name, host: x.host, connected: x.connected, seated: seated(x), you: x === m })),
      // The chairs the next deal would give: seats 0 and 2 against seats 1 and 3.
      table: tablePlan(here.map(x => ({ name: x.name, you: x === m })), opts),
    };
  }

  function sendTo(port, text) { port.lastSent = now(); try { port.channel.send(text); } catch { /* the drop handler cleans up */ } }

  function broadcast(force) {
    const t = now();
    for (const port of ports) {
      const m = port.member;
      if (!m) continue;
      const lobby = msg('lobby', lobbyFor(m));
      if (lobby !== port.lastLobby) { port.lastLobby = lobby; sendTo(port, lobby); }
      if (mode === 'table' && state) {
        const v = L.viewFor(state, m.id, ctx);
        const key = deals + ':' + JSON.stringify({ ...v, tick: 0 });
        if (force || key !== port.lastView || t - port.lastViewAt >= LIMITS.viewEveryMs) {
          port.lastView = key; port.lastViewAt = t;
          sendTo(port, msg('view', { deal: deals, view: v }));
        }
      }
    }
  }

  function membership(m, connected) {
    if (!seated(m)) return;
    const a = { type: 'membership', player: m.id, connected };
    ctx.tick = state.tick; ctx.now = ctx.tick * TICK_MS;
    if (L.validateAction(state, null, a, ctx)) state = L.applyAction(state, null, a, ctx);
  }

  function refuse(port, reason) {
    sendTo(port, msg('refuse', { reason }));
    port.dead = true; ports.delete(port);
    try { port.channel.close(); } catch { /* already closed */ }
  }

  function hello(port, m) {
    const resume = str(m.resume, 64);
    let member = resume ? members.find(x => !x.host && x.secret === resume) : null;
    if (member) {
      if (member.port && member.port !== port) { const old = member.port; member.port = null; old.member = null; refuse(old, 'replaced'); }
      if (m.name !== undefined) member.name = cleanName(m.name, member.name);
    } else {
      if (members.filter(visible).length >= MAX_HUMANS) { refuse(port, 'full'); return; }
      const id = 'p' + nextId++;
      member = { id, name: cleanName(m.name, 'Player ' + (members.length + 1)), host: false, secret: token(), port: null, connected: false };
      members.push(member);
    }
    member.port = port; member.connected = true; port.member = member;
    membership(member, true);
    sendTo(port, msg('welcome', { id: member.id, secret: member.secret, deal: deals }));
    broadcast(true); changed();
  }

  function act(member, raw, port) {
    const a = cleanAction(raw);
    if (!a || mode !== 'table' || !state) { host.stats.refused++; if (port) sendTo(port, msg('nack', { reason: a ? 'no-table' : 'bad-action' })); return false; }
    pump(false);
    ctx.tick = state.tick; ctx.now = ctx.tick * TICK_MS;
    if (!L.validateAction(state, member.id, a, ctx)) { host.stats.refused++; if (port) sendTo(port, msg('nack', { reason: 'refused' })); return false; }
    state = L.applyAction(state, member.id, a, ctx);
    host.stats.accepted++;
    broadcast(); changed();
    return true;
  }

  function receive(port, text) {
    if (port.dead || closed) return;
    port.lastHeard = now();
    // Token bucket: refill, then spend one token per message; a flood is ignored and finally disconnected.
    const t = port.lastHeard;
    port.tokens = Math.min(LIMITS.burst, port.tokens + ((t - port.refillAt) / 1000) * LIMITS.perSecond); port.refillAt = t;
    if (port.tokens < 1) { host.stats.dropped++; if (++port.strikes > LIMITS.strikes) drop(port); return; }
    port.tokens -= 1;
    const m = parseMessage(text, LIMITS.guestBytes);
    if (!m) { host.stats.dropped++; return; }
    if (m.v !== PROTOCOL) { refuse(port, 'version'); return; }
    if (!GUEST_TYPES.has(m.t)) { host.stats.dropped++; return; }
    if (m.t === 'hello') { if (!port.member) hello(port, m); return; }
    const member = port.member;
    if (!member) { host.stats.dropped++; return; }
    if (m.t === 'bye') { drop(port); return; }
    if (m.t === 'name') { const n = cleanName(m.name, member.name); if (n !== member.name) { member.name = n; broadcast(); changed(); } return; }
    if (m.t === 'act') act(member, m.a, port);
  }

  function drop(port) {
    if (port.dead) return;
    port.dead = true; ports.delete(port);
    try { port.channel.close(); } catch { /* already closed */ }
    const m = port.member;
    if (m && m.port === port) {
      m.port = null; m.connected = false;
      membership(m, false);
      broadcast(); changed();
    }
  }

  // Advances the table to the tick the clock says it should be at, keeps connections alive, sends what changed.
  function pump(send = true) {
    if (closed) return;
    const t = now();
    for (const port of [...ports]) {
      // A connection that never said hello is dropped after silenceMs from attach, even if it keeps talking.
      if (t - port.lastHeard > LIMITS.silenceMs || (!port.member && t - port.createdAt > LIMITS.silenceMs)) drop(port);
      else if (t - port.lastSent > LIMITS.pingMs) sendTo(port, msg('ping', {}));
    }
    let n = 0;
    if (mode === 'table' && state) {
      const target = Math.floor((t - dealAt) / TICK_MS);
      while (state.tick < target && n < LIMITS.maxCatchUp && state.phase !== 'over') {
        ctx.tick = state.tick + 1; ctx.now = ctx.tick * TICK_MS;
        state = L.applyAction(state, null, { type: 'tick' }, ctx);
        n++;
      }
    }
    if (send) { broadcast(); if (n) changed(); }
    return n;
  }

  // defineProperties, not Object.assign: the getters must stay live.
  Object.defineProperties(host, Object.getOwnPropertyDescriptors({
    get id() { return self.id; },
    get mode() { return mode; },
    get deals() { return deals; },
    get state() { return state; },
    get settings() { return { ...opts, cast: opts.cast.slice() }; },
    get closed() { return closed; },
    attach(channel) {
      const t = now();
      const port = { channel, member: null, dead: closed, tokens: LIMITS.burst, refillAt: t, strikes: 0, createdAt: t, lastHeard: t, lastSent: t, lastLobby: '', lastView: '', lastViewAt: 0 };
      if (closed) { try { channel.send(msg('refuse', { reason: 'closed' })); channel.close(); } catch { /* ignore */ } }
      else ports.add(port);
      return { receive: text => receive(port, text), drop: () => drop(port) };
    },
    pump,
    act: a => act(self, a, null),
    lobby: () => lobbyFor(self),
    view: () => (mode === 'table' && state ? L.viewFor(state, self.id, ctx) : null),
    tickNow: () => (state ? state.tick + Math.min(0.999, Math.max(0, (now() - dealAt) / TICK_MS - state.tick)) : 0),
    setName(n) { self.name = cleanName(n, self.name); broadcast(); changed(); },
    setSettings(s) { opts = cleanSettings(s, opts); broadcast(); changed(); },
    // Deals a fresh table to the first four people connected; the regulars the host chose take the empty chairs.
    // Allowed from the lobby or once the table is over.
    deal() {
      if (closed || (mode === 'table' && state && state.phase !== 'over')) return false;
      const people = members.filter(m => m.connected).slice(0, MAX_HUMANS);
      const names = {};
      for (const m of people) names[m.id] = m.name;
      ctx.tick = 0; ctx.now = 0;
      state = L.setup(ctx, people.map(m => m.id), { cast: opts.cast, partner: opts.partner, rules: opts, names });
      dealAt = now(); deals++; mode = 'table';
      broadcast(true); changed();
      return true;
    },
    toLobby() {
      if (closed || mode !== 'table' || (state && state.phase !== 'over')) return false;
      mode = 'lobby'; state = null;
      broadcast(true); changed();
      return true;
    },
    close() {
      if (closed) return;
      for (const port of [...ports]) { sendTo(port, msg('closed', {})); port.dead = true; try { port.channel.close(); } catch { /* ignore */ } }
      ports.clear(); closed = true; changed();
    },
  }));
  return host;
}

// ---------------------------------------------------------------- guest: sanitising what the host sends

const PHASES = new Set(['playing', 'handover', 'over']);
const KINDS = new Set(['human', 'bot']);
const TEMPERS = new Set(Object.keys(config.temperaments));
const HAND_KINDS = new Set(['jogo', 'capote', 'bandeira', 'tie']);
const EVENT_KINDS = new Set(['hand', 'turn', 'play', 'trick', 'clear', 'timeout', 'end', 'over']);
const EVENT_INTS = ['round', 'seat', 'card', 'count', 'team'];
const BIG = 1e9;
const N = config.seats;
const seatIdx = x => (isInt(x, 0, N - 1) ? x : null);
const cardsOf = (a, max) => (Array.isArray(a) ? [...new Set(a.slice(0, max).filter(x => isInt(x, 0, 39)))] : []);
const pair = (a, lo, hi) => (Array.isArray(a) && a.length === 2 && isInt(a[0], lo, hi) && isInt(a[1], lo, hi) ? [a[0], a[1]] : null);
const playsOf = a => (Array.isArray(a) ? a.slice(0, N) : []).filter(p => isObj(p) && isInt(p.card, 0, 39) && seatIdx(p.seat) !== null).map(p => ({ seat: p.seat, card: p.card }));
const handResult = h => (isObj(h) && pair(h.pts, 0, 120) && HAND_KINDS.has(h.kind) ? {
  round: isInt(h.round, 0, BIG) ? h.round : 0, pts: pair(h.pts, 0, 120), tricks: pair(h.tricks, 0, 10) || [0, 0],
  team: isInt(h.team, 0, 1) ? h.team : -1, award: isInt(h.award, 0, 99) ? h.award : 0, kind: h.kind,
} : null);

// Rebuilds a view field by field with checked types; anything unexpected is dropped. Returns null when the
// message cannot be a view at all. Names stay plain strings (capped) for text-node rendering.
export function sanitizeView(v) {
  if (!isObj(v) || !Array.isArray(v.seats) || v.seats.length !== N || !PHASES.has(v.phase)) return null;
  const r = isObj(v.rules) ? v.rules : {};
  const rules = {
    ...cleanRules(r),
    turnTimeoutTicks: isInt(r.turnTimeoutTicks, 1, 100000) ? r.turnTimeoutTicks : 300,
    tickRate: isInt(r.tickRate, 1, 60) ? r.tickRate : 10,
  };
  const seats = v.seats.map((s, i) => {
    const o = isObj(s) ? s : {};
    return {
      id: str(o.id, 40) ?? 'seat-' + i,
      name: typeof o.name === 'string' ? o.name.slice(0, 32) : '?',
      kind: KINDS.has(o.kind) ? o.kind : 'bot',
      temper: TEMPERS.has(o.temper) ? o.temper : null,
      connected: o.connected !== false, count: isInt(o.count, 0, 10) ? o.count : 0,
      hand: Array.isArray(o.hand) ? cardsOf(o.hand, 10) : null,
    };
  });
  const players = {};
  for (const s of seats) if (s.kind === 'human') players[s.id] = { connected: s.connected };
  const lastTrick = isObj(v.lastTrick) && playsOf(v.lastTrick.plays).length === N
    ? { plays: playsOf(v.lastTrick.plays), winner: seatIdx(v.lastTrick.winner) ?? 0, points: isInt(v.lastTrick.points, 0, 120) ? v.lastTrick.points : 0 } : null;
  const advice = isObj(v.advice) && isInt(v.advice.card, 0, 39) ? { type: 'play', card: v.advice.card } : null;
  const events = (Array.isArray(v.events) ? v.events.slice(-60) : []).filter(e => isObj(e) && isInt(e.id, 0, BIG) && EVENT_KINDS.has(e.kind)).map(e => {
    const o = { id: e.id, kind: e.kind, tick: isInt(e.tick, 0, BIG) ? e.tick : 0 };
    for (const k of EVENT_INTS) if (isInt(e[k], -1, 200)) o[k] = e[k];
    if (typeof e.cut === 'boolean') o.cut = e.cut;
    if (HAND_KINDS.has(e.how)) o.how = e.how;
    return o;
  });
  return {
    selfId: str(v.selfId, 40), you: isInt(v.you, -1, N - 1) ? v.you : -1,
    phase: v.phase, round: isInt(v.round, 0, BIG) ? v.round : 0, tick: isInt(v.tick, 0, BIG) ? v.tick : 0,
    result: v.result === 'win' || v.result === 'loss' ? v.result : null,
    rules, seats, turn: isInt(v.turn, -1, N - 1) ? v.turn : -1, dealer: seatIdx(v.dealer) ?? 0,
    trump: isInt(v.trump, 0, 3) ? v.trump : 0, trumpCard: isInt(v.trumpCard, 0, 39) ? v.trumpCard : 0, trumpHeld: v.trumpHeld === true,
    trick: playsOf(v.trick), clearing: v.clearing === true, taker: isInt(v.taker, -1, N - 1) ? v.taker : -1, lastTrick,
    pts: pair(v.pts, 0, 120), tricks: pair(v.tricks, 0, 10) || [0, 0], games: pair(v.games, 0, 99) || [0, 0], carry: isInt(v.carry, 0, 99) ? v.carry : 0,
    last: handResult(v.last), log: (Array.isArray(v.log) ? v.log.slice(-24) : []).map(handResult).filter(Boolean),
    legal: Array.isArray(v.legal) ? cardsOf(v.legal, 10) : null,
    turnEndsAt: isInt(v.turnEndsAt, 0, BIG) ? v.turnEndsAt : 0, handoverEndsAt: isInt(v.handoverEndsAt, 0, BIG) ? v.handoverEndsAt : 0,
    winner: isInt(v.winner, 0, 1) ? v.winner : null, ready: v.ready === true, advice, players, events,
  };
}

export function sanitizeLobby(l) {
  if (!isObj(l) || !Array.isArray(l.players)) return null;
  return {
    mode: l.mode === 'table' ? 'table' : 'lobby',
    deal: isInt(l.deal, 0, BIG) ? l.deal : 0,
    settings: cleanSettings(l.settings),
    max: MAX_HUMANS,
    players: l.players.slice(0, MAX_HUMANS + 2).filter(isObj).map(p => ({
      name: typeof p.name === 'string' ? p.name.slice(0, 32) : '?',
      host: p.host === true, connected: p.connected !== false, seated: p.seated === true, you: p.you === true,
    })),
    table: (Array.isArray(l.table) && l.table.length === MAX_HUMANS ? l.table : []).filter(isObj).map(p => ({
      name: typeof p.name === 'string' ? p.name.slice(0, 32) : '?', bot: p.bot === true, you: p.you === true, host: p.host === true,
    })),
  };
}

// ---------------------------------------------------------------- guest

export function createGuest({ channel, name, resume, now }) {
  const guest = {
    onChange: null,
    status: 'joining',      // joining | lobby | table | refused | closed
    reason: null,           // refuse reason, or 'host-closed' / 'host-left' / 'lost' once closed
    id: null, secret: null, lobby: null, view: null, deal: 0, viewAt: 0, nack: null,
  };
  let lastHeard = now(), lastSent = now();
  const out = (t, body) => { if (guest.status === 'refused' || guest.status === 'closed') return; lastSent = now(); try { channel.send(JSON.stringify(Object.assign({ v: PROTOCOL, t }, body))); } catch { /* drop handler */ } };
  const changed = () => { if (guest.onChange) guest.onChange(); };
  const end = (status, reason) => {
    if (guest.status === 'refused' || guest.status === 'closed') return;
    guest.status = status; guest.reason = reason;
    try { channel.close(); } catch { /* ignore */ }
    changed();
  };
  const placed = () => { if (guest.status === 'refused' || guest.status === 'closed' || !guest.id) return; guest.status = guest.lobby?.mode === 'table' && guest.view ? 'table' : 'lobby'; };

  Object.assign(guest, {
    start() { out('hello', { name: cleanName(name, ''), resume: resume || undefined }); },
    receive(text) {
      if (guest.status === 'refused' || guest.status === 'closed') return;
      lastHeard = now();
      const m = parseMessage(text, LIMITS.hostBytes);
      if (!m || m.v !== PROTOCOL || !HOST_TYPES.has(m.t)) return;
      switch (m.t) {
        case 'welcome': {
          const id = str(m.id, 40), secret = str(m.secret, 64);
          if (!id || !secret) return;
          guest.id = id; guest.secret = secret; placed(); break;
        }
        case 'lobby': {
          const l = sanitizeLobby(m);
          if (!l) return;
          guest.lobby = l;
          if (l.mode === 'lobby') guest.view = null;
          placed(); break;
        }
        case 'view': {
          const v = sanitizeView(m.view);
          if (!v || !isInt(m.deal, 1, BIG)) return;
          guest.view = v; guest.deal = m.deal; guest.viewAt = now(); placed(); break;
        }
        case 'nack': guest.nack = str(m.reason, 40); break;
        case 'refuse': end('refused', REFUSALS.has(m.reason) ? m.reason : 'closed'); return;
        case 'closed': end('closed', 'host-closed'); return;
        case 'ping': return;
      }
      changed();
    },
    dropped() { end('closed', guest.status === 'joining' ? 'lost' : 'host-left'); },
    pulse() {
      const t = now();
      if (guest.status === 'refused' || guest.status === 'closed') return;
      if (t - lastHeard > LIMITS.silenceMs) { end('closed', 'host-left'); return; }
      if (t - lastSent > LIMITS.pingMs) out('ping', {});
    },
    act(a) { const c = cleanAction(a); if (!c) return false; out('act', { a: c }); return true; },
    setName(n) { out('name', { name: cleanName(n, '') }); },
    leave() { out('bye', {}); end('closed', 'left'); },
    tickNow() { return guest.view ? guest.view.tick + Math.min(LIMITS.viewEveryMs * 2, now() - guest.viewAt) / TICK_MS : 0; },
  });
  return guest;
}

// ---------------------------------------------------------------- in-memory channel pair (tests, loopback)

// Returns [a, b]; text sent on one side is delivered to the other side's `onText` through `deliver` (default:
// a microtask, so ordering is preserved and nothing re-enters synchronously).
export function channelPair(deliver = fn => queueMicrotask(fn)) {
  const mk = () => ({ onText: null, onClose: null, open: true, peer: null });
  const a = mk(), b = mk();
  a.peer = b; b.peer = a;
  const side = s => ({
    send(text) { if (!s.open) return; const p = s.peer; deliver(() => { if (p.open && p.onText) p.onText(text); }); },
    close() { if (!s.open) return; s.open = false; const p = s.peer; deliver(() => { if (p.open) { p.open = false; if (p.onClose) p.onClose(); } }); },
    set onText(f) { s.onText = f; }, set onClose(f) { s.onClose = f; },
  });
  return [side(a), side(b)];
}
