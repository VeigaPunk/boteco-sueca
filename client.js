// Boteco Sueca client: fixed 960x540 stage, screens, the table and its input.
// One session interface drives the table: solo (rules run here from logic.js), host (rules run here, guests play over the
// network through src/room.js) or guest (views arrive from the host). The interface only ever reads a view.
import * as L from './logic.js';
import { createRenderer } from './src/render.js';
import { createAudio } from './src/audio.js';
import { SeatPlates, sideOf, make } from './src/ui.js';
import { Hand, Trick, cardName } from './src/table.js';
import { cardEl, suitSVG } from './src/cards.js';
import { createMusicPlayer } from './src/music.js';
import { createHost, createGuest, cleanName, cleanSettings, parseRoomCode, MAX_HUMANS } from './src/room.js';
import { seatSpots } from './src/layout.js';
import { lobbySupported, hostRoom, joinRoom, failureKey, inviteLink } from './src/net.js';
import { t, lang, setLang } from './src/i18n.js';

const KEY = k => `boteco-sueca.${k}`;
const SELF = 'you';
const $ = id => document.getElementById(id);
// The table repaints on every logic tick (10 Hz): write only what changed, so focus and screen readers stay put.
const setText = (el, s) => { s = String(s); if (el.textContent !== s) el.textContent = s; };
const setHidden = (el, h) => { if (el.hidden !== h) el.hidden = h; };
const setDisabled = (el, d) => { if (el.disabled !== d) el.disabled = d; };
const stage = $('stage'), canvas = $('game');
// Every frame starts with the opaque backdrop, so the canvas needs no alpha channel to blend with the page.
const g = canvas.getContext('2d', { alpha: false });

// ---------- persistence ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(KEY(k)); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(KEY(k), JSON.stringify(v)); } catch { /* private mode: play on without saving */ } },
};
// The solo table: its three regulars (rival, your partner, rival), the house rules, and one choice of this player alone.
const settings = (() => {
  const s = store.get('settings', {}) || {};
  return { ...cleanSettings(s), partner: 1, quick: s.quick === true };
})();
const saveSettings = () => store.set('settings', settings);
const record = Object.assign({ games: 0, wins: 0, flags: 0, streak: 0, bestStreak: 0 }, store.get('record', {}));

// ---------- words ----------
setLang(store.get('lang', /^pt/i.test(navigator.language || '') ? 'pt' : 'en'));
document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
for (const el of document.querySelectorAll('[data-a]')) el.setAttribute('aria-label', t(el.dataset.a));
for (const el of document.querySelectorAll('[data-p]')) el.placeholder = t(el.dataset.p);
// The rules. These strings carry markup from src/i18n.js only.
{
  const fill = (root, key, n) => { root.replaceChildren(...Array.from({ length: n }, (_, i) => { const li = document.createElement('li'); li.innerHTML = t(key + (i + 1)); return li; })); };
  fill($('intro-rules'), 'intro.', 3); fill($('how-list'), 'how.', 7);
}

// ---------- randomness for the local rules ----------
function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), seed | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const freshSeed = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0]; } catch { return (performance.now() * 1000) >>> 0; } };
const ctx = { tick: 0, now: 0, random: mulberry(freshSeed()) };

// ---------- fit: crisp letterboxed stage ----------
// The stage fits inside the safe area (display cut-outs, rounded corners). While a text field has focus and an
// on-screen keyboard shrinks the viewport (the layout viewport or only the visual one), the stage keeps its size and
// slides so the field stays in view; it settles back when the keyboard closes.
let pxScale = 1, steady = null, redraw = true; // redraw: resizing cleared the canvas
const frameEl = $('frame');
const insetProbe = document.createElement('div');
insetProbe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;'
  + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
document.body.append(insetProbe);
const typingField = () => { const a = document.activeElement; return a instanceof HTMLInputElement && a.type === 'text' && stage.contains(a) ? a : null; };
function fit() {
  const pad = getComputedStyle(insetProbe), px = v => parseFloat(v) || 0;
  const it = px(pad.paddingTop), ir = px(pad.paddingRight), ib = px(pad.paddingBottom), il = px(pad.paddingLeft);
  const W = innerWidth, H = innerHeight, vv = window.visualViewport;
  const visTop = vv ? vv.offsetTop : 0, visH = vv ? Math.min(H - visTop, vv.height) : H;
  const field = typingField();
  const keyboard = !!field && !!steady && W === steady.w && visH < steady.h * 0.85;
  if (!keyboard) steady = { w: W, h: H };
  const aw = W - il - ir, ah = steady.h - it - ib;
  const s = Math.min(aw / 960, ah / 540);
  const x = Math.round(il + (aw - 960 * s) / 2);
  let y = Math.round(it + (ah - 540 * s) / 2);
  if (keyboard) {
    const fr = field.getBoundingClientRect(), sr = stage.getBoundingClientRect(), k = s / (sr.height / 540);
    const top = (fr.top - sr.top) * k, bottom = (fr.bottom - sr.top) * k;
    if (y + top < visTop + 8 || y + bottom > visTop + visH - 8) y = Math.round(visTop + visH / 2 - (top + bottom) / 2);
  }
  frameEl.scrollTop = 0; frameEl.scrollLeft = 0;
  stage.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  Object.assign(canvas.style, { left: x + 'px', top: y + 'px', width: Math.round(960 * s) + 'px', height: Math.round(540 * s) + 'px' });
  const ps = Math.max(1, Math.min(3, s * (devicePixelRatio || 1)));
  if (ps !== pxScale || canvas.width !== Math.round(960 * ps)) { pxScale = ps; canvas.width = Math.round(960 * ps); canvas.height = Math.round(540 * ps); redraw = true; }
}
addEventListener('resize', fit);
window.visualViewport?.addEventListener('resize', fit);
window.visualViewport?.addEventListener('scroll', fit);
document.addEventListener('focusin', () => requestAnimationFrame(fit));
document.addEventListener('focusout', () => setTimeout(fit, 0));
// Focusing a field can scroll the clipped frame to reveal it; fit() places the stage instead.
frameEl.addEventListener('scroll', fit);
fit();
// A long press on a touch screen opens no menu (save image, select); text fields keep theirs.
addEventListener('contextmenu', e => { if (!(e.target instanceof HTMLInputElement) && (e.pointerType === 'touch' || matchMedia('(pointer: coarse)').matches)) e.preventDefault(); });

// ---------- modules ----------
const renderer = createRenderer(g);
const audio = createAudio();
const plates = new SeatPlates($('seats'));
const hand = new Hand($('hand'), tapCard);
const trick = new Trick($('pile'));
audio.setMuted(store.get('muted', false));
const syncMute = () => { const m = audio.isMuted(); $('mute').classList.toggle('off', m); $('mute').setAttribute('aria-label', t(m ? 'sound.off' : 'sound.on')); };
syncMute();
const ost = createMusicPlayer({ mount: $('music'), store });
ost.setMuted(audio.isMuted());
// The Android wrapper's bridge (share sheet, keep-alive for hosted rooms, native language), absent in a browser.
const app = globalThis.BotecoHost;
app?.setLanguage?.(lang);

