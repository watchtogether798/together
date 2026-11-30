const set = (id, on, text) => { document.getElementById(id).innerHTML = `<span class="dot ${on ? 'on' : ''}"></span>${text}`; };
async function refresh() {
  const s = await chrome.runtime.sendMessage({ cmd: 'status' });
  set('room', s.rooms > 0, s.rooms > 0 ? 'Connected' : 'Not open');
  set('player', s.players > 0, s.players > 0 ? (s.last?.site || 'Connected') : 'Not open');
  document.getElementById('sync').disabled = !(s.players > 0 && s.rooms > 0);
  document.getElementById('hint').textContent =
    !s.rooms ? 'Open your TOGETHER room in a tab and keep it open while you watch.' :
    !s.players ? 'Open Netflix, Prime Video or Disney+ from the Streaming tab and start the episode.' :
    'All set. Play, pause and skip are synced with your partner 💞';
}
document.getElementById('sync').onclick = async () => {
  await chrome.runtime.sendMessage({ cmd: 'syncNow' });
  document.getElementById('sync').textContent = 'Sent ✓';
  setTimeout(() => (document.getElementById('sync').textContent = 'Sync my partner to me'), 1500);
};
refresh();
setInterval(refresh, 1500);
