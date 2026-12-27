/* theme: light / dark, persisted */
(function () {
  var KEY = 'edu_theme';
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  var theme = saved || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
  window.EDU_TOGGLE_THEME = function () {
    var now = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', now);
    try { localStorage.setItem(KEY, now); } catch (e) {}
    var b = document.getElementById('themeBtn');
    if (b) b.textContent = now === 'dark' ? '☀️' : '🌙';
    return now;
  };
  document.addEventListener('DOMContentLoaded', function () {
    var b = document.getElementById('themeBtn');
    if (b) {
      b.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? '☀️' : '🌙';
      b.addEventListener('click', window.EDU_TOGGLE_THEME);
    }
  });
})();
