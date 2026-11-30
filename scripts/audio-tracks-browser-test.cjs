'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildMedia, publicMedia } = require('../host/media.cjs');

async function run(context, base, artifacts, version) {
  const formats = [1080, 720].map(height => ({ format_id: String(height), url: 'https://cdn.test/v', height, fps: 30, ext: 'mp4', vcodec: 'h264', acodec: 'none' }));
  formats.push(...['ar', 'hi', 'en-US'].map((language, index) => ({ format_id: '140-' + index, url: 'https://cdn.test/a', ext: 'm4a', vcodec: 'none', acodec: 'aac', language, language_preference: index === 2 ? 10 : -1 })));
  const media = publicMedia(buildMedia({ extractor_key: 'Youtube', title: 'System Design · اختيار لغة الصوت', formats }, true));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.addInitScript(({ media, version }) => {
      window.testMedia = media;
      window.listeners = [];
      window.actions = [];
      window.chrome = {
        runtime: {
          getManifest: () => ({ version }),
          async sendMessage(message) {
            window.actions.push(message);
            let data;
            if (message.action === 'bootstrap') data = { companion: { capabilities: { audioTracks: true, folderPicker: true, openFolder: true } }, jobs: [] };
            else if (message.action === 'preparation') data = { status: 'ready', media: window.testMedia };
            else if (message.action === 'analyze') data = window.testMedia;
            else if (message.action === 'captureStatus') data = { enabled: true, active: true, count: 1 };
            else data = {};
            return { ok: true, data };
          },
        },
        tabs: { query: async () => [{ id: 42, url: 'https://www.youtube.com/watch?v=fixture' }] },
        permissions: { contains: async () => true },
        storage: {
          session: {
            get: async () => JSON.parse(sessionStorage.getItem('audio-test-state') || '{}'),
            set: async data => { sessionStorage.setItem('audio-test-state', JSON.stringify(data)); },
          },
          local: { get: async () => ({}), set: async () => {} },
          onChanged: { addListener: fn => window.listeners.push(fn) },
        },
      };
    }, { media, version });
    await page.goto(base + '/popup.html');
    await page.locator('#audio-picker').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#audio-track option').count(), 3);
    assert.equal(await page.locator('#audio-track').inputValue(), 'en-US');
    assert.match(await page.locator('#audio-track option:checked').innerText(), /الأصلي/);
    assert.equal(await page.locator('#quality option').count(), 2);
    const english720 = media.options.find(choice => choice.audioTrackId === 'en-US' && choice.height === 720);
    await page.locator(`input[value="${english720.id}"]`).check();
    await page.locator('#audio-track').selectOption('ar');
    const arabic720 = media.options.find(choice => choice.audioTrackId === 'ar' && choice.height === 720);
    assert.equal(await page.locator('#quality').inputValue(), arabic720.id, 'Changing language preserves quality when available.');
    await page.reload();
    await page.locator('#video').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#audio-track').inputValue(), 'ar', 'Reopening a prepared video keeps its chosen language.');
    assert.equal(await page.locator('#quality').inputValue(), arabic720.id);
    await page.evaluate(() => window.listeners.forEach(fn => fn({ preparations: { newValue: { 42: { status: 'ready', media: window.testMedia } } } }, 'session')));
    assert.equal(await page.locator('#audio-track').inputValue(), 'ar', 'Preparation updates do not reset a user selection.');
    await page.locator('#download').click();
    assert.equal(await page.evaluate(() => window.actions.find(action => action.action === 'download').choice), arabic720.id);
    await page.locator('#tab-video').click();
    await page.locator('#audio-track').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#audio-track').inputValue(), 'hi');
    for (const theme of ['dark', 'light']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await page.locator('#theme-toggle').click();
      for (const width of [375, 400, 768, 1280]) {
        await page.setViewportSize({ width, height: 600 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.locator('#download').scrollIntoViewIfNeeded();
        assert.equal(await page.locator('#download').isEnabled(), true);
      }
      await page.setViewportSize({ width: 400, height: 600 });
      await page.locator('#audio-picker').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(artifacts, 'popup-audio-' + theme + '.png'), animations: 'disabled' });
    }
    await page.evaluate(() => { window.testMedia = { ...window.testMedia, token: 'new-video' }; });
    await page.locator('#refresh').click();
    await page.waitForFunction(() => document.getElementById('audio-track').value === 'en-US');
    await page.evaluate(() => { delete window.testMedia.audioTracks; delete window.testMedia.defaultAudioTrackId; window.testMedia.browser = true; });
    await page.locator('#refresh').click();
    await page.locator('#audio-picker').waitFor({ state: 'hidden' });
    assert.match(await page.locator('#audio-note').innerText(), /حسب المصدر/);
    assert.deepEqual(errors, []);
    console.log('Audio track picker: original default, quality binding, keyboard input, cached selection, new-video reset, browser fallback and both themes passed.');
  } finally { await page.close(); }
}

module.exports = { run };
