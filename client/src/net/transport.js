// Connections between the two players. Both kinds expose the same small interface:
//   link.send(obj), link.onmessage = (obj) => {}, link.onstate = (state, detail) => {}, link.open, link.close()
// states: 'waiting' (host registered, no guest yet), 'connecting', 'open', 'lost' (dropped, retrying), 'error'.
//
// PeerLink: WebRTC data channel, paired through the free public PeerJS broker (only used for the handshake).
//   PeerJS's default ICE list has a public STUN server and PeerJS's free TURN relays, so when a direct
//   connection is impossible (strict NAT) the browser falls back to a relay on its own.
// LocalLink: two tabs of the same browser on one device, over BroadcastChannel. No network at all.
import Peer from 'peerjs';

const PREFIX = 'ironveil-m-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeCode() { const a = new Uint32Array(5); crypto.getRandomValues(a); return [...a].map((v) => ALPHABET[v % ALPHABET.length]).join(''); }
export const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

class Base {
  constructor() { this.onmessage = () => {}; this.onstate = () => {}; this.state = 'connecting'; }
  set(state, detail) { this.state = state; this.onstate(state, detail); }
  get open() { return this.state === 'open'; }
}

/**
 * Splits big messages (rejoin history, desync dumps) into parts below the data channel's per-message limit
 * and reassembles them on the other side. Wraps a link's send/onmessage.
 */
export function chunked(link, limit = 15000) {
  const parts = new Map();
  let handler = () => {};
  link.onmessage = (m) => {
    if (m && m.t === 'part') {
      const p = parts.get(m.id) ?? { n: m.n, got: 0, s: [] };
      if (p.s[m.i] === undefined) { p.s[m.i] = m.s; p.got++; }
      parts.set(m.id, p);
      if (p.got === p.n) { parts.delete(m.id); handler(JSON.parse(p.s.join(''))); }
      return;
    }
    handler(m);
  };
  return {
    link,
    send(m) {
      const s = JSON.stringify(m);
      if (s.length <= limit) { link.send(m); return; }
      const id = Math.random().toString(36).slice(2), n = Math.ceil(s.length / limit);
      for (let i = 0; i < n; i++) link.send({ t: 'part', id, i, n, s: s.slice(i * limit, (i + 1) * limit) });
    },
    set onmessage(f) { handler = f; },
  };
}