// ---------- game state ----------
let state = null, view = null, lastEventId = 0, screen = 'title', lastClockSec = -1;
let sel = null, adviceShown = null, dealing = false, refusal = '';
// How often you chose what the waiter would have, for the result screen.
let tally = { moves: 0, same: 0 };
// A guest's own move between sending it and the host's view showing it: the controls wait.
let pending = 0;
let introDone = store.get('intro', 0) >= 1, introOpen = false;
let panelAt = 0; // when the hand's result may cover the table
// The last trick is gathered in before the hand's result covers the table. After the last hand of a match that panel
// stays for FINAL_MS, its button counting down, and then gives way to the result screen; `finalAt` is when (0: not
// counting, either not there yet or the player touched the panel to keep reading).
const PANEL_MS = 900, FINAL_MS = 4500;
let finalAt = 0;
const timers = new Set();
const later = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
const dropTimers = () => { for (const id of timers) clearTimeout(id); timers.clear(); };

// What lies over the table: null, 'menu' or 'help' (How to play, opened from the menu). The screen stays 'table'
// underneath: a solo table waits, an online table plays on.
let overlay = null, closeArmed = false;

const SCREENS = ['title', 'setup', 'howto', 'result', 'lobby', 'join', 'notice'];
function setScreen(name) {
  setOverlay(null);
  screen = name; stage.dataset.screen = name;
  for (const id of SCREENS) $(id).hidden = id !== name;
  if (name !== 'table') { $('callout').hidden = true; $('standings').hidden = true; finalAt = 0; closeIntro(); }
  if (name === 'title') { showRecord(); paintResume(); }
}

// ---------- sessions ----------
// Every session answers view(), act(action) and tickNow(frac). Solo steps its own rules from the frame loop; host and
// guest sessions are paced by a clock worker, since timers in a background page are throttled.
const solo = {
  kind: 'solo',
  view: () => (state ? L.viewFor(state, SELF, ctx) : null),
  act(action) {
    if (!state) return false;
    ctx.now = ctx.tick * 100;
    if (!L.validateAction(state, SELF, action, ctx)) return false;
    state = L.applyAction(state, SELF, action, ctx);
    refresh();
    return true;
  },
  tickNow: frac => (state?.tick ?? 0) + frac,
};
const hostSession = room => ({ kind: 'host', room, view: () => room.view(), act: a => room.act(a), tickNow: () => room.tickNow() });
const guestSession = room => ({ kind: 'guest', room, view: () => room.view, act: a => room.act(a), tickNow: () => room.tickNow() });
let session = solo;
const inRoom = () => session.kind !== 'solo';

function startTable() {
  leaveRoom();
  ctx.random = mulberry(freshSeed()); ctx.tick = 0; ctx.now = 0;
  state = L.setup(ctx, [SELF], { cast: settings.cast, partner: 1, rules: settings });
  enterTable();
  if (!introDone) openIntro();
}
function logicTick() {
  ctx.tick = (state.tick || 0) + 1; ctx.now = ctx.tick * 100;
  state = L.applyAction(state, null, { type: 'tick' }, ctx);
  refresh();
}

// ---------- the solo match outlives the app ----------
// Saved whenever something happens, so leaving, or Android reclaiming the app, loses nothing: the title offers the match
// again until it is played out or a new one is dealt.
const SAVE_VERSION = 1;
function saveTable() {
  if (session !== solo || !state) return;
  store.set('table', state.phase === 'over' ? null : { v: SAVE_VERSION, state, tally });
}
// The saved match, or null when there is none or this version cannot play it on (checked on a copy).
function savedTable() {
  const s = store.get('table', null);
  if (!s || s.v !== SAVE_VERSION || !s.tally) return null;
  try {
    const copy = JSON.parse(JSON.stringify(s.state)), c = { tick: copy.tick + 1, now: 0, random: mulberry(1) };
    const v = L.viewFor(copy, SELF, c);
    if (!['playing', 'handover'].includes(v.phase) || v.you < 0 || v.seats.length !== 4) return null;
    L.viewFor(L.applyAction(copy, null, { type: 'tick' }, c), SELF, c);
    return s;
  } catch { return null; }
}
function resumeTable() {
  const s = savedTable();
  if (!s) { paintResume(); return; }
  leaveRoom();
  ctx.random = mulberry(freshSeed());
  state = s.state; ctx.tick = state.tick; ctx.now = ctx.tick * 100;
  // The turn clock starts afresh: nobody comes back to a turn about to run out.
  if (state.turnEndsAt) state.turnEndsAt = state.tick + L.config.turnTimeoutTicks;
  enterTable(true);
  tally = s.tally;
}
function paintResume() {
  const s = savedTable();
  $('resume').hidden = !s;
  if (s) $('resume').textContent = t('title.resume', { a: s.state.games[0], b: s.state.games[1] });
  $('start').textContent = t(s ? 'title.new' : 'title.play');
  $('start').classList.toggle('brass', !s); $('start').classList.toggle('ghost', !!s);
}
const focusTitle = () => ($('resume').hidden ? $('start') : $('resume')).focus({ preventScroll: true });

// ---------- table menu ----------
function setOverlay(o) {
  if (overlay === o) return;
  const was = overlay;
  overlay = o; closeArmed = false;
  $('tablemenu').hidden = o !== 'menu'; $('howto').hidden = o !== 'help';
  for (const id of ['hand', 'bar', 'hud', 'standings']) $(id).inert = !!o;
  if (o === 'menu') {
    const k = session.kind;
    $('tm-title').textContent = t(k === 'solo' ? 'menu.solo' : 'menu.room'); $('tm-text').textContent = t(k === 'solo' ? 'menu.solo.d' : 'menu.room.d');
    $('tm-note').textContent = t(`menu.${k}.n`); $('tm-leave').textContent = t(k === 'host' ? 'menu.close' : 'menu.leave');
    (was === 'help' ? $('tm-how') : $('tm-back')).focus({ preventScroll: true });
  } else if (o === 'help') $('how-back').focus({ preventScroll: true });
}
function openMenu() { if (screen === 'table' && !introOpen) setOverlay('menu'); }
function leaveTable() {
  // Closing a hosted table ends it for everyone: ask once more, in place.
  if (session.kind === 'host' && !closeArmed) {
    closeArmed = true;
    $('tm-leave').textContent = t('menu.sure'); $('tm-note').textContent = t('menu.sure.n');
    return;
  }
  toTitle();
}
// One step back (Escape, and Back in the Android app). False when there is nowhere to go back to, or when going back
// would drop a lobby: the app then goes to the background, like Home.
function goBack() {
  if (ost.closePanel()) return true;
  if (introOpen) { closeIntro(); return true; }
  if (screen === 'table') { if (overlay === 'help') setOverlay('menu'); else if (overlay) setOverlay(null); else openMenu(); return true; }
  if (screen === 'result' && !inRoom()) { toTitle(); return true; }
  const button = { howto: 'how-back', setup: 'setup-back', join: 'join-back', notice: 'notice-ok' }[screen];
  if (button) $(button).click();
  return !!button;
}

