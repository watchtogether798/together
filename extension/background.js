// Relays between the TOGETHER room tab(s) and the Netflix / Prime Video / Disney+ tab.
const rooms = new Set();
const players = new Set();
let last = null; // latest status from a player tab

function toRooms(msg) { for (const p of rooms) { try { p.postMessage(msg); } catch {} } }
function toPlayers(msg) { for (const p of players) { try { p.postMessage(msg); } catch {} } }
function status() { return { type: 'status', players: players.size, ...(players.size ? last : {}) }; }

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'room') {
    rooms.add(port);
    port.onDisconnect.addListener(() => rooms.delete(port));
    port.postMessage({ type: 'hello', players: players.size, ...(players.size ? last : {}) });
    port.onMessage.addListener((msg) => {
      if (msg.type === 'ping') port.postMessage(status());
      else if (msg.type === 'apply' || msg.type === 'report') toPlayers(msg);
    });
  } else if (port.name === 'player') {
    players.add(port);
    port.onDisconnect.addListener(() => { players.delete(port); toRooms(status()); });
    port.onMessage.addListener((msg) => {
      if (msg.type === 'status') { last = { site: msg.site, title: msg.title, time: msg.time, paused: msg.paused }; toRooms(status()); }
      else if (msg.type === 'sync') toRooms(msg);
    });
  }
});

// Popup
chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (msg.cmd === 'status') reply({ rooms: rooms.size, players: players.size, last });
  if (msg.cmd === 'syncNow') { toPlayers({ type: 'report' }); reply({ ok: players.size > 0 }); }
  return false;
});
