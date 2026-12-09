'use strict';

document.getElementById('about-version').textContent = `v${chrome.runtime.getManifest().version}`;

// Keep the cached first paint if the saved setting is unavailable.
chrome.storage.local.get('theme').then(({ theme }) => {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
}).catch(() => {});