// Shared by every session: sit down at a freshly dealt table, or back at a saved one.
function enterTable(resumed = false) {
  dropTimers(); finalAt = 0; pending = 0; sel = null; adviceShown = null; refusal = ''; panelAt = 0;
  tally = { moves: 0, same: 0 };
  view = session.view();
  if (!view) return;
  const evs = view.events || [];
  lastEventId = resumed && evs.length ? evs[evs.length - 1].id : 0;
  plates.key = ''; hand.clear(); trick.clear();
  setScreen('table');
  audio.unlock(); ost.setScene('table'); ost.unlock();
  refresh();
}
function send(action) {
  if (!view || screen !== 'table' || pending) return false;
  const ok = session.act(action);
  // A guest's move goes over the network: the controls wait until the host's view shows it, two seconds at most.
  if (ok && session.kind === 'guest') { pending = lastEventId + 1; const mark = pending; later(2000, () => { if (pending === mark) { pending = 0; paintTable(); } }); }
  return ok;
}

// ---------- view to interface ----------
const nameOf = i => (i === view.you ? t('you') : view.seats[i]?.name ?? '?');
// A seat's sounds come from its side of the table.
const panOf = i => { const s = seatSpots(view.you)[i]; return s && !s.self ? ((s.x - 480) / 480) * 0.8 : 0; };
function callout(text, cls = '', ms = 1800) {
  const c = $('callout');
  c.className = cls; c.textContent = text; c.hidden = false;
  c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
  clearTimeout(callout.id); callout.id = setTimeout(() => { c.hidden = true; }, ms);
}
const canBuzz = !app && typeof navigator.vibrate === 'function';
function buzz(p) { if (canBuzz && !audio.isMuted()) { try { navigator.vibrate(p); } catch { /* not allowed yet */ } } }

function refresh() {
  const next = session.view();
  if (!next) return;
  view = next;
  const fresh = (view.events || []).filter(e => e.id > lastEventId);
  if (fresh.length) { lastEventId = fresh[fresh.length - 1].id; pending = 0; }
  // After a long gap (an online table in the background) only the tail animates.
  const quiet = Math.max(0, fresh.length - 12);
  plates.update(view);
  fresh.forEach((e, i) => { if (i >= quiet) onEvent(e); else if (e.kind === 'hand') newHand(); });
  paintTable(fresh.length > 0 && !quiet);
  if (fresh.length) saveTable();
}
function newHand() { sel = null; adviceShown = null; refusal = ''; dealing = true; panelAt = 0; plates.hush(); }

const suitName = s => t('suit.' + s);
function onEvent(e) {
  const me = e.seat === view.you && view.you >= 0;
  switch (e.kind) {
    case 'hand':
      newHand();
      for (let i = 0; i < 7; i++) later(i * 60, () => audio.sfx('deal'));
      callout(t('call.trump', { s: suitName(L.suitOf(e.card)) }), '', 1700);
      break;
    case 'turn':
      sel = null; adviceShown = null; refusal = '';
      if (me) { audio.sfx('turn'); announceTurn(); }
      break;
    case 'play':
      audio.sfx('play', panOf(e.seat));
      if (e.cut) { audio.sfx('cut', panOf(e.seat)); plates.say(e.seat, t('say.cut'), 'cut', 1300); }
      // A completed trick and a turn of yours announce more than this card on their own; stay quiet then.
      if (!me && view.trick.length < 4 && view.turn !== view.you) say(t('sr.play', { name: nameOf(e.seat), card: cardName(e.card) }));
      break;
    case 'trick':
      later(380, () => { if (!view) return; audio.sfx(sideOf(view, e.seat) === 'us' ? 'take' : 'lost', panOf(e.seat)); plates.say(e.seat, e.count ? t('say.take', { n: e.count }) : t('say.zero'), sideOf(view, e.seat), 1150); });
      say(me ? t('sr.trickYou', { n: e.count }) : t('sr.trick', { name: nameOf(e.seat), n: e.count }));
      break;
    case 'clear': audio.sfx('clear', panOf(e.seat)); break;
    case 'timeout': audio.sfx('timeout'); callout(me ? t('call.timeoutYou') : t('call.timeout', { name: nameOf(e.seat) }), 'red', 1800); break;
    case 'end': {
      panelAt = performance.now() + PANEL_MS; later(PANEL_MS + 20, paintTable);
      const ours = e.team >= 0 && view.you >= 0 && e.team === L.teamOf(view.you);
      if (e.how === 'bandeira' || e.how === 'capote') later(120, () => { callout(t('call.' + e.how), ours ? 'good' : 'red', 1300); audio.sfx(ours ? 'flag' : 'bad'); if (!ours) buzz([60, 50, 90]); });
      break;
    }
  }
}

// ---------- what you may do now ----------
const myTurn = () => !!view && view.phase === 'playing' && view.you >= 0 && view.turn === view.you && !view.clearing && !pending;
const myHand = () => view?.seats[view.you]?.hand || [];
const legal = c => !!view?.legal?.includes(c);
const leadSuit = () => (view.trick.length ? L.suitOf(view.trick[0].card) : -1);

// The first tap lifts a card and the second plays it; with one-tap play the first tap is enough.
function tapCard(c) {
  if (screen !== 'table' || overlay || introOpen) return;
  if (!myTurn()) {
    // Not yet: the card shakes its head and the strip says whose turn it is.
    if (view?.phase === 'playing' && !view.clearing && view.turn >= 0 && view.turn !== view.you) { refusal = t('hint.wait', { name: nameOf(view.turn) }); hand.refuse(c); say(refusal); paintTable(); }
    return;
  }
  refusal = '';
  if (!legal(c)) { refusal = t('no.follow', { s: suitName(leadSuit()) }); hand.refuse(c); audio.sfx('bad'); say(refusal); paintTable(); return; }
  if (settings.quick || sel === c) { sel = c; doPlay(); return; }
  sel = c; audio.sfx('pick'); paintTable();
}
function doPlay() {
  if (!myTurn() || sel === null || !legal(sel)) return;
  const a = { type: 'play', card: sel }, same = view.advice?.card === sel;
  tally.moves++; if (same) tally.same++;
  if (!send(a)) { tally.moves--; if (same) tally.same--; return; }
  sel = null; adviceShown = null; paintTable();
}
function askAdvice() {
  if (!myTurn() || !view.advice) return;
  adviceShown = view.advice;
  refusal = ''; sel = adviceShown.card;
  audio.sfx('click'); paintTable();
  $('btn-play').animate([{ translate: '0 0' }, { translate: '0 -5px' }, { translate: '0 0' }], { duration: 300, iterations: 2 });
}

