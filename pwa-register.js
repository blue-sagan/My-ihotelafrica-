/* Register iHotel's root-scoped service worker before the app scripts execute. */
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.__ihotelServiceWorkerReady = navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .catch(error => {
      console.warn('iHotel service worker registration failed:', error);
      return null;
    });
} else {
  window.__ihotelServiceWorkerReady = Promise.resolve(null);
}
