export interface SWUpdateController {
  applyUpdate: () => void;
}

/**
 * Registers /sw.js ONLY in production builds after window.load.
 * Calls onUpdateReady when a new service worker is installed and waiting.
 * Never auto-reloads while the user is typing, booking, or chatting.
 */
export function registerServiceWorker(
  onUpdateReady: (controller: SWUpdateController) => void
) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (!import.meta.env.PROD) return;

  let refreshing = false;

  const notifyWaiting = (reg: ServiceWorkerRegistration) => {
    if (!reg.waiting) return;
    onUpdateReady({
      applyUpdate: () => {
        if (!navigator.serviceWorker.controller) {
          window.location.reload();
          return;
        }
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            if (refreshing) return;
            refreshing = true;
            window.location.reload();
          },
          { once: true }
        );
        reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
      },
    });
  };

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          notifyWaiting(reg);
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyWaiting(reg);
            }
          });
        });
      })
      .catch((err) => {
        // Silent failure: SW registration must never break core app functionality
        if (import.meta.env.DEV) {
          console.warn('[PWA] Service worker registration failed:', err);
        }
      });
  });
}