// ---------- painting the table ----------
function hintText() {
  const v = view;
  if (v.you < 0) return t('hud.watch');
  if (refusal) return refusal;
  if (v.phase !== 'playing') return '';
  if (v.clearing) return v.taker === v.you ? t('hint.takenYou') : t('hint.taken', { name: nameOf(v.taker) });
  if (v.turn !== v.you) return v.turn >= 0 ? t('hint.turn', { name: nameOf(v.turn) }) : '';
  if (sel !== null && !settings.quick) return t('hint.again');
  if (!v.trick.length) return t('hint.lead');
  const lead = leadSuit(), mine = myHand();
  if (mine.some(c => L.suitOf(c) === lead)) return t('hint.follow', { s: suitName(lead) });
  return lead !== v.trump && mine.some(c => L.suitOf(c) === v.trump) ? t('hint.cut', { s: suitName(lead), t: suitName(v.trump) }) : t('hint.any', { s: suitName(lead) });
}
const mini = c => { const el = cardEl(c); el.setAttribute('role', 'img'); el.setAttribute('aria-label', cardName(c)); return el; };
// Seen from your chair: [your pair, the other pair].
const sides = pairOf => { const us = L.teamOf(view.you >= 0 ? view.you : 0); return [pairOf[us], pairOf[1 - us]]; };
function marks(el, n) {
  if (el.key === n) return;
  el.key = n;
  // Chalk strokes in fives: four upright and one across.
  el.replaceChildren(...Array.from({ length: Math.ceil(n / 5) }, (_, g) => { const b = make('span', 'five' + (n - g * 5 >= 5 ? ' full' : '')); b.append(...Array.from({ length: Math.min(4, n - g * 5) }, () => make('u'))); return b; }));
  el.setAttribute('aria-label', String(n));
}
function paintBoard() {
  const v = view, [gu, gt] = sides(v.games), watch = v.you < 0;
  setText($('hud-us'), t(watch ? 'team.a' : 'us')); setText($('hud-them'), t(watch ? 'team.b' : 'them'));
  marks($('hud-us-marks'), gu); marks($('hud-them-marks'), gt);
  setText($('hud-round'), t('hud.hand', { n: v.round }) + ' · ' + t('hud.goal', { n: v.rules.goal }) + (v.carry ? ' · ' + t('hud.carry', { n: v.carry }) : ''));
  const [a, b] = sides(v.pts || v.tricks);
  setText($('hud-rules'), t(v.pts ? 'hud.pts' : 'hud.tricks', { a, b }));
  // The turned-up card, while its owner still holds it; afterwards only the suit.
  const tr = $('trump'), key = v.round + ':' + v.trumpCard + ':' + v.trumpHeld + ':' + v.dealer;
  setHidden(tr, v.phase !== 'playing');
  if (tr.key !== key) {
    tr.key = key;
    if (v.trumpHeld) $('trump-card').replaceChildren(mini(v.trumpCard)); else $('trump-card').innerHTML = suitSVG(v.trump, 40);
    tr.classList.toggle('held', v.trumpHeld);
    $('trump-suit').textContent = suitName(v.trump);
    $('trump-who').textContent = !v.trumpHeld ? '' : v.dealer === v.you ? t('trump.heldYou') : t('trump.held', { name: nameOf(v.dealer) });
  }
  const lt = $('lasttrick'), last = v.lastTrick, lkey = last ? v.round + ':' + last.plays.map(p => p.card).join('.') : '';
  setHidden(lt, !last || v.phase !== 'playing');
  if (last && lt.key !== lkey) {
    lt.key = lkey;
    $('last-cards').replaceChildren(...last.plays.map(p => { const el = mini(p.card); if (p.seat === last.winner) el.classList.add('won'); return el; }));
    $('last-who').textContent = t('last.who', { name: nameOf(last.winner), n: last.points });
    lt.dataset.side = sideOf(v, last.winner);
  }
}
function paintTable(animate = false) {
  if (!view || screen !== 'table') return;
  const v = view, turn = myTurn(), cards = myHand();
  if (sel !== null && !cards.includes(sel)) sel = null;
  paintBoard();
  // Your hand first: the trick's animation starts where the played card lay.
  const over = v.phase === 'handover' || v.phase === 'over', deal = dealing;
  dealing = false;
  hand.update(over ? [] : cards, sel, c => turn && !legal(c), { deal, live: turn, hint: turn && adviceShown ? adviceShown.card : null, trump: v.trump });
  trick.update(v, hand.left, animate);
  // Controls.
  setHidden($('bar'), over);
  $('bar').classList.toggle('mine', turn);
  setText($('hint'), hintText());
  setHidden($('acts'), v.you < 0);
  setText($('btn-play'), sel !== null && turn ? t('btn.playWhat', { what: cardName(sel) }) : t('btn.play'));
  setDisabled($('btn-play'), !turn || sel === null);
  setDisabled($('btn-advice'), !turn || !v.advice);
  const a = turn ? adviceShown : null;
  $('btn-advice').classList.toggle('said', !!a);
  setText($('btn-advice'), a ? t('advice.play', { what: cardName(a.card) }) : t('btn.advice'));
  paintStandings();
}
const gamesText = n => t(n === 1 ? 'games.1' : 'games.n', { n });
const baseGames = { jogo: 1, capote: 2, bandeira: 4, tie: 0 };
function paintStandings() {
  const v = view, el = $('standings'), h = v.last, show = (v.phase === 'handover' || v.phase === 'over') && !!h && performance.now() >= panelAt;
  if (!show) { setHidden(el, true); el.key = ''; return; }
  const final = v.phase === 'over', ours = h.team >= 0 && v.you >= 0 && h.team === L.teamOf(v.you);
  setText($('btn-continue'), t(final ? 'btn.final' : v.ready ? 'btn.waiting' : 'btn.next')); setDisabled($('btn-continue'), !final && v.ready);
  if (el.key === h.round) return;
  el.key = h.round;
  $('callout').hidden = true;
  const us = L.teamOf(v.you >= 0 ? v.you : 0), watch = v.you < 0, [pu, pt] = sides(h.pts), [gu, gt] = sides(v.games);
  $('st-title').textContent = t('end.title', { n: h.round });
  $('st-who').textContent = h.team < 0 ? t('end.tie') : watch ? t(h.team ? 'end.b' : 'end.a') : t(h.team === us ? 'end.us' : 'end.them');
  el.dataset.side = h.team < 0 ? 'tie' : h.team === us ? 'us' : 'them';
  $('st-us').textContent = pu; $('st-them').textContent = pt;
  $('st-fill').style.width = (pu / 1.2).toFixed(1) + '%';
  $('st-how').textContent = h.team < 0 ? t(v.rules.tieCarries ? 'end.how.tie' : 'end.how.tie0')
    : t('end.how.' + h.kind, { n: gamesText(h.award) }) + (h.award > baseGames[h.kind] ? ' ' + t('end.plus') : '');
  // A capote or a bandeira is stamped across the panel.
  const big = h.kind === 'capote' || h.kind === 'bandeira';
  $('st-stamp').hidden = !big; $('st-stamp').textContent = big ? t('call.' + h.kind) : '';
  const [tu, tt] = sides(h.tricks);
  $('st-tricks').textContent = t('end.tricks', { a: tu, b: tt });
  $('st-gus').textContent = gu; $('st-gthem').textContent = gt;
  $('st-note').textContent = final ? t('end.over') : t('end.score', { g: gamesText(v.rules.goal) });
  el.classList.toggle('final', final);
  el.hidden = false;
  if (!big && h.team >= 0 && !watch) audio.sfx(ours ? 'glass' : 'lost');
  finalAt = final ? performance.now() + FINAL_MS : 0;
  if (!overlay) $('btn-continue').focus({ preventScroll: true });
}
function updateClock(frac) {
  if (!myTurn()) return;
  const left = Math.max(0, view.turnEndsAt - session.tickNow(frac));
  $('clock-fill').style.transform = `scaleX(${Math.min(1, left / view.rules.turnTimeoutTicks)})`;
  const sec = Math.ceil(left / view.rules.tickRate);
  $('clock').classList.toggle('hurry', sec <= 8);
  if (sec !== lastClockSec) { if (sec <= 5 && sec > 0) audio.sfx('tick'); lastClockSec = sec; }
}
// The button of the hand's result drains while something is about to happen by itself: the result screen after the
// last hand, the next deal at an online table.
function paintCountdown(now, frac) {
  let left = -1;
  if (view && screen === 'table' && !$('standings').hidden) {
    if (view.phase === 'over') left = finalAt ? (finalAt - now) / FINAL_MS : -1;
    else if (view.phase === 'handover' && inRoom()) left = (view.handoverEndsAt - session.tickNow(frac)) / L.config.handoverTicks;
  }
  const b = $('btn-continue'), on = left >= 0, x = on ? Math.max(0, Math.min(1, left)).toFixed(3) : '';
  if (b.classList.contains('timed') !== on) b.classList.toggle('timed', on);
  if (b.key !== x) { b.key = x; b.style.setProperty('--left', x || '0'); }
  if (finalAt && now >= finalAt && view?.phase === 'over' && screen === 'table' && !overlay) { finalAt = 0; showResult(); }
}
// Screen readers hear what happens through #sr: what lies on the table and whose turn it is with the cards that may be
// played, each card others play, who takes each trick, and why a card was refused.
function say(text) { const el = $('sr'); el.textContent = ''; el.textContent = text; }
function announceTurn() {
  const v = view, on = v.trick.map(p => t('sr.play', { name: nameOf(p.seat), card: cardName(p.card) })).join('; ');
  const lead = v.trick.length > 1 ? ' ' + t('sr.winning', { name: nameOf(v.trick[L.winningPlay(v.trick, v.trump)].seat) }) : '';
  say(`${t('sr.turn')} ${on ? t('sr.table', { list: on }) + lead + ' ' : ''}${hintText()} ${t('sr.can', { list: (v.legal || []).map(cardName).join(', ') })}`);
}

