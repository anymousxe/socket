(() => {
function unlockScroll() {
  for (const node of [document.documentElement, document.body]) {
    if (!node) continue;
    const style = getComputedStyle(node);
    if (/hidden|clip/.test(style.overflowY)) node.style.setProperty('overflow', 'auto', 'important');
    if (node === document.body && style.position === 'fixed') {
      const top = parseInt(style.top, 10) || 0;
      node.style.setProperty('position', 'static', 'important');
      if (top < 0) window.scrollTo(0, -top);
    }
    if (style.touchAction === 'none') node.style.setProperty('touch-action', 'auto', 'important');
  }
}
function watchPage(sweep, delay) {
  let pending = 0;
  const observer = new MutationObserver(() => {
    if (!pending) pending = setTimeout(() => { pending = 0; sweep(); }, delay);
  });
  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'id', 'open'] });
  sweep();
  return () => { observer.disconnect(); clearTimeout(pending); };
}
function isConsentText(text) {
  return /(we|this (web ?)?site|our (web ?)?site|and our partners)[^.]{0,60}\b(use|uses|using|store|process)\b[^.]{0,60}(cookies|personal data|your data)|accept (all )?(the )?cookies|cookie (policy|settings|preferences|consent|notice)|consent to (the use of )?cookies|manage (your )?(consent|cookie)|we (value|respect|care about) your privacy|wir (verwenden|nutzen) cookies|nous utilisons des cookies|utilizamos cookies|utilizziamo i cookie/i.test(text);
}
return (function cookiePage() {
  const key = Symbol.for('socket.cookies');
  if (window[key]) return { hidden: window[key].count() };

  const known = [
    '#onetrust-consent-sdk', '#onetrust-banner-sdk', '#CybotCookiebotDialog', '#CybotCookiebotDialogBodyUnderlay', '.qc-cmp2-container',
    '#didomi-host', '#usercentrics-root', '#usercentrics-cmp-ui', '#truste-consent-track', '.truste_overlay', '.truste_box_overlay',
    '[id^="sp_message_container"]', '.cky-consent-container', '.cky-overlay', '.osano-cm-window', '#cookie-notice', '#cookie-law-info-bar',
    '#cmplz-cookiebanner-container', '.cmplz-cookiebanner', '#iubenda-cs-banner', '.cc-window.cc-banner', '.cc-window.cc-floating',
    '#BorlabsCookieBox', '#cookiescript_injected', '.fc-consent-root', '#ccc-overlay', '#termly-code-snippet-support', '.klaro .cookie-notice',
    '#cookie-banner', '.cookie-banner', '#cookiebanner', '.cookiebanner', '#gdpr-banner', '.gdpr-banner', '#cookie-consent', '.cookie-consent',
  ].join(',');
  const hidden = new WeakSet();
  let count = 0;
  const hide = (el) => {
    if (hidden.has(el) && el.style.getPropertyValue('display') === 'none') return;
    if (!hidden.has(el)) { hidden.add(el); count++; }
    el.style.setProperty('display', 'none', 'important');
  };
  const safe = (el) => el !== document.body && el !== document.documentElement && !el.matches('main, article')
    && !el.querySelector('main, article, h1, input[type="password"], input[type="email"]');

  const sweep = () => {
    for (const el of document.querySelectorAll(known)) if (safe(el)) hide(el);
    const candidates = document.querySelectorAll('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="gdpr" i], [class*="gdpr" i], body > div, body > section, body > aside, body > * > div');
    for (const el of candidates) {
      if (hidden.has(el) || !safe(el)) continue;
      const text = el.textContent;
      if (text.length > 6000 || !isConsentText(text)) continue;
      const style = getComputedStyle(el);
      // Only things that float over the page; inline prose about cookies stays.
      if (style.display !== 'none' && (/fixed|sticky/.test(style.position) || el.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]'))) hide(el);
    }
    if (!count) return;
    for (const el of document.querySelectorAll('[class*="backdrop" i], [class*="overlay" i], [id*="overlay" i], body > div')) {
      if (hidden.has(el) || el.textContent.trim() || el.querySelector('img, video, canvas, iframe, svg')) continue;
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (style.position === 'fixed' && r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95 && style.backgroundColor !== 'rgba(0, 0, 0, 0)') hide(el);
    }
    unlockScroll();
  };
  window[key] = { count: () => count };
  watchPage(sweep, 250);
  return { hidden: count };
})();
})()