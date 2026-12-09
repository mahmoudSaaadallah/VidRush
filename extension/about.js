'use strict';

document.getElementById('about-version').textContent = `v${chrome.runtime.getManifest().version}`;
void vidrushLocale.initialize(() => {
  vidrushLocale.bind(document.getElementById('about-notice'), 'تعذّر حفظ اختيار اللغة. جرّب مرة أخرى.');
});

// Keep the cached first paint if the saved setting is unavailable.
chrome.storage.local.get('theme').then(({ theme }) => {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
}).catch(() => {});