// ---------- first table ----------
// The first match is dealt under a short card with the rules that matter at once; the table waits until it is closed.
function openIntro() { introOpen = true; $('intro').hidden = false; $('callout').hidden = true; paintChoices(); $('intro-go').focus({ preventScroll: true }); }
function closeIntro() {
  if (!introOpen) return;
  introOpen = false; introDone = true; $('intro').hidden = true; store.set('intro', 1);
}

// ---------- choices shared by the setup screen, the first-table card and the lobby ----------
const CHOICES = { level: Object.keys(L.config.levels), goal: L.config.goals };
const choiceLabel = (k, v) => (k === 'level' ? t('level.' + v) : t('goal.n', { n: v }));
const RULES = [['showPoints', 'rule.showPoints'], ['tieCarries', 'rule.tieCarries']];
const PERSONAL = [['quick', 'rule.quick']];
const ruleName = key => t(key);
const roomRules = () => (session.kind === 'host' ? session.room.settings : session.kind === 'guest' ? session.room.lobby?.settings : null);

for (const root of document.querySelectorAll('[data-choice]')) {
  const k = root.dataset.choice;
  root.setAttribute('role', 'radiogroup'); root.setAttribute('aria-label', t(k === 'level' ? 'level' : 'goal'));
  for (const v of CHOICES[k]) {
    const b = make('button', 'stake', choiceLabel(k, v));
    b.type = 'button'; b.value = v; b.setAttribute('role', 'radio');
    b.addEventListener('click', () => choose(k, v, 'room' in root.dataset));
    root.append(b);
  }
}
function choose(k, v, room) {
  audio.sfx('pick');
  if (room) { hostSet({ [k]: v }); return; }
  if (settings[k] === v) return;
  settings[k] = v; saveSettings();
  // On the first-table card nothing has been played yet: deal again at the chosen level.
  if (introOpen) startTable(); else paintChoices();
}
function paintChoices() {
  for (const root of document.querySelectorAll('[data-choice]')) {
    const s = 'room' in root.dataset ? roomRules() : settings;
    if (s) for (const b of root.children) { const on = b.value === String(s[root.dataset.choice]); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
  }
  for (const n of document.querySelectorAll('[data-note]')) n.textContent = t(`level.${settings.level}.d`);
}
function check(cls, key, on, change, note) {
  const l = make('label', cls), i = document.createElement('input');
  i.type = 'checkbox'; i.checked = on; i.addEventListener('change', () => { audio.sfx('pick'); change(i.checked); });
  l.append(i, make('span', '', ruleName(key)));
  if (note) l.append(make('small', '', t(key + '.d')));
  return l;
}

// ---------- setup screen ----------
// settings.cast is [rival, your partner, rival]. A tap moves a regular one step closer to you: from the counter to a
// rival's chair (the rival who sat longest goes back to the counter), from a rival's chair to the chair across from you.
const ROLE = i => (settings.cast[1] === i ? 'mate' : settings.cast.includes(i) ? 'foe' : 'out');
function seatRegular(i) {
  const [a, m, b] = settings.cast, role = ROLE(i);
  if (role === 'mate') return false;
  settings.cast = role === 'out' ? [b, m, i] : a === i ? [m, i, b] : [a, i, m];
  saveSettings();
  return true;
}
function showSetup() {
  $('setup-bots').replaceChildren(...L.config.botRoster.map((b, i) => {
    const el = make('button', 'botcard'); el.type = 'button';
    el.append(make('div', 'rl'), make('div', 'nm', b.name), make('div', 'tp', t('temper.' + b.temper)), make('div', 'ds', t('blurb.' + b.temper)));
    el.addEventListener('click', () => { if (seatRegular(i)) audio.sfx('pick'); else { audio.sfx('bad'); el.animate([{ translate: '-4px 0' }, { translate: '4px 0' }, { translate: '0 0' }], { duration: 200 }); } paintSetup(); });
    return el;
  }));
  const toggle = ([k, key]) => check('toggle', key, settings[k], on => { settings[k] = on; saveSettings(); }, true);
  $('setup-toggles').replaceChildren(...[...RULES, ...PERSONAL].map(toggle));
  paintSetup();
  if (screen !== 'setup') setScreen('setup');
}
function paintSetup() {
  [...$('setup-bots').children].forEach((el, i) => { const r = ROLE(i); el.dataset.role = r; el.firstChild.textContent = t('role.' + r); el.setAttribute('aria-label', `${L.config.botRoster[i].name}: ${t('role.' + r)}`); });
  $('setup-go').textContent = t('setup.go', { name: L.config.botRoster[settings.cast[1]].name });
  paintChoices();
}

// ---------- result ----------
function showResult() {
  if (screen !== 'table' || view?.phase !== 'over') return;
  const v = view, watch = v.you < 0, us = L.teamOf(watch ? 0 : v.you), win = v.result === 'win', [gu, gt] = sides(v.games);
  // The personal record counts solo matches only.
  if (!inRoom()) {
    record.games++; record.flags += v.log.filter(h => h.kind === 'bandeira' && h.team === us).length;
    if (win) { record.wins++; record.streak++; record.bestStreak = Math.max(record.bestStreak, record.streak); } else record.streak = 0;
    store.set('record', record);
  }
  $('res-title').textContent = watch ? t('res.watch') : t(win ? 'res.win' : 'res.loss');
  // The games, each pair in its colour; a match won to nil gets its own line.
  $('res-rank').replaceChildren(make('small', 'us', t(watch ? 'team.a' : 'us')), make('b', 'us', gu), make('i', '', '×'), make('b', 'them', gt), make('small', 'them', t(watch ? 'team.b' : 'them')));
  $('res-rank').setAttribute('aria-label', t('res.score', { a: gu, b: gt }));
  $('res-flag').hidden = Math.min(gu, gt) !== 0; $('res-flag').textContent = t('res.pente', { a: Math.max(gu, gt) });
  // One line per hand, the last ones if the match was long: the count, how it was won, and what it paid to whom.
  $('res-list').replaceChildren(...v.log.slice(-6).map(h => {
    const li = make('li', h.team < 0 ? 'tie' : h.team === us ? 'us' : 'them'), [a, b] = [h.pts[us], h.pts[1 - us]];
    const how = make('span', 't ' + h.kind, t('res.kind.' + h.kind));
    if (h.team >= 0 && h.award > baseGames[h.kind]) how.append(make('small', '', t('res.carry')));
    li.append(make('span', 'n', t('res.row', { n: h.round })), make('span', 'w', `${a} × ${b}`), how,
      make('span', 'd', h.team < 0 ? '' : t(watch ? (h.team ? 'team.b' : 'team.a') : h.team === us ? 'us' : 'them')), make('span', 'p', h.team < 0 ? '–' : '+' + h.award));
    return li;
  }));
  $('res-detail').textContent = [v.round === 1 ? t('res.hands1') : t('res.hands', { n: v.round }), !watch && tally.moves ? t('res.review', { a: tally.same, b: tally.moves }) : ''].join(' ');
  const k = session.kind;
  $('again').hidden = k === 'guest'; $('res-setup').hidden = k !== 'solo'; $('res-lobby').hidden = k !== 'host'; $('res-wait').hidden = k !== 'guest';
  $('res-title-btn').textContent = t(k === 'host' ? 'lobby.close' : k === 'guest' ? 'menu.leave' : 'res.title');
  if (!watch) audio.sfx(win ? 'win' : 'lose');
  $('result').dataset.side = watch ? '' : win ? 'us' : 'them';
  setScreen('result');
  (k === 'guest' ? $('res-title-btn') : $('again')).focus({ preventScroll: true });
}
function showRecord() {
  $('title-record').textContent = record.games ? t('record', { w: record.wins, g: record.games, b: record.flags, s: record.bestStreak }) : '';
}

// ---------- online tables ----------
const roomParam = new URLSearchParams(location.search).get('room');
let roomCode = null, roomNet = null, seenDeal = 0, clock = null, joinAttempt = 0, noticeRetry = null;
const savedName = () => cleanName(store.get('name', ''), '');
const setJoinBusy = b => { for (const id of ['join-go', 'join-name', 'join-input']) $(id).disabled = b; };

// A worker timer keeps firing at 10 Hz in a background tab, where page timers are throttled; the host still derives
// its ticks from elapsed time, so a late timer only means a catch-up.
function startClock(fn) {
  stopClock();
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 100);'], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    clock = { stop: () => w.terminate() };
  } catch {
    const id = setInterval(fn, 100);
    clock = { stop: () => clearInterval(id) };
  }
}
function stopClock() { if (clock) { clock.stop(); clock = null; } }

