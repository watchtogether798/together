// Runs on the TOGETHER website. Passes messages between your signed-in room page and the
// extension, so your room (not the extension) is what talks to your partner.
(() => {
  let port = null;
  function connect() {
    port = chrome.runtime.connect({ name: 'room' });
    port.onMessage.addListener((msg) => window.postMessage({ __together: 'from-ext', ...msg }, location.origin));
    port.onDisconnect.addListener(() => { port = null; setTimeout(connect, 1000); });
  }
  connect();
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__together !== 'to-ext') return;
    const { __together, ...msg } = e.data;
    try { port?.postMessage(msg); } catch {}
  });
})();
