// Start menu and end-of-match overlay (no art assets, HU/EN).
const TXT = {
  en: { title: 'IRONVEIL', sub: 'Command a base, harvest, build, win.', diff: 'Difficulty', easy: 'Easy', normal: 'Normal', hard: 'Hard', seed: 'Map code', cont: 'Continue saved game', start: 'Start', online: 'Online 1v1', again: 'Play again', menu: 'Main menu', time: 'Time', lost: 'Your units lost', killed: 'Enemy units destroyed', built: 'Structures built', credits: 'Credits earned', win: 'VICTORY', lose: 'DEFEAT' },
  hu: { title: 'IRONVEIL', sub: 'Irányíts egy bázist, termelj, építs, győzz.', diff: 'Nehézség', easy: 'Könnyű', normal: 'Normál', hard: 'Nehéz', seed: 'Térképkód', cont: 'Mentett játék folytatása', start: 'Indítás', online: 'Online 1v1', again: 'Új játék', menu: 'Főmenü', time: 'Idő', lost: 'Elveszett egységeid', killed: 'Megsemmisített ellenséges egységek', built: 'Épített épületek', credits: 'Szerzett kredit', win: 'GYŐZELEM', lose: 'VERESÉG' },
};
export const getLang = () => localStorage.getItem('ironveil.lang') || ((navigator.language || 'en').toLowerCase().startsWith('hu') ? 'hu' : 'en');
const css = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#10151ae8;z-index:20;color:#ece8dc;font-family:-apple-system,system-ui,sans-serif';
function card(html) { const d = document.createElement('div'); d.style.cssText = css; d.innerHTML = `<div style="background:#1c232b;padding:28px 34px;border-radius:16px;max-width:min(520px,92vw);box-shadow:0 10px 40px #0008">${html}</div>`; document.body.appendChild(d); return d; }
const btn = 'font:inherit;padding:12px 20px;margin:4px;border:0;border-radius:10px;background:#ece8dc;color:#1c232b;font-size:17px;touch-action:manipulation';

export function showMenu() {
  const params = new URLSearchParams(location.search);
  let lang = getLang(), diff = Number(params.get('diff') ?? 1), seed = Number(params.get('seed')) || (1 + Math.floor(Math.random() * 99999));
  const hasSave = !!localStorage.getItem('ironveil.save');
  const root = card('');
  const inner = root.firstChild;
  const draw = () => {
    const t = TXT[lang];
    inner.innerHTML = `<h1 style="margin:0 0 4px;letter-spacing:6px;font-size:34px">${t.title}</h1><p style="margin:0 0 18px;opacity:.75">${t.sub}</p>
      <div style="margin-bottom:8px">${t.diff}</div>
      <div>${['easy', 'normal', 'hard'].map((k, i) => `<button data-d="${i}" style="${btn};${i === diff ? 'outline:3px solid #8fd3c4' : ''}">${t[k]}</button>`).join('')}</div>
      <div style="margin:14px 0 6px">${t.seed}</div><input id="seed" value="${seed}" inputmode="numeric" style="font:inherit;padding:10px;border-radius:8px;border:0;width:130px;font-size:17px">
      ${hasSave ? `<div style="margin-top:14px"><button id="cont" style="${btn};background:#8fd3c4">${t.cont}</button></div>` : ''}
      <div style="margin-top:22px"><button id="go" style="${btn};font-size:20px;padding:14px 34px">${t.start}</button><button id="online" style="${btn};background:#8fd3c4">${t.online}</button><button id="lng" style="${btn};background:#39434d;color:#ece8dc">${lang === 'hu' ? 'EN' : 'HU'}</button></div>`;
    inner.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => { diff = Number(b.dataset.d); seed = Number(inner.querySelector('#seed').value) || seed; draw(); }));
    inner.querySelector('#lng').addEventListener('click', () => { seed = Number(inner.querySelector('#seed').value) || seed; lang = lang === 'hu' ? 'en' : 'hu'; localStorage.setItem('ironveil.lang', lang); draw(); });
    inner.querySelector('#cont')?.addEventListener('click', () => { location.search = '?load=1'; });
    inner.querySelector('#online').addEventListener('click', () => { location.search = '?online'; });
    inner.querySelector('#go').addEventListener('click', () => { const s = Number(inner.querySelector('#seed').value) || seed; location.search = `?diff=${diff}&seed=${s}`; });
  };
  draw();
}

export function showSummary(win, stats, seed, diff) {
  const t = TXT[getLang()];
  const m = Math.floor(stats.ticks / 15 / 60), sec = Math.floor(stats.ticks / 15) % 60;
  const root = card(`<h1 style="margin:0 0 14px;letter-spacing:4px;color:${win ? '#9be0b8' : '#f0a090'}">${win ? t.win : t.lose}</h1>
    <table style="font-size:17px;line-height:1.7;border-collapse:collapse">
      <tr><td style="padding-right:22px">${t.time}</td><td>${m}:${String(sec).padStart(2, '0')}</td></tr>
      <tr><td>${t.killed}</td><td>${stats.killed}</td></tr><tr><td>${t.lost}</td><td>${stats.lost}</td></tr>
      <tr><td>${t.built}</td><td>${stats.built}</td></tr><tr><td>${t.credits}</td><td>${stats.earned}</td></tr></table>
    <div style="margin-top:20px"><button id="again" style="${btn}">${t.again}</button><button id="menu" style="${btn};background:#39434d;color:#ece8dc">${t.menu}</button><button id="close" style="${btn};background:#39434d;color:#ece8dc">✕</button></div>`);
  root.querySelector('#again').addEventListener('click', () => { location.search = `?diff=${diff}&seed=${1 + Math.floor(Math.random() * 99999)}`; });
  root.querySelector('#menu').addEventListener('click', () => { location.search = ''; });
  root.querySelector('#close').addEventListener('click', () => root.remove());
}