// Ends any room session (closing it for guests when hosting) and returns to solo.
function leaveRoom() {
  if (!inRoom()) return;
  const r = session.room;
  r.onChange = null;
  if (session.kind === 'host') r.close(); else if (r.status !== 'closed' && r.status !== 'refused') r.leave();
  if (roomNet) { roomNet.close(); roomNet = null; }
  stopClock(); dropTimers();
  session = solo; state = null; view = null; roomCode = null; seenDeal = 0;
}
function toTitle() {
  leaveRoom(); joinAttempt++; dropTimers(); setJoinBusy(false);
  // Back at the title the invitation is spent: a reload should not rejoin.
  if (location.search) history.replaceState(null, '', location.pathname);
  ost.setScene('intro');
  view = null;
  setScreen('title'); focusTitle();
}
function showNotice(title, text, retry = null) {
  $('notice-title').textContent = title; $('notice-text').textContent = text;
  $('notice-retry').hidden = !retry; noticeRetry = retry;
  setScreen('notice');
  (retry ? $('notice-retry') : $('notice-ok')).focus();
}

async function createLobby() {
  leaveRoom();
  const room = createHost({ L, hostName: savedName() || t('lobby.host'), settings: cleanSettings(store.get('lobby', null), cleanSettings(settings)), now: () => performance.now(), random: mulberry(freshSeed()) });
  session = hostSession(room); seenDeal = 0; roomCode = null;
  room.onChange = onRoom;
  startClock(() => room.pump());
  showLobby();
  try {
    const net = await hostRoom({ attach: ch => room.attach(ch), onTrouble: x => console.debug('lobby: ' + x) });
    if (session.room !== room) { net.close(); return; }
    roomNet = net; roomCode = net.code;
    paintLobby();
    if (document.activeElement === document.body || !document.activeElement?.closest('#lobby')) $('invite-copy').focus();
  } catch (e) {
    if (session.room !== room) return;
    leaveRoom();
    showNotice(t('notice.noLobby'), t(failureKey(e, 'host')), createLobby);
  }
}

