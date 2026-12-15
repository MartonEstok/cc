// Online 1v1: lobby (host/join by code or link, ready-up), then the in-game session that turns the sim into
// a lockstep sim (see lockstep.js). Entry points used by main.js: isOnline(), startOnline(), and the returned
// session's attach(sim) / getStats hook.
import { createLockstep } from './lockstep.js';
import { simAdapter, rawHash, TEAM_ARG } from './adapter.js';
import { PeerLink, LocalLink, makeCode, cleanCode, chunked } from './transport.js';
import { getLang } from '../menu.js';
import { T, card, BTN, BTN2, esc, overlay } from './ui.js';

const STORE = 'ironveil.net'; // sessionStorage: survives a reload of the same tab, so the match can be rejoined
const params = new URLSearchParams(location.search);
export const isOnline = () => params.has('online') || params.has('join') || params.has('host');
const SIDES = ['meridian', 'karsk']; // team 0 = west base, team 1 = east base

/** Behaviour fingerprint of this build's sim: both players must run identical sim code or they desync. */
async function fingerprint(url) {
  const { instance } = await WebAssembly.instantiateStreaming(fetch(url), {});
  const s = instance.exports;
  s.sim_init_skirmish(97531, 0); s.sim_set_ai(0, 2); s.sim_set_ai(1, 2); s.sim_step(450);
  return rawHash(s).toString(36);
}

/**
 * Shows the online lobby and resolves when the match starts with { seed, me, attach(sim), ... }.
 * Also handles rejoining after a reload (the remaining player sends the match history).
 */
