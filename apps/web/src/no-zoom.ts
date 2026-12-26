/**
 * The site is meant to stay at its normal size, so page zoom-in is blocked: Ctrl/Cmd + plus, Ctrl + wheel and
 * trackpad pinch here, touch pinch in theme.css and index.html. Zooming back out and resetting still work.
 * A page cannot block the browser's own menu.
 */
export function blockZoomIn() {
  window.addEventListener('wheel', event => { if (event.ctrlKey && event.deltaY < 0) event.preventDefault() }, { passive: false })
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === '+' || event.key === '=' || event.code === 'NumpadAdd')) event.preventDefault()
  })
  // Safari ignores user-scalable=no and sends its own pinch events.
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, event => event.preventDefault(), { passive: false })
}