async function joinLobby() {
  const r = parseRoomCode($('join-input').value);
  if (r.error) {
    $('join-status').textContent = t(r.error === 'empty' ? 'join.empty' : 'join.format');
    $('join-input').setAttribute('aria-invalid', 'true'); $('join-input').focus();
    return;
  }
  const code = r.code, name = cleanName($('join-name').value, '');
  $('join-input').value = code; $('join-input').removeAttribute('aria-invalid');
  if (!name) { $('join-status').textContent = t('join.noName'); $('join-name').focus(); return; }
  store.set('name', name);
  // The code becomes the page's invitation: a reload goes back to the same seat.
  history.replaceState(null, '', location.pathname + '?room=' + code);
  leaveRoom();
  const attempt = ++joinAttempt, saved = store.get('room', null);
  const resume = saved && saved.code === code && typeof saved.secret === 'string' ? saved.secret : undefined;
  setJoinBusy(true); $('join-status').textContent = t('join.going');
  let room = null;
  try {
    const ch = await joinRoom({ code, onText: x => room?.receive(x), onClose: () => room?.dropped() });
    if (attempt !== joinAttempt) { ch.close(); return; }
    room = createGuest({ channel: ch, name, resume, now: () => performance.now() });
    roomNet = ch; session = guestSession(room); seenDeal = 0; roomCode = code;
    room.onChange = onRoom;
    startClock(() => room.pulse());
    room.start();
  } catch (e) {
    if (attempt === joinAttempt) showNotice(t('notice.noJoin'), t(failureKey(e, 'guest')), () => { showJoin(code); joinLobby(); });
  } finally { if (attempt === joinAttempt) setJoinBusy(false); }
}

// Host and guest rooms call this whenever something changed.
function onRoom() {
  const r = session.room;
  if (!r) return;
  if (session.kind === 'guest') {
    if (r.secret && r.secret !== store.get('room', null)?.secret) store.set('room', { code: roomCode, secret: r.secret });
    if (r.status === 'refused' || r.status === 'closed') { roomEnded(r); return; }
    if (r.status === 'joining') return;
  }
  const table = session.kind === 'host' ? r.mode === 'table' : r.status === 'table';
  const deal = session.kind === 'host' ? r.deals : r.deal;
  if (table) {
    if (deal !== seenDeal) { seenDeal = deal; enterTable(); }
    else if (screen === 'table') refresh();
  } else if (screen !== 'lobby') showLobby();
  else paintLobby();
}
function roomEnded(r) {
  // Only an explicit close ends the table: a dropped link keeps the seat's secret so Retry can take the seat back.
  const reason = r.reason, code = roomCode, offline = navigator.onLine === false;
  if (reason === 'host-closed') store.set('room', null);
  leaveRoom();
  const known = { full: ['notice.full', 'notice.full.d'], replaced: ['notice.replaced', 'notice.replaced.d'], version: ['notice.version', 'notice.version.d'], lost: ['notice.noJoin', 'notice.lost.d'], 'host-closed': ['notice.left', 'notice.left.d'], 'host-left': ['notice.offline', 'notice.offline.d'] };
  const [a, b] = known[reason] || (offline ? ['notice.offline', 'notice.offline.d'] : ['notice.left', 'notice.left.d']);
  const retry = code && reason !== 'host-closed' && (reason === 'host-left' || reason === 'lost' || offline) ? () => { showJoin(code); joinLobby(); } : null;
  showNotice(t(a), t(b), retry);
}

function showLobby() {
  dropTimers(); ost.setScene('intro');
  view = null;
  $('lobby-name').value = savedName();
  setScreen('lobby');
  paintLobby();
}
function paintLobby() {
  if (!inRoom()) return;
  const host = session.kind === 'host', r = session.room, l = host ? r.lobby() : r.lobby;
  $('lobby-title').textContent = t(host ? 'lobby.yours' : 'lobby.theirs');
  $('lobby-code').textContent = roomCode || '\u2026';
  $('invite-copy').disabled = $('invite-share').disabled = !roomCode;
  if (!copyInvite.id) $('invite-copy').textContent = t('lobby.copy');
  $('invite-share').hidden = !canShare();
  $('lobby-start').hidden = !host; $('lobby-start').disabled = !roomCode;
  $('lobby-leave').textContent = t(host ? 'lobby.close' : 'lobby.leave');
  $('lobby-status').textContent = t(!host ? 'lobby.guest.s' : roomCode ? 'lobby.host.s' : 'lobby.opening');
  if (!l) return;
  // The chairs the next deal gives: seats 0 and 2 are one pair, seats 1 and 3 the other.
  const chair = p => {
    const li = make('li', p.bot ? 'bot' : ''); li.append(make('span', 'pl-name', p.name));
    if (p.you) li.append(make('span', 'pl-tag you', t('lobby.tagYou')));
    else if (p.host) li.append(make('span', 'pl-tag host', t('lobby.tagHost')));
    if (p.bot) li.append(make('span', 'pl-tag off', t('lobby.bot')));
    return li;
  };
  const plan = l.table || [];
  $('team-a').replaceChildren(...[plan[0], plan[2]].filter(Boolean).map(chair));
  $('team-b').replaceChildren(...[plan[1], plan[3]].filter(Boolean).map(chair));
  $('lobby-count').textContent = t('lobby.count', { a: Math.min(MAX_HUMANS, l.players.filter(p => p.connected).length), b: MAX_HUMANS });
  $('lobby-swap').hidden = !host;
  const key = JSON.stringify([l.settings, host]);
  if ($('lobby-toggles').key !== key) {
    $('lobby-toggles').key = key;
    $('lobby-toggles').replaceChildren(...RULES.map(([k, rk]) => { const c = check('lb-check', rk, l.settings[k], on => hostSet({ [k]: on })); c.firstChild.disabled = !host; return c; }));
    paintChoices();
  }
  for (const root of document.querySelectorAll('[data-room]')) { root.classList.toggle('readonly', !host); for (const b of root.children) { b.tabIndex = host ? 0 : -1; if (host) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); } }
}
function hostSet(patch) {
  if (session.kind !== 'host') return;
  const s = cleanSettings({ ...session.room.settings, ...patch });
  store.set('lobby', s); session.room.setSettings(s);
}
// The host's partner is the next of the other three chairs.
function swapPairs() { if (session.kind === 'host') hostSet({ partner: (session.room.settings.partner + 1) % 3 }); }
function commitName() {
  const name = cleanName($('lobby-name').value, '');
  $('lobby-name').value = name || savedName();
  if (!name || name === savedName()) return;
  store.set('name', name); session.room?.setName(name);
}
const invitation = () => t('invite', { code: roomCode }) + ' ' + inviteLink(roomCode);
async function copyInvite() {
  if (!roomCode) return;
  let ok = false;
  try { await navigator.clipboard.writeText(invitation()); ok = true; } catch {
    const box = document.createElement('textarea');
    box.value = invitation(); box.style.cssText = 'position:fixed;left:0;top:0;opacity:0'; document.body.append(box); box.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    box.remove();
  }
  $('invite-copy').textContent = t(ok ? 'lobby.copied' : 'lobby.copyFail');
  clearTimeout(copyInvite.id); copyInvite.id = setTimeout(() => { copyInvite.id = 0; $('invite-copy').textContent = t('lobby.copy'); }, 1600);
}
// Inside the Android app the phone's share sheet; otherwise the browser's, where there is one. Copy stays either way.
const canShare = () => typeof app?.share === 'function' || typeof navigator.share === 'function';
async function shareInvite() {
  if (!roomCode) return;
  if (typeof app?.share === 'function') { app.share(invitation()); return; }
  try { await navigator.share({ title: 'Boteco Sueca', text: invitation() }); } catch { /* dismissed: Copy still works */ }
}
function showJoin(code = '') {
  setJoinBusy(false);
  $('join-input').value = code; $('join-name').value = savedName(); $('join-status').textContent = '';
  $('join-input').removeAttribute('aria-invalid');
  setScreen('join');
  (code && !savedName() ? $('join-name') : $('join-input')).focus();
  if (code && savedName()) $('join-input').select(); // typing another code replaces it
}

