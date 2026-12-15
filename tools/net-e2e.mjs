// Browser smoke test for online play on one machine: two tabs paired over the same-device link (no broker),
// both ready up, the match runs, and both tabs must report identical sim hashes.
// Usage: (cd client && npx vite preview --port 4173) then node tools/net-e2e.mjs [http://localhost:4173/]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // the globally installed Playwright
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1024, height: 700 } });
const errors = [];
const open = async (q) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); await p.goto(base + q); return p; };
const host = await open('?online&net=local&gl');
await host.click('#host', { timeout: 20000 });
await host.waitForURL(/host=/);
const code = new URL(host.url()).searchParams.get('host');
console.log('code', code);
const guest = await open(`?join=${code}&net=local&gl`);
await guest.waitForSelector('#ready:not([disabled])', { timeout: 20000 });
await host.waitForSelector('#ready:not([disabled])', { timeout: 20000 });
await host.click('#swap'); // host plays the east side, so the mirrored view is exercised on both tabs
await guest.waitForTimeout(500);
await guest.click('#ready'); await host.click('#ready');
const state = (p) => p.evaluate(() => globalThis.__ironveilNet ? { t: globalThis.__ironveilNet.tick(), h: globalThis.__ironveilNet.hash(), d: globalThis.__ironveilNet.ls.delay, ds: globalThis.__ironveilNet.ls.desync } : null);
const t0 = Date.now();
let a, b;
while (Date.now() - t0 < 90000) { a = await state(host); b = await state(guest); if (a && b && a.t >= 120 && b.t >= 120) break; await host.waitForTimeout(1000); }
console.log('host', a, 'guest', b);
// Issue an order from each side through the UI layer's sim wrapper, then let both run past the next checkpoint.
await host.evaluate(() => globalThis.__ironveilNet.ls.issue(['produce', 1, 0]));
await guest.evaluate(() => globalThis.__ironveilNet.ls.issue(['produce', 0, 0]));
const cmp = async () => { // compare at a common tick: hashes are recorded every 15 ticks
  const s = await Promise.all([host, guest].map((p) => p.evaluate(() => globalThis.__ironveilNet.ls.exportState().hashes)));
  const hm = new Map(s[0][1]), gm = new Map(s[1][0]); let n = 0, bad = 0; // host plays team 1, guest team 0
  for (const [t, h] of hm) if (gm.has(t)) { n++; if (gm.get(t) !== h) bad++; }
  return { n, bad };
};
await host.waitForTimeout(8000);
const r = await cmp();
await host.screenshot({ path: '/tmp/e2e-host.png' }); await guest.screenshot({ path: '/tmp/e2e-guest.png' });
console.log('shared checkpoints', r.n, 'mismatches', r.bad, 'errors', errors.slice(0, 5));
await browser.close();
if (!a || a.t < 120 || r.n < 5 || r.bad || errors.length) { console.error('E2E FAIL'); process.exit(1); }
console.log('OK: two tabs played in lockstep with matching hashes');
