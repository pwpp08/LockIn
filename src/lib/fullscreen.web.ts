/** Fills the whole monitor, hiding the browser's own bars. Fails quietly if the browser refuses. */
export function enterBrowserFullscreen() {
  if (typeof document === 'undefined' || document.fullscreenElement) return;
  document.documentElement.requestFullscreen?.().catch(() => {});
}

export function exitBrowserFullscreen() {
  if (typeof document === 'undefined' || !document.fullscreenElement) return;
  document.exitFullscreen?.().catch(() => {});
}