// ---------- buttons ----------
const on = (id, fn) => $(id).addEventListener('click', e => { audio.unlock(); audio.sfx('click'); fn(e); });
on('btn-menu', openMenu); on('tm-back', () => setOverlay(null)); on('tm-how', () => setOverlay('help')); on('tm-leave', leaveTable);
on('btn-continue', () => { if (view?.phase === 'over') { finalAt = 0; showResult(); return; } send({ type: 'continue' }); paintTable(); });
// A touch on the last hand's panel keeps it up: the result screen then waits for the button.
$('standings').addEventListener('pointerdown', e => { if (finalAt && !e.target.closest('button')) finalAt = 0; });
$('btn-play').addEventListener('click', doPlay); $('btn-advice').addEventListener('click', askAdvice);
on('intro-go', closeIntro);
on('start', startTable); on('resume', resumeTable); on('btn-lobby', createLobby); on('btn-join', () => showJoin());
on('btn-setup', () => { showSetup(); $('setup-go').focus({ preventScroll: true }); }); on('setup-go', startTable); on('setup-back', () => { setScreen('title'); focusTitle(); });
on('btn-how', () => { setScreen('howto'); $('how-back').focus({ preventScroll: true }); });
on('how-back', () => { if (overlay) setOverlay('menu'); else { setScreen('title'); focusTitle(); } });
on('btn-lang', () => { const next = lang === 'pt' ? 'en' : 'pt'; store.set('lang', next); app?.setLanguage?.(next); location.reload(); });
on('again', () => { if (session.kind === 'host') session.room.deal(); else startTable(); });
on('res-setup', showSetup); on('res-title-btn', toTitle); on('res-lobby', () => { if (session.kind === 'host') session.room.toLobby(); });
on('lobby-swap', swapPairs);
$('lobby-name').addEventListener('change', commitName);
on('invite-copy', copyInvite); on('invite-share', shareInvite);
on('lobby-start', () => { if (session.kind !== 'host') return; commitName(); session.room.deal(); }); on('lobby-leave', toTitle);
on('join-go', joinLobby); on('join-back', toTitle);
$('join-input').addEventListener('input', () => { $('join-input').removeAttribute('aria-invalid'); $('join-status').textContent = ''; });
on('notice-ok', toTitle); on('notice-retry', () => noticeRetry?.());
$('mute').addEventListener('click', e => { e.currentTarget.blur(); toggleMute(); });
function toggleMute() { audio.unlock(); audio.setMuted(!audio.isMuted()); ost.setMuted(audio.isMuted()); store.set('muted', audio.isMuted()); syncMute(); }
$('lobby-pair').hidden = !lobbySupported();
// Closing the page: the host tells guests the table is closed; a guest frees its seat for the house at once.
addEventListener('pagehide', () => { if (!inRoom()) return; if (session.kind === 'host') session.room.close(); else session.room.leave(); });

// ---------- keyboard ----------
addEventListener('keydown', e => {
  const k = e.key;
  if (typingField()) {
    if (k !== 'Enter') return;
    e.preventDefault();
    if (e.target.id === 'lobby-name') { commitName(); e.target.blur(); }
    else if (e.target.id === 'join-input' && !$('join-name').value.trim()) $('join-name').focus();
    else $('join-go').click();
    return;
  }
  if (e.repeat && !/Arrow/.test(k)) return;
  if (/^m$/i.test(k)) { toggleMute(); return; }
  if (/^n$/i.test(k)) { ost.next(); return; }
  if (/^p$/i.test(k)) { ost.toggle(); return; }
  if (k === 'Escape') { if (goBack()) e.preventDefault(); return; }
  if (screen !== 'table' || !view || overlay || introOpen) return;
  if (k === 'ArrowLeft' || k === 'ArrowRight') { if (e.target instanceof HTMLInputElement) return; e.preventDefault(); hand.focusBy(k === 'ArrowLeft' ? -1 : 1); }
  else if (k === 'Enter' && sel !== null && !document.activeElement?.closest('#acts')) { e.preventDefault(); doPlay(); }
  else if (/^a$/i.test(k)) askAdvice();
});

// ---------- loop: fixed 60 Hz step, rules at meta.tickRate (solo; rooms are paced by their clock) ----------
const STEP = 1000 / 60, LOGIC_EVERY = Math.round(60 / L.meta.tickRate);
// The backdrop's small movements need no more than about 30 frames a second; the cards move on their own.
const DRAW_MS = 1000 / 30 - 4;
// A solo table waits under the menu, the first-table card and the standings.
const tableHeld = () => session === solo && (!!overlay || introOpen || view?.phase === 'handover' || view?.phase === 'over');
let acc = 0, last = performance.now(), steps = 0, paused = false, lastDraw = -Infinity;
document.addEventListener('visibilitychange', () => {
  paused = document.hidden;
  if (paused) { if (!inRoom()) audio.sleep(); } else { audio.wake(); last = performance.now(); acc = 0; }
});
function frame(now) {
  const dt = Math.min(250, now - last); last = now;
  if (!paused) {
    acc += dt;
    while (acc >= STEP) { acc -= STEP; steps++; if (screen === 'table' && session === solo && state && steps % LOGIC_EVERY === 0 && !tableHeld()) logicTick(); }
  }
  if (redraw || now - lastDraw >= DRAW_MS) {
    redraw = false; lastDraw = now;
    g.setTransform(pxScale, 0, 0, pxScale, 0, 0);
    renderer.draw(screen === 'table' ? view : null, now, pxScale, screen === 'result');
    if (view && screen === 'table') {
      const frac = tableHeld() ? 0 : (steps % LOGIC_EVERY) / LOGIC_EVERY;
      updateClock(frac); paintCountdown(now, frac);
    }
  }
  requestAnimationFrame(frame);
}

// ---------- hooks for the Android wrapper and the tests ----------
window.__omGame = {
  getState: () => ({ screen, overlay, phase: view?.phase ?? null, result: view?.result ?? null, view: view ? JSON.parse(JSON.stringify(view)) : null }),
  // Room status: no hands, no secrets.
  getRoom: () => (inRoom() ? { kind: session.kind, code: roomCode, deal: seenDeal, status: session.kind === 'guest' ? session.room.status : session.room.mode, lobby: session.kind === 'host' ? session.room.lobby() : session.room.lobby } : { kind: 'solo' }),
  // The Android app's Back button: true when the page took the step itself.
  back: goBack,
  sendAction: send,
};

setScreen('title'); focusTitle();
if (roomParam !== null && lobbySupported()) {
  const code = parseRoomCode(roomParam).code || '', saved = store.get('room', null);
  showJoin(code);
  // Coming back to a table you sat at: take the seat again straight away.
  if (code && saved?.code === code && savedName()) joinLobby();
}
requestAnimationFrame(frame);