export async function startOnline(wasmUrl) {
  let lang = getLang();
  const fp = await fingerprint(wasmUrl);
  const local = params.get('net') === 'local';
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem(STORE)); } catch { saved = null; }
  const joinCode = cleanCode(params.get('join')), hostCode = cleanCode(params.get('host'));
  const rejoin = saved && saved.started && (saved.code === joinCode || saved.code === hostCode) ? saved : null;

  return new Promise((resolve) => {
    const root = card('');
    const box = root.firstChild;
    let link = null, tx = null, role = null, code = '', early = [], rtt = 0, pingT = 0;
    const cfg = { seed: Number(params.get('seed')) || (1 + Math.floor(Math.random() * 99999)), hostTeam: 0 };
    const ready = { me: false, them: false };
    let peerFp = null, status = '', statusKind = '', theirLang = '';

    const linkUrl = () => `${location.origin}${location.pathname}?join=${code}${local ? '&net=local' : ''}`;
    const setUrl = (q) => history.replaceState(null, '', `${location.pathname}?${q}${local ? '&net=local' : ''}`);
    const t = () => T[lang];

    function connect(r, c) {
      role = r; code = c;
      link = local ? new LocalLink(r, c) : new PeerLink(r, c, { rejoin: !!rejoin });
      tx = chunked(link);
      tx.onmessage = onMsg;
      link.onstate = (st, detail) => {
        if (detail === 'code') { code = link.code; setUrl(`host=${code}`); }
        if (st === 'open') { tx.send({ t: 'hello', fp, lang, rejoin: rejoin ? rejoin.token : null }); if (role === 'host' && !rejoin) sendCfg(); }
        if (st === 'lost') { ready.them = false; peerFp = null; }
        status = st === 'waiting' ? t().waiting : st === 'connecting' ? t().connecting : st === 'open' ? t().connected : st === 'lost' ? t().lost : st === 'error' ? `${t().error} (${detail})` : '';
        statusKind = st;
        draw();
      };
      pingT = setInterval(() => { if (link.open) tx.send({ t: 'lping', ts: performance.now() }); }, 1000);
    }
    const sendCfg = () => tx?.send({ t: 'cfg', seed: cfg.seed, hostTeam: cfg.hostTeam });

    function onMsg(m) {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        peerFp = m.fp; theirLang = m.lang;
        if (rejoin && m.rejoin === undefined) { /* peer is fresh too: nothing to rejoin */ }
      } else if (m.t === 'lping') tx.send({ t: 'lpong', ts: m.ts });
      else if (m.t === 'lpong') rtt = performance.now() - m.ts;
      else if (m.t === 'cfg' && role === 'guest') { cfg.seed = m.seed; cfg.hostTeam = m.hostTeam; ready.me = false; }
      else if (m.t === 'ready') ready.them = !!m.r;
      else if (m.t === 'start' && role === 'guest') { cfg.seed = m.seed; cfg.hostTeam = m.hostTeam; begin(m.token, 1 - m.hostTeam, null); return; }
      else if (m.t === 'sync' && rejoin) { begin(rejoin.token, rejoin.me, m); return; }
      else if (m.t === 'nosync' && rejoin) { status = t().rejoinGone; statusKind = 'error'; }
      else { early.push(m); return; } // lockstep traffic that arrives before the game starts on this side
      if (!maybeStart()) draw();
    }
    function maybeStart() {
      if (role !== 'host' || !ready.me || !ready.them || peerFp !== fp || rejoin) return false;
      const token = Math.random().toString(36).slice(2);
      tx.send({ t: 'start', seed: cfg.seed, hostTeam: cfg.hostTeam, token });
      begin(token, cfg.hostTeam, null);
      return true;
    }

    function begin(token, me, sync) {
      clearInterval(pingT);
      sessionStorage.setItem(STORE, JSON.stringify({ code, role, token, me, seed: sync ? sync.seed : cfg.seed, started: true, local }));
      setUrl(`${role === 'host' ? 'host' : 'join'}=${code}`);
      root.remove();
      resolve(createSession({ link, tx, me, seed: sync ? sync.seed : cfg.seed, token, role, code, early, sync, lang: () => getLang(), fp }));
    }

    function draw() {
      const tt = t();
      const lbtn = `<button id="lng" style="${BTN2}">${lang === 'hu' ? 'EN' : 'HU'}</button>`;
      if (rejoin) {
        box.innerHTML = `<h2 style="margin:0 0 10px">${tt.rejoining}</h2><p>${esc(status)}</p><p style="opacity:.7">${tt.code}: <b>${esc(code)}</b></p>
          <button id="quit" style="${BTN2}">${tt.leave}</button>`;
        box.querySelector('#quit').onclick = () => { sessionStorage.removeItem(STORE); location.search = ''; };
        return;
      }
      if (!role) {
        box.innerHTML = `<h1 style="margin:0 0 4px;letter-spacing:4px;font-size:28px">${tt.title}</h1><p style="margin:0 0 18px;opacity:.75">${tt.sub}</p>
          <div><button id="host" style="${BTN};font-size:19px">${tt.host}</button></div>
          <div style="margin:18px 0 6px">${tt.joinWith}</div>
          <input id="code" placeholder="ABCDE" autocapitalize="characters" autocomplete="off" style="font:inherit;font-size:20px;letter-spacing:4px;padding:10px;border-radius:8px;border:0;width:150px;text-transform:uppercase">
          <button id="join" style="${BTN}">${tt.join}</button>
          <p style="opacity:.6;font-size:14px;margin:16px 0 0">${tt.hint}</p>
          <div style="margin-top:16px"><button id="back" style="${BTN2}">${tt.back}</button>${lbtn}</div>`;
        box.querySelector('#host').onclick = () => { connect('host', makeCode()); setUrl(`host=${code}`); draw(); };
        box.querySelector('#join').onclick = () => { const c = cleanCode(box.querySelector('#code').value); if (c.length >= 4) { connect('guest', c); setUrl(`join=${c}`); draw(); } };
        box.querySelector('#back').onclick = () => { location.search = ''; };
      } else {
        const opp = link?.open && peerFp;
        const mismatch = opp && peerFp !== fp;
        const side = (team) => `${tt[SIDES[team]]} (${team === 0 ? tt.west : tt.east})`;
        const myTeam = role === 'host' ? cfg.hostTeam : 1 - cfg.hostTeam;
        const dot = (ok) => `<span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:${ok ? '#7fcf8f' : '#77808a'};margin-right:8px"></span>`;
        box.innerHTML = `<h2 style="margin:0 0 12px">${tt.match}</h2>
          ${role === 'host' ? `<div style="font-size:15px;opacity:.8">${tt.shareCode}</div>
            <div style="font-size:40px;letter-spacing:8px;font-weight:700;margin:4px 0 6px">${esc(code)}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap"><button id="copy" style="${BTN2}">${tt.copyLink}</button>${navigator.share ? `<button id="share" style="${BTN2}">${tt.share}</button>` : ''}</div>`
            : `<div style="font-size:15px;opacity:.8">${tt.code}: <b style="letter-spacing:3px">${esc(code)}</b></div>`}
          <div style="margin:14px 0 4px;padding:10px 12px;border-radius:10px;background:#0003;font-size:15px;line-height:1.8">
            <div>${dot(statusKind === 'open')}${esc(status)}${link?.open && rtt ? ` · ${Math.round(rtt)} ms` : ''}${link?.route ? ` · ${esc(tt[link.route] || link.route)}` : ''}</div>
            ${mismatch ? `<div style="color:#f0a090">${tt.version}</div>` : ''}
          </div>
          <table style="font-size:16px;line-height:1.9;border-collapse:collapse;margin:6px 0">
            <tr><td style="padding-right:14px;opacity:.75">${tt.map}</td><td>${role === 'host' ? `<input id="seed" value="${cfg.seed}" inputmode="numeric" style="font:inherit;padding:6px 8px;border-radius:8px;border:0;width:110px">` : cfg.seed}</td></tr>
            <tr><td style="opacity:.75">${tt.you}</td><td>${dot(ready.me)}${side(myTeam)}</td></tr>
            <tr><td style="opacity:.75">${tt.opponent}</td><td>${dot(ready.them)}${opp ? side(1 - myTeam) : tt.notHere}</td></tr>
          </table>
          ${role === 'host' ? `<button id="swap" style="${BTN2}">${tt.swap}</button>` : ''}
          <div style="margin-top:14px"><button id="ready" ${opp && !mismatch ? '' : 'disabled'} style="${BTN};font-size:19px;padding:13px 30px;${ready.me ? 'background:#7fcf8f' : ''};${opp && !mismatch ? '' : 'opacity:.45'}">${ready.me ? tt.readyOn : tt.ready}</button>
          <button id="leave" style="${BTN2}">${tt.leave}</button>${lbtn}</div>
          <p style="opacity:.6;font-size:13px;margin:12px 0 0">${role === 'host' ? tt.hostHint : tt.guestHint}</p>`;
        box.querySelector('#copy')?.addEventListener('click', async (e) => { try { await navigator.clipboard.writeText(linkUrl()); e.target.textContent = '✓ ' + tt.copied; } catch { prompt(tt.copyLink, linkUrl()); } });
        box.querySelector('#share')?.addEventListener('click', () => navigator.share({ title: 'Ironveil', text: `${tt.shareText} ${code}`, url: linkUrl() }).catch(() => {}));
        box.querySelector('#seed')?.addEventListener('change', (e) => { cfg.seed = Math.max(1, Math.min(99999999, Number(e.target.value) || cfg.seed)); ready.me = false; ready.them = false; tx?.send({ t: 'ready', r: false }); sendCfg(); draw(); });
        box.querySelector('#swap')?.addEventListener('click', () => { cfg.hostTeam = 1 - cfg.hostTeam; ready.me = false; ready.them = false; tx?.send({ t: 'ready', r: false }); sendCfg(); draw(); });
        box.querySelector('#ready').onclick = () => { ready.me = !ready.me; tx?.send({ t: 'ready', r: ready.me }); if (!maybeStart()) draw(); };
        box.querySelector('#leave').onclick = () => { link?.close(); sessionStorage.removeItem(STORE); location.search = ''; };
      }
      box.querySelector('#lng')?.addEventListener('click', () => { lang = lang === 'hu' ? 'en' : 'hu'; localStorage.setItem('ironveil.lang', lang); draw(); });
    }

    if (rejoin) { cfg.seed = rejoin.seed; connect(rejoin.role, rejoin.code); status = t().connecting; }
    else if (joinCode) { connect('guest', joinCode); }
    else if (hostCode) { connect('host', hostCode); }
    draw();
  });
}

/** In-game session: lockstep engine, perspective wrapper for the sim, overlay UI, pause/surrender/rejoin/desync. */
function createSession({ link, tx, me, seed, token, role, code, early, sync, lang, fp }) {
  let ls = null, raw = null, ended = false, theirDump = null, myDump = null, wasLost = false, stallShown = false;
  const ui = overlay(lang);
  const session = {
    seed, me, online: true, getStats: () => ({}),
    /**
     * Wraps the sim in place, right after sim_init_skirmish and before anything else touches it:
     * - the local player always sees itself as team 0 (team arguments, meta, fog, strikes are mirrored),
     * - sim_command_* calls go into the lockstep queue instead of the sim,
     * - sim_step(1) advances only when both players' commands for the tick are known (returns 0 otherwise).
     */
    attach(sim) {
      raw = { ...sim };
      const A = simAdapter(raw);
      ls = createLockstep({ me, sim: A, send: (m) => tx.send(m), onDesync: (d) => onDesync(d) });
      const X = (team) => (team ^ me) >>> 0;
      sim.view = me;
      for (const k of ['sim_credits', 'sim_queue', 'sim_rally', 'sim_power', 'sim_fog']) sim[k] = (team) => raw[k](X(team));
      sim.sim_has_structure = (team, kind) => raw.sim_has_structure(X(team), kind);
      sim.sim_can_place = (team, kind, x, y) => raw.sim_can_place(X(team), kind, x, y);
      sim.sim_set_ai = () => {}; // no AI in an online match
      for (const k of Object.keys(raw)) {
        if (!k.startsWith('sim_command_') || typeof raw[k] !== 'function') continue;
        const name = k.slice(12);
        sim[k] = (_tick, ...a) => { a = a.map((v) => Math.round(Number(v)) | 0); if (TEAM_ARG.has(name)) a[0] = X(a[0]); ls.issue([name, ...a]); };
      }
      sim.sim_meta = () => { const p = raw.sim_meta(); if (me) { const n = raw.sim_count(), m = new Int32Array(sim.memory.buffer, p, n * 7); for (let i = 0; i < n; i++) m[i * 7] ^= 1; } return p; };
      sim.sim_strikes = () => { const p = raw.sim_strikes(); if (me) { const n = raw.sim_strike_count(), m = new Int32Array(sim.memory.buffer, p, n * 17); for (let i = 0; i < n; i++) m[i * 17] ^= 1; } return p; };
      sim.sim_step = () => {
        if (ended) return 0;
        if (!ls.step()) return 0;
        const lag = ls.lag(); // behind the peer (e.g. after the tab was in the background): catch up a few ticks per frame
        for (let extra = lag > 3 ? Math.min(lag - 2, 8) : 0; extra > 0 && ls.step(); extra--);
        return 1;
      };
      if (sync) { ui.banner(T[lang()].catchingUp); ls.adopt(sync.state); ui.banner(''); }
      else ls.start();
      for (const m of early) route(m);
      early.length = 0;
      tx.onmessage = route;
      link.onstate = onLink;
      setInterval(() => { if (link.open) ls.ping(); tick(); }, 1000);
      setInterval(tick, 250);
      ui.onPause = () => { const on = !ls.paused; ls.setPaused(on); tx.send({ t: 'pause', on }); tick(); };
      ui.onSurrender = () => { tx.send({ t: 'gg' }); finish(false, T[lang()].youSurrendered); };
      ui.onLeave = () => { tx.send({ t: 'bye' }); finish(true, T[lang()].oppLeft); };
      ui.onDump = () => downloadDump();
      ui.onChat = (s) => { tx.send({ t: 'chat', s }); ui.chat(T[lang()].you, s); };
      globalThis.__ironveilNet = { ls, tick: () => raw.sim_tick(), hash: () => String(rawHash(raw)) }; // for tests and debugging
      tick();
    },
  };

  function route(m) {
    if (!m || typeof m !== 'object' || !ls) return;
    if (ls.receive(m)) return;
    const tt = T[lang()];
    if (m.t === 'hello') {
      if (m.rejoin === token) tx.send({ t: 'sync', seed, state: ls.exportState() }); // the peer reloaded: give it the whole match so far
      else if (m.rejoin) tx.send({ t: 'nosync' });
      ls.resend();
    } else if (m.t === 'pause') { ls.setPaused(m.on); ui.banner(m.on ? tt.pausedByThem : ''); }
    else if (m.t === 'gg') finish(true, tt.oppSurrendered);
    else if (m.t === 'bye') finish(true, tt.oppLeft);
    else if (m.t === 'chat') ui.chat(tt.opponent, String(m.s).slice(0, 200));
    else if (m.t === 'desync') { theirDump = m.dump; if (!ls.desync) onDesync({ tick: m.tick, mine: '?', theirs: '?' }); }
  }
  function onLink(st) {
    if (st === 'open') { tx.send({ t: 'hello', fp, token }); ls.resend(); wasLost = false; }
    if (st === 'lost') wasLost = true;
    tick();
  }
  function tick() {
    if (!ls || ended) return;
    const tt = T[lang()];
    ui.status(`${link.open ? '●' : '○'} ${tt.online} · ${link.open ? Math.round(ls.rtt) + ' ms' : tt.offline}${link.route ? ' · ' + (tt[link.route] || link.route) : ''} · ${tt.delay} ${ls.delay}`, link.open);
    if (ls.desync) return;
    const stall = ls.stallMs();
    if (!link.open || wasLost) ui.banner(tt.lost, stall > 10000);
    else if (ls.paused) ui.banner(tt.paused, false, true);
    else if (stall > 500) { ui.banner(tt.waitingOpp, stall > 10000); stallShown = true; }
    else if (stallShown) { ui.banner(''); stallShown = false; }
    else ui.banner('');
  }
  function dump() {
    return { v: 1, at: new Date().toISOString(), ua: navigator.userAgent, fp, seed, me, role, code, desync: ls.desync, state: ls.exportState() };
  }
  function onDesync(d) {
    myDump = dump();
    tx.send({ t: 'desync', tick: d.tick, dump: myDump });
    ui.desync(d, T[lang()]);
  }
  function downloadDump() {
    const blob = new Blob([JSON.stringify({ mine: myDump ?? dump(), theirs: theirDump }, null, 0)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `ironveil-desync-${seed}-${ls.desync?.tick ?? 0}.json`; a.click();
  }
  function finish(win, why) {
    if (ended) return;
    ended = true; ls.stop(); sessionStorage.removeItem(STORE);
    setTimeout(() => link.close(), 1500);
    ui.end(win, why, session.getStats(), T[lang()]);
  }
  // A real end (a factory destroyed) is decided in the sim and shown by main.js; just forget the rejoin data.
  /** The sim decided the match (a factory was destroyed): show the online end card. */
  session.end = (win) => finish(win, '');
  return session;
}
