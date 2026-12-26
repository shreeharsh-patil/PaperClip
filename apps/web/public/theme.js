// Runs before first paint so a saved dark theme never flashes white. External because the CSP blocks inline scripts.
(function () {
  var theme = 'system'
  try { theme = JSON.parse(localStorage.getItem('paperclip-preferences-v1')).state.theme } catch (e) {}
  var dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.add('js')
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
})()
