// Runs on Netflix / Prime Video / Disney+. Reports play, pause and seek on the page's <video>
// and applies your partner's commands. It only calls play/pause/seek; it never reads or copies
// the video itself.
(() => {
  const host = location.hostname;
  const SITE = host.includes('netflix') ? 'Netflix' : host.includes('disneyplus') ? 'Disney+' : 'Prime Video';
  const IS_NETFLIX = SITE === 'Netflix';
  let video = null;
  let port = null;
  let suppressUntil = 0; // ignore events we caused ourselves
  let lastSeek = 0;

  function pickVideo() {
    const vids = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0 && v.duration > 0);
    vids.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
    return vids[0] || null;
  }
  function title() {
    const t = document.querySelector('[data-uia="video-title"], .atvwebplayersdk-title-text, [data-testid="title-field"]');
    return (t?.textContent || document.title || SITE).trim().slice(0, 100);
  }

  function hook(v) {
    if (video === v) return;
    video = v;
    v.addEventListener('play', () => emit('play'));
    v.addEventListener('pause', () => emit('pause'));
    v.addEventListener('seeked', () => {
      if (Date.now() - lastSeek < 400) return;
      lastSeek = Date.now();
      emit('seek');
    });
  }
  setInterval(() => {
    const v = pickVideo();
    if (v) hook(v);
    if (video && port) port.postMessage({ type: 'status', site: SITE, title: title(), time: video.currentTime, paused: video.paused });
  }, 2000);

  function emit(action, force = false) {
    if (!video || !port) return;
    if (!force && Date.now() < suppressUntil) return;
    port.postMessage({ type: 'sync', action, time: video.currentTime, paused: video.paused, site: SITE, title: title(), force });
  }

  function netflix(cmd, time) { window.postMessage({ __wt: 'cmd', cmd, time }, location.origin); }
  const seek = (t) => (IS_NETFLIX ? netflix('seek', t) : (video.currentTime = t));
  const play = () => (IS_NETFLIX ? netflix('play') : video.play().catch(() => {}));
  const pause = () => (IS_NETFLIX ? netflix('pause') : video.pause());

  function apply(msg) {
    if (!video) return toast(`${msg.byName}: open the same title to sync`);
    suppressUntil = Date.now() + 1500;
    if (msg.action === 'seek') {
      seek(msg.time);
      return toast(`⏩ ${msg.byName} jumped to ${fmt(msg.time)}`);
    }
    if (Math.abs(video.currentTime - msg.time) > 1.5) seek(msg.time);
    const wantPlay = msg.action === 'play' || (msg.force && !msg.paused);
    if (wantPlay) { if (video.paused) play(); toast(`▶ ${msg.byName} pressed play`); }
    else { if (!video.paused) pause(); toast(`⏸ ${msg.byName} paused at ${fmt(msg.time)}`); }
  }

  function connect() {
    port = chrome.runtime.connect({ name: 'player' });
    port.onMessage.addListener((msg) => {
      if (msg.type === 'apply') apply(msg);
      else if (msg.type === 'report' && video) { emit(video.paused ? 'pause' : 'play', true); toast('Synced your partner to you 💞'); }
    });
    port.onDisconnect.addListener(() => { port = null; setTimeout(connect, 1000); });
  }
  connect();

  const fmt = (t) => {
    t = Math.max(0, Math.floor(t || 0));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(s).padStart(2, '0')}`;
  };
  function toast(text) {
    const el = document.createElement('div');
    el.textContent = text;
    Object.assign(el.style, {
      position: 'fixed', top: '24px', left: '50%', transform: 'translateX(-50%)', zIndex: 2147483647,
      background: 'rgba(16,12,32,.9)', color: '#f4efff', padding: '10px 18px', borderRadius: '999px',
      font: '600 15px system-ui, sans-serif', border: '1px solid rgba(255,126,182,.6)', boxShadow: '0 10px 30px rgba(0,0,0,.5)',
      pointerEvents: 'none', backdropFilter: 'blur(12px)',
    });
    (document.fullscreenElement || document.body).appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }
})();
