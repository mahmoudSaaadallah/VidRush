'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildMedia, publicMedia } = require('../host/media.cjs');

function showcaseMedia() {
  // Exercise the same public payload as a YouTube video with separate audio.
  const mb = 1024 ** 2;
  const formats = [[1080, 60, 320], [720, 60, 176], [480, 30, 88], [360, 30, 55]].map(([height, fps, size]) => ({
    format_id: String(height), url: 'https://cdn.test/video', height, fps, ext: 'mp4', vcodec: 'h264', acodec: 'none', filesize_approx: size * mb,
  }));
  for (const language of ['en', 'ar', 'fr', 'es']) {
    formats.push({ format_id: 'audio-' + language, url: 'https://cdn.test/audio', language, language_preference: language === 'en' ? 10 : -1,
      ext: 'm4a', vcodec: 'none', acodec: 'aac', filesize: 8 * mb });
  }
  return publicMedia(buildMedia({ extractor_key: 'YouTube', title: 'أساسيات تصميم الأنظمة', duration: 1458, formats }, true));
}

async function checkLayout(page, artifacts) {
  for (const theme of ['dark', 'light']) {
    if (await page.locator('html').getAttribute('data-theme') !== theme) await page.locator('#theme-toggle').click();
    for (const dir of ['rtl', 'ltr']) {
      if (await page.locator('html').getAttribute('dir') !== dir) await page.locator('#language-toggle').click();
      for (const width of [375, 400, 768, 1280]) {
        await page.setViewportSize({ width, height: 600 });
        const issues = await page.evaluate(async () => {
          await document.fonts.ready;
          const main = document.getElementById('main-content');
          const bounds = main.getBoundingClientRect();
          const problems = [];
          if (document.documentElement.scrollWidth > innerWidth || main.scrollWidth > main.clientWidth) problems.push('horizontal overflow');
          if (main.scrollTop || main.scrollHeight > main.clientHeight + 1) problems.push('vertical scrolling');
          for (const id of ['title', 'quality-presets', 'audio-track', 'destination-path', 'download']) {
            const box = document.getElementById(id).getBoundingClientRect();
            if (!box.width || !box.height || box.top < bounds.top || box.bottom > bounds.bottom || box.left < 0 || box.right > innerWidth) problems.push(id);
          }
          return problems;
        });
        assert.deepEqual(issues, [], `All controls must fit without scrolling at ${width}px, ${theme}, ${dir}`);
      }
    }
    await page.locator('#language-toggle').click();
    await page.setViewportSize({ width: 400, height: 600 });
    await page.screenshot({ path: path.join(artifacts, 'popup-showcase-' + theme + '.png'), animations: 'disabled' });
  }
}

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
            if (message.action === 'bootstrap') data = { companion: { downloadDir: 'D:\\Videos', capabilities: { audioTracks: true, folderPicker: true, openFolder: true, pauseResume: true } }, jobs: [] };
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
    const track = page.locator('#audio-track');
    const trackId = () => track.evaluate(button => button.value);
    const quality = page.locator('#quality-presets input:checked');
    assert.equal(await trackId(), 'en-US');
    assert.match(await track.locator('.original').innerText(), /الأصلي/);
    assert.equal(await page.locator('#quality-presets input').count(), 2);
    const english720 = media.options.find(choice => choice.audioTrackId === 'en-US' && choice.height === 720);
    await page.locator(`.quality-option:has(input[value="${english720.id}"])`).click();
    await track.click();
    assert.equal(await page.locator('#picker-dialog .picker-option').count(), 3);
    await page.locator('#picker-dialog .picker-option[value="ar"]').click();
    const arabic720 = media.options.find(choice => choice.audioTrackId === 'ar' && choice.height === 720);
    assert.equal(await quality.inputValue(), arabic720.id, 'Changing language preserves quality when available.');
    const scans = () => page.evaluate(() => window.actions.filter(action => action.action === 'analyze').length);
    const before = await scans();
    await page.locator('#language-toggle').click();
    assert.equal(await trackId(), 'ar');
    assert.equal(await quality.inputValue(), arabic720.id);
    assert.match(await track.innerText(), /Arabic/);
    await page.locator('#language-toggle').click();
    assert.equal(await scans(), before, 'Translating the picker must not request a new scan.');
    await page.reload();
    await page.locator('#video').waitFor({ state: 'visible' });
    assert.equal(await trackId(), 'ar', 'Reopening a prepared video keeps its chosen language.');
    assert.equal(await quality.inputValue(), arabic720.id);
    await page.evaluate(() => window.listeners.forEach(fn => fn({ preparations: { newValue: { 42: { status: 'ready', media: window.testMedia } } } }, 'session')));
    assert.equal(await trackId(), 'ar', 'Preparation updates do not reset a user selection.');
    await page.locator('#download').click();
    assert.equal(await page.evaluate(() => window.actions.find(action => action.action === 'download').choice), arabic720.id);
    await page.locator('#tab-video').click();
    await track.press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await trackId(), 'hi');
    assert.ok(await track.evaluate(button => document.activeElement === button));
    await page.evaluate(() => { window.testMedia = { ...window.testMedia, token: 'new-video' }; });
    await page.locator('#refresh').click();
    await page.waitForFunction(() => document.getElementById('audio-track').value === 'en-US');
    await page.evaluate(() => { delete window.testMedia.audioTracks; delete window.testMedia.defaultAudioTrackId; window.testMedia.browser = true; });
    await page.locator('#refresh').click();
    await page.locator('#audio-picker').waitFor({ state: 'hidden' });
    assert.ok(await page.locator('#browser-note').isVisible());
    assert.match(await page.locator('#browser-note').innerText(), /صفحة الفيديو مفتوحة/);
    await page.evaluate(media => { window.testMedia = media; }, showcaseMedia());
    await page.locator('#refresh').click();
    await page.waitForFunction(() => document.getElementById('audio-track').value === 'en');
    assert.ok(await page.locator('#download').isEnabled());
    assert.match(await page.locator('.quality-option:has(:checked) small').innerText(), /328(?:\.0)? MB/);
    await checkLayout(page, artifacts);
    assert.deepEqual(errors, []);
    console.log('Audio track picker: original default, quality binding, keyboard input, cached selection, new-video reset, browser fallback and both themes passed.');
  } finally { await page.close(); }
}

module.exports = { run };
