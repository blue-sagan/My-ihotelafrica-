(() => {
  'use strict';

  if (document.getElementById('ihotel-support-widget')) return;

  const style = document.createElement('style');
  style.textContent = `
    #ihotel-support-widget{position:fixed;right:max(18px,env(safe-area-inset-right));bottom:max(18px,env(safe-area-inset-bottom));z-index:9990;font-family:inherit;color:#182a26}
    #ihotel-support-widget *{box-sizing:border-box}
    #ihotel-support-widget .isw-toggle{width:58px;height:58px;border:0;border-radius:50%;background:#193a34;color:#fff;box-shadow:0 8px 28px #10221f40;display:grid;place-items:center;cursor:pointer;font-size:25px}
    #ihotel-support-widget .isw-toggle:focus-visible,#ihotel-support-widget a:focus-visible{outline:3px solid #c99b4a;outline-offset:3px}
    #ihotel-support-widget .isw-panel{position:absolute;right:0;bottom:72px;width:min( min(340px, calc(100vw - 32px)), 340px);padding:18px;border:1px solid #d9e2dd;border-radius:16px;background:#fff;box-shadow:0 16px 48px #10221f30}
    #ihotel-support-widget .isw-panel[hidden]{display:none}
    #ihotel-support-widget .isw-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:8px}
    #ihotel-support-widget .isw-title{margin:0;font-size:17px;font-weight:750;color:#193a34}
    #ihotel-support-widget .isw-copy{margin:5px 0 14px;color:#586660;font-size:13px;line-height:1.5}
    #ihotel-support-widget .isw-close{border:0;background:transparent;color:#586660;font-size:22px;line-height:1;cursor:pointer;padding:2px 5px}
    #ihotel-support-widget .isw-actions{display:grid;gap:9px}
    #ihotel-support-widget .isw-actions a{display:flex;align-items:center;gap:10px;padding:11px 12px;border:1px solid #dce5df;border-radius:10px;text-decoration:none;color:#193a34;font-size:14px;font-weight:650}
    #ihotel-support-widget .isw-actions a:hover{background:#f3f7f4}
    #ihotel-support-widget .isw-symbol{width:25px;height:25px;display:grid;place-items:center;border-radius:8px;background:#edf3ef;font-size:15px}
    @media(max-width:480px){#ihotel-support-widget{right:14px;bottom:max(14px,env(safe-area-inset-bottom))}#ihotel-support-widget .isw-toggle{width:54px;height:54px}#ihotel-support-widget .isw-panel{bottom:66px}}
    @media(prefers-reduced-motion:no-preference){#ihotel-support-widget .isw-panel{animation:isw-in .16s ease-out}@keyframes isw-in{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}}
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'ihotel-support-widget';
  root.innerHTML = `
    <section class="isw-panel" id="ihotel-support-panel" role="region" aria-label="iHotel support" hidden>
      <div class="isw-head">
        <div><h2 class="isw-title">How can we help?</h2><p class="isw-copy">Talk to the iHotel support team. Choose the contact method that works best for you.</p></div>
        <button class="isw-close" type="button" aria-label="Close support panel">×</button>
      </div>
      <div class="isw-actions">
        <a href="https://wa.me/254747325843?text=Hello%20iHotel%20support%2C%20I%20need%20help." target="_blank" rel="noopener noreferrer"><span class="isw-symbol" aria-hidden="true">◉</span><span>Chat on WhatsApp</span></a>
        <a href="mailto:ihotelke@gmail.com?subject=iHotel%20Support"><span class="isw-symbol" aria-hidden="true">✉</span><span>Email support</span></a>
        <a href="tel:+254747325843"><span class="isw-symbol" aria-hidden="true">☎</span><span>Call 0747 325 843</span></a>
      </div>
    </section>
    <button class="isw-toggle" type="button" aria-label="Open iHotel support" aria-expanded="false" aria-controls="ihotel-support-panel"><span aria-hidden="true">?</span></button>
  `;
  document.body.appendChild(root);

  const toggle = root.querySelector('.isw-toggle');
  const panel = root.querySelector('.isw-panel');
  const close = root.querySelector('.isw-close');

  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close iHotel support' : 'Open iHotel support');
    if (open) close.focus();
    else toggle.focus();
  }

  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) setOpen(false);
  });
})();
