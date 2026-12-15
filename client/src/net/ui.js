// Online lobby/in-game strings (HU/EN) and small DOM helpers. No art assets.
export const T = {
  en: {
    title: 'ONLINE 1v1', sub: 'Play a friend on another device. No account, no server: the game connects the two browsers directly.',
    host: 'Host a match', joinWith: 'Or join with a code', join: 'Join', back: 'Back', hint: 'Two tabs on one device also work: host in one, open the link in the other.',
    match: 'Match', shareCode: 'Send this code or the link to your opponent', code: 'Code', copyLink: 'Copy link', copied: 'Copied', share: 'Share', shareText: 'Join my Ironveil match:',
    waiting: 'Waiting for the opponent to join…', connecting: 'Connecting…', connected: 'Connected', lost: 'Connection lost, reconnecting…', error: 'Could not connect',
    direct: 'direct', relay: 'via relay', 'same device': 'same device', version: 'Your opponent runs a different game version. Both of you: reload the page.',
    map: 'Map code', you: 'You', opponent: 'Opponent', notHere: 'not connected yet', swap: 'Swap sides', ready: 'Ready', readyOn: '✓ Ready', leave: 'Leave',
    meridian: 'Meridian Accord', karsk: 'Karsk Pact', west: 'west', east: 'east',
    hostHint: 'The match starts when both players are ready. You can change the map code and sides until then.', guestHint: 'The host picks the map and sides. The match starts when both players are ready.',
    rejoining: 'Rejoining the match…', rejoinGone: 'That match is no longer running.', catchingUp: 'Catching up…',
    online: 'Online', offline: 'offline', delay: 'delay', pause: 'Pause', resume: 'Resume', surrender: 'Surrender', sure: 'Really surrender?',
    paused: 'Paused', pausedByThem: 'Your opponent paused the game', waitingOpp: 'Waiting for your opponent…', leaveWin: 'End match (you win)',
    youSurrendered: 'You surrendered.', oppSurrendered: 'Your opponent surrendered.', oppLeft: 'Your opponent left the match.',
    win: 'VICTORY', lose: 'DEFEAT', newMatch: 'New online match', menu: 'Main menu', close: 'Close',
    desync: 'Out of sync', desyncText: 'The two games stopped matching at tick {t}. This is a bug, not your fault. Please download the debug file and send it to the developer.',
    download: 'Download debug file', chat: 'Chat', send: 'Send',
  },
  hu: {
    title: 'ONLINE 1v1', sub: 'Játssz egy barátoddal másik eszközön. Nincs fiók, nincs szerver: a játék közvetlenül összeköti a két böngészőt.',
    host: 'Meccs indítása', joinWith: 'Vagy csatlakozz kóddal', join: 'Csatlakozás', back: 'Vissza', hint: 'Egy eszközön két lappal is megy: az egyikben indítsd, a másikban nyisd meg a linket.',
    match: 'Meccs', shareCode: 'Küldd el ezt a kódot vagy a linket az ellenfelednek', code: 'Kód', copyLink: 'Link másolása', copied: 'Másolva', share: 'Megosztás', shareText: 'Csatlakozz az Ironveil meccsemhez:',
    waiting: 'Várakozás az ellenfélre…', connecting: 'Kapcsolódás…', connected: 'Kapcsolódva', lost: 'Megszakadt a kapcsolat, újrakapcsolódás…', error: 'Nem sikerült kapcsolódni',
    direct: 'közvetlen', relay: 'közvetítőn át', 'same device': 'ugyanez az eszköz', version: 'Az ellenfeled másik játékverziót futtat. Mindketten töltsétek újra az oldalt.',
    map: 'Térképkód', you: 'Te', opponent: 'Ellenfél', notHere: 'még nem csatlakozott', swap: 'Oldalcsere', ready: 'Kész', readyOn: '✓ Kész', leave: 'Kilépés',
    meridian: 'Meridian Accord', karsk: 'Karsk Pact', west: 'nyugat', east: 'kelet',
    hostHint: 'A meccs akkor indul, ha mindkét játékos kész. Addig módosíthatod a térképkódot és az oldalakat.', guestHint: 'A házigazda választja a térképet és az oldalakat. A meccs akkor indul, ha mindketten készen álltok.',
    rejoining: 'Visszacsatlakozás a meccshez…', rejoinGone: 'Ez a meccs már nem fut.', catchingUp: 'Felzárkózás…',
    online: 'Online', offline: 'nincs kapcsolat', delay: 'késleltetés', pause: 'Szünet', resume: 'Folytatás', surrender: 'Feladás', sure: 'Biztosan feladod?',
    paused: 'Szünet', pausedByThem: 'Az ellenfeled szüneteltette a játékot', waitingOpp: 'Várakozás az ellenfeledre…', leaveWin: 'Meccs lezárása (te nyersz)',
    youSurrendered: 'Feladtad.', oppSurrendered: 'Az ellenfeled feladta.', oppLeft: 'Az ellenfeled kilépett.',
    win: 'GYŐZELEM', lose: 'VERESÉG', newMatch: 'Új online meccs', menu: 'Főmenü', close: 'Bezárás',
    desync: 'Eltérés a játékok között', desyncText: 'A két játék a(z) {t}. ütemnél elvált egymástól. Ez hiba, nem a te hibád. Töltsd le a hibakereső fájlt, és küldd el a fejlesztőnek.',
    download: 'Hibakereső fájl letöltése', chat: 'Chat', send: 'Küldés',
  },
};

