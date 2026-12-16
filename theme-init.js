(function () {
  'use strict';
  try {
    const savedTheme = localStorage.getItem('geoatlas_theme_v1');
    if (savedTheme === 'dark' || savedTheme === 'light') {
      document.documentElement.setAttribute('data-theme', savedTheme);
    }
  } catch (_) {
    // Ignore storage access errors in restricted browsing modes
  }
})();
