(() => {
function watchPage(sweep, delay) {
  let pending = 0;
  const observer = new MutationObserver(() => {
    if (!pending) pending = setTimeout(() => { pending = 0; sweep(); }, delay);
  });
  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'id', 'open'] });
  sweep();
  return () => { observer.disconnect(); clearTimeout(pending); };
}
return (function autoplayPage() {
  const key = Symbol.for('socket.autoplay');
  if (window[key]) return true;
  window[key] = true;
  const approved = new WeakSet();
  let gesture = -Infinity;
  const recent = () => performance.now() - gesture < 1500;
  for (const type of ['pointerup', 'click', 'keydown']) {
    addEventListener(type, (e) => { if (e.isTrusted && e.key !== 'Escape') gesture = performance.now(); }, true);
  }
  const allowed = (media) => {
    if (recent()) approved.add(media);
    return approved.has(media);
  };
  const stop = (media) => {
    media.autoplay = false;
    media.removeAttribute('autoplay');
    media.pause();
  };
  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function play() {
    if (allowed(this)) return nativePlay.call(this);
    return Promise.reject(new DOMException('Autoplay is switched off', 'NotAllowedError'));
  };
  document.addEventListener('play', (e) => { if (!allowed(e.target)) stop(e.target); }, true);
  watchPage(() => {
    for (const media of document.querySelectorAll('video, audio')) {
      if (approved.has(media)) continue;
      if (media.autoplay || !media.paused) stop(media);
    }
  }, 100);
  return true;
})();
})()