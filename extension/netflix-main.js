// Runs inside Netflix's own page so it can use Netflix's player API.
// Setting video.currentTime directly makes Netflix show an error, so seeks go through here.
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || e.data.__wt !== 'cmd') return;
  const { cmd, time } = e.data;
  try {
    const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
    const ids = vp.getAllPlayerSessionIds();
    const id = ids.find((s) => s.startsWith('watch')) || ids[ids.length - 1];
    const player = vp.getVideoPlayerBySessionId(id);
    if (cmd === 'seek') player.seek(Math.round(time * 1000));
    else if (cmd === 'play') player.play();
    else if (cmd === 'pause') player.pause();
  } catch {
    // Fallback if Netflix changes its internals: play/pause on the <video> element still works.
    const v = document.querySelector('video');
    if (!v) return;
    if (cmd === 'play') v.play().catch(() => {});
    else if (cmd === 'pause') v.pause();
    else if (cmd === 'seek') v.currentTime = time;
  }
});
