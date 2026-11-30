/* Rotates the supplied hotel photography on admin and sign-in screens every five minutes. */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).has('table')) return;
  const imageCount = 12;
  const columns = 4;
  const intervalMs = 300000;
  const apply = () => {
    const index = Math.floor(Date.now() / intervalMs) % imageCount;
    const x = (index % columns) * (100 / (columns - 1));
    const y = Math.floor(index / columns) * 50;
    document.documentElement.style.setProperty('--ih-admin-wallpaper', 'url("/assets/backgrounds/hotel-rotation.webp")');
    document.documentElement.style.setProperty('--ih-admin-wallpaper-position', `${x}% ${y}%`);
  };
  const start = () => {
    document.body.classList.add('ih-admin-background-enabled');
    apply();
    window.setInterval(apply, intervalMs);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