export class PeerLink extends Base {
  /** role 'host' registers `code` with the broker and waits; role 'guest' dials it (and redials after a drop). */
  constructor(role, code, { rejoin = false } = {}) {
    super();
    this.role = role; this.code = code; this.conn = null; this.dead = false; this.rejoin = rejoin; this.route = '';
    role === 'host' ? this.host() : this.guest();
  }
  host() {
    this.peer = new Peer(PREFIX + this.code, { debug: 0 });
    let idTries = 0;
    this.peer.on('open', () => { if (!this.conn?.open) this.set('waiting'); });
    this.peer.on('connection', (c) => this.bind(c));
    this.peer.on('disconnected', () => { if (!this.dead) setTimeout(() => { try { this.peer.reconnect(); } catch { /* retried by the next drop */ } }, 1000); });
    this.peer.on('error', (e) => {
      if (e.type === 'unavailable-id') {
        // After a reload the broker may still hold our old registration for a few seconds: keep trying when
        // rejoining; for a fresh match just pick a new code.
        try { this.peer.destroy(); } catch { /* ignore */ }
        if (this.rejoin && idTries++ < 30) { setTimeout(() => !this.dead && this.host(), 2000); return; }
        if (!this.rejoin) { this.code = makeCode(); this.host(); this.onstate(this.state, 'code'); return; }
      }
      if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' || e.type === 'socket-closed') { this.set(this.conn?.open ? 'open' : 'error', 'broker'); return; }
      this.set('error', e.type);
    });
  }
  guest() {
    this.peer = new Peer({ debug: 0 });
    this.peer.on('open', () => this.dial());
    this.peer.on('disconnected', () => { if (!this.dead) setTimeout(() => { try { this.peer.reconnect(); } catch { /* ignore */ } }, 1000); });
    this.peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') { this.set(this.everOpen ? 'lost' : 'error', 'no-host'); this.retry(this.everOpen || this.rejoin ? 2500 : 0); return; }
      if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') { this.set(this.everOpen ? 'lost' : 'error', 'broker'); this.retry(3000); return; }
      this.set('error', e.type);
    });
  }
  retry(ms) {
    if (!ms || this.dead || this.retryT) return;
    this.retryT = setTimeout(() => { this.retryT = 0; if (this.dead || this.conn?.open) return; if (this.peer.disconnected) { try { this.peer.reconnect(); } catch { /* ignore */ } } else this.dial(); }, ms);
  }
  dial() {
    if (this.dead) return;
    this.set(this.everOpen ? 'lost' : 'connecting');
    const c = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    const t = setTimeout(() => { if (!c.open) { try { c.close(); } catch { /* ignore */ } this.set(this.everOpen ? 'lost' : 'error', 'timeout'); this.retry(this.everOpen || this.rejoin ? 2000 : 0); } }, 15000);
    c.on('open', () => clearTimeout(t));
    this.bind(c);
  }
  bind(c) {
    c.on('open', () => {
      if (this.conn && this.conn !== c) { try { this.conn.close(); } catch { /* ignore */ } } // a rejoin replaces the old connection
      this.conn = c; this.everOpen = true; this.set('open');
      this.probeRoute(c);
    });
    c.on('data', (d) => { if (c === this.conn) this.onmessage(d); });
    const down = () => {
      if (c !== this.conn || this.dead) return;
      this.conn = null; this.set('lost');
      if (this.role === 'guest') this.retry(1500);
    };
    c.on('close', down); c.on('error', down);
  }
  /** Reports whether the data channel runs directly or through a TURN relay. */
  async probeRoute(c) {
    try {
      const st = await c.peerConnection.getStats();
      let pair = null; st.forEach((r) => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
      const local = pair && st.get(pair.localCandidateId), remote = pair && st.get(pair.remoteCandidateId);
      this.route = local && remote ? (local.candidateType === 'relay' || remote.candidateType === 'relay' ? 'relay' : 'direct') : '';
      this.onstate(this.state, 'route');
    } catch { /* stats are optional */ }
  }
  send(m) { if (this.conn?.open) { try { this.conn.send(m); } catch { /* dropped; resent after reconnect */ } } }
  close() { this.dead = true; clearTimeout(this.retryT); try { this.conn?.close(); } catch { /* ignore */ } try { this.peer?.destroy(); } catch { /* ignore */ } }
}

/** Same-device link for two tabs (testing on one iPad or laptop without the broker). */
export class LocalLink extends Base {
  constructor(role, code) {
    super();
    this.role = role; this.id = Math.random().toString(36).slice(2); this.peerId = null; this.route = 'same device';
    this.ch = new BroadcastChannel('ironveil-local-' + code);
    this.ch.onmessage = (e) => {
      const d = e.data;
      if (!d || d.from === this.id) return;
      if (d.knock) { // handshake: guest knocks, host answers; a reloaded tab knocks again
        if (this.role === 'host' && d.knock === 'guest') { this.peerId = d.from; this.ch.postMessage({ from: this.id, knock: 'host', to: d.from }); this.set('open'); }
        else if (this.role === 'guest' && d.knock === 'host' && d.to === this.id) { this.peerId = d.from; this.set('open'); }
        else if (this.role === 'guest' && d.knock === 'hello-host') this.knock();
        return;
      }
      if (d.bye && d.from === this.peerId) { this.peerId = null; this.set('lost'); return; }
      if (d.from === this.peerId && d.m !== undefined) this.onmessage(d.m);
    };
    addEventListener('pagehide', () => this.ch.postMessage({ from: this.id, bye: 1 }));
    if (role === 'host') { setTimeout(() => this.set('waiting'), 0); this.ch.postMessage({ from: this.id, knock: 'hello-host' }); }
    else { this.knock(); this.timer = setInterval(() => { if (!this.open) this.knock(); }, 1500); }
  }
  knock() { this.ch.postMessage({ from: this.id, knock: 'guest' }); }
  send(m) { if (this.open) this.ch.postMessage({ from: this.id, m }); }
  close() { clearInterval(this.timer); this.ch.postMessage({ from: this.id, bye: 1 }); this.ch.close(); this.set('closed'); }
}