export const BTN = 'font:inherit;padding:12px 20px;margin:4px 6px 4px 0;border:0;border-radius:10px;background:#ece8dc;color:#1c232b;font-size:17px;touch-action:manipulation';
export const BTN2 = BTN + ';background:#39434d;color:#ece8dc;font-size:15px;padding:10px 16px';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function card(html, z = 20) {
  const d = document.createElement('div');
  d.style.cssText = `position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#10151ae8;z-index:${z};color:#ece8dc;font-family:-apple-system,system-ui,sans-serif;overflow:auto`;
  d.innerHTML = `<div style="background:#1c232b;padding:26px 30px;border-radius:16px;max-width:min(540px,92vw);box-shadow:0 10px 40px #0008">${html}</div>`;
  document.body.appendChild(d);
  return d;
}

/** In-game overlay: status pill with pause/surrender/chat (top centre), centre banner, end and desync cards. */
export function overlay(lang) {
  const tt = () => T[lang()];
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:15;display:flex;gap:6px;align-items:center;background:#000a;color:#ece8dc;padding:6px 8px 6px 12px;border-radius:12px;font:13px -apple-system,system-ui,sans-serif';
  const pill = document.createElement('span');
  const mk = (fn) => { const b = document.createElement('button'); b.style.cssText = 'margin:0;padding:6px 10px;font-size:13px;border:0;border-radius:8px;background:#39434d;color:#ece8dc;touch-action:manipulation'; b.onclick = fn; bar.appendChild(b); return b; };
  bar.appendChild(pill);
  const api = { onPause() {}, onSurrender() {}, onLeave() {}, onDump() {}, onChat() {} };
  let sure = 0;
  const pauseB = mk(() => api.onPause());
  const chatB = mk(() => { chatBox.style.display = chatBox.style.display === 'flex' ? 'none' : 'flex'; if (chatBox.style.display === 'flex') input.focus(); });
  const ggB = mk(() => { if (Date.now() - sure < 3000) api.onSurrender(); else { sure = Date.now(); ggB.textContent = tt().sure; setTimeout(relabel, 3000); } });
  document.body.appendChild(bar);
  const chatBox = document.createElement('div');
  chatBox.style.cssText = 'position:fixed;top:52px;left:50%;transform:translateX(-50%);z-index:15;display:none;flex-direction:column;gap:4px;background:#000b;padding:8px;border-radius:10px;width:min(360px,90vw);color:#ece8dc;font:13px -apple-system,system-ui,sans-serif';
  const log = document.createElement('div'); log.style.cssText = 'max-height:120px;overflow:auto;white-space:pre-wrap';
  const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:4px';
  const input = document.createElement('input'); input.maxLength = 200; input.style.cssText = 'flex:1;font:inherit;font-size:16px;padding:6px;border-radius:6px;border:0';
  const sendB = document.createElement('button'); sendB.style.cssText = 'margin:0;font-size:13px;border:0;border-radius:6px;padding:6px 10px';
  const doSend = () => { const s = input.value.trim(); if (s) api.onChat(s); input.value = ''; };
  sendB.onclick = doSend; input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') doSend(); };
  row.append(input, sendB); chatBox.append(log, row); document.body.appendChild(chatBox);
  const toast = document.createElement('div');
  toast.style.cssText = 'position:fixed;top:52px;left:50%;transform:translateX(-50%);z-index:14;background:#000b;color:#ece8dc;padding:6px 12px;border-radius:10px;font:14px -apple-system,system-ui,sans-serif;display:none';
  document.body.appendChild(toast);
  const ban = document.createElement('div');
  ban.style.cssText = 'position:fixed;top:38%;left:50%;transform:translate(-50%,-50%);z-index:16;background:#000c;color:#ece8dc;padding:16px 22px;border-radius:14px;font:18px -apple-system,system-ui,sans-serif;text-align:center;display:none';
  document.body.appendChild(ban);
  let paused = false;
  function relabel() { pauseB.textContent = paused ? '▶ ' + tt().resume : '⏸ ' + tt().pause; ggB.textContent = '🏳 ' + tt().surrender; chatB.textContent = '💬'; sendB.textContent = tt().send; }
  relabel();
  api.status = (text, ok) => { pill.textContent = text; pill.style.color = ok ? '#bfe3c6' : '#f0c090'; relabel(); };
  let banKey = '';
  api.banner = (text, offerLeave = false, isPause = false) => {
    paused = isPause; relabel();
    const key = text + offerLeave + isPause;
    if (key === banKey) return; banKey = key;
    if (!text) { ban.style.display = 'none'; return; }
    ban.innerHTML = `<div>${esc(text)}</div>${offerLeave ? `<button style="${BTN2};margin-top:12px">${esc(tt().leaveWin)}</button>` : ''}${isPause ? `<button style="${BTN};margin-top:12px">▶ ${esc(tt().resume)}</button>` : ''}`;
    ban.querySelector('button')?.addEventListener('click', () => (isPause ? api.onPause() : api.onLeave()));
    ban.style.display = 'block';
  };
  api.chat = (who, s) => {
    log.textContent += (log.textContent ? '\n' : '') + `${who}: ${s}`; log.scrollTop = 1e9;
    if (chatBox.style.display !== 'flex') { toast.textContent = `${who}: ${s}`; toast.style.display = 'block'; clearTimeout(api.tt); api.tt = setTimeout(() => { toast.style.display = 'none'; }, 5000); }
  };
  api.end = (win, why, stats, t) => {
    bar.remove(); ban.style.display = 'none'; chatBox.remove();
    const d = card(`<h1 style="margin:0 0 10px;letter-spacing:4px;color:${win ? '#9be0b8' : '#f0a090'}">${win ? t.win : t.lose}</h1>
      ${why ? `<p style="margin:0 0 12px">${esc(why)}</p>` : ''}
      <div><button id="nm" style="${BTN}">${t.newMatch}</button><button id="mn" style="${BTN2}">${t.menu}</button><button id="cl" style="${BTN2}">✕</button></div>`, 30);
    d.querySelector('#nm').onclick = () => { location.search = '?online'; };
    d.querySelector('#mn').onclick = () => { location.search = ''; };
    d.querySelector('#cl').onclick = () => d.remove();
  };
  api.desync = (dz, t) => {
    ban.style.display = 'none';
    const d = card(`<h2 style="margin:0 0 10px;color:#f0a090">${t.desync}</h2><p>${esc(t.desyncText.replace('{t}', dz.tick))}</p>
      <p style="font:12px ui-monospace,Menlo,monospace;opacity:.7;word-break:break-all">tick ${dz.tick}<br>mine ${esc(dz.mine)}<br>theirs ${esc(dz.theirs)}</p>
      <div><button id="dl" style="${BTN}">${t.download}</button><button id="mn" style="${BTN2}">${t.menu}</button></div>`, 30);
    d.querySelector('#dl').onclick = () => api.onDump();
    d.querySelector('#mn').onclick = () => { location.search = ''; };
  };
  return api;
}
