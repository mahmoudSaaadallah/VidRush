'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const { extensionId } = require('./install.cjs');
const { installExtension } = require('./setup.cjs');
const root = path.resolve(__dirname, '..');

async function main() {
  const artifacts = path.join(root, 'artifacts'); fs.mkdirSync(artifacts, { recursive: true });
  const extensionPath = process.argv.includes('--installed')
    ? path.join(process.env.LOCALAPPDATA, 'VidRush', 'extension') : path.join(root, 'extension');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vidrush-browser-'));
  const launchOptions = {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    viewport: { width: 440, height: 1000 },
  };
  let context = await chromium.launchPersistentContext(profile, launchOptions);
  let server;
  try {
    const errors = [];
    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent('serviceworker');
    const manifest = JSON.parse(fs.readFileSync(path.join(extensionPath, 'manifest.json'), 'utf8'));
    const id = extensionId(manifest.key);
    assert.equal(new URL(worker.url()).host, id);
    assert.deepEqual(await worker.evaluate(() => chrome.runtime.getManifest().permissions), ['activeTab', 'scripting', 'webRequest', 'nativeMessaging', 'storage', 'webNavigation']);
    assert.deepEqual(await worker.evaluate(() => chrome.runtime.getManifest().host_permissions), ['http://*/*', 'https://*/*']);
    console.log(`Real extension loaded: ${id}`);
    if (process.argv.includes('--native')) {
      const ping = await worker.evaluate(async () => request('ping', {}, 20000));
      assert.ok(ping.version);
      assert.equal(ping.capabilities?.folderPicker, true);
      assert.equal(ping.capabilities?.openFolder, true);
      console.log(`Chrome launched the registered companion successfully: yt-dlp ${ping.version}`);
    }

    // Exercise the actual DOM/CSS and popup handlers with predictable Chrome/companion responses.
    // No real site is contacted, and these mocks are not part of the shipped extension.
    const assets = new Set(['/popup.html', '/about.html', '/popup.css', '/about.css', '/about.js', '/popup.js', '/locale.js', '/theme-init.js',
      '/icons/logo.svg', '/icons/media.svg', '/icons/48.png', '/fonts/readex.css']);
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
      '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
    server = http.createServer((req, res) => {
      if (!assets.has(req.url) && !/^\/fonts\/readex-(arabic|latin)-[4567]00\.woff2$/.test(req.url)) {
        res.writeHead(404); res.end(); return;
      }
      res.setHeader('Content-Type', types[path.extname(req.url)]);
      res.end(fs.readFileSync(path.join(extensionPath, req.url.slice(1))));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      errors.push('Unexpected external request from popup: ' + url.origin);
      return route.abort();
    });
    await page.addInitScript(extensionVersion => {
      const listeners = [];
      window.testMode = 'ready';
      window.actions = [];
      window.destination = { downloadDir: 'C:\\Videos', choosingFolder: false };
      window.folderOutcome = 'selected';
      window.currentTab = { id: 1, url: 'https://example.com/watch?v=test' };
      window.bootstrapJobs = JSON.parse(localStorage.getItem('restored-jobs') || '[]');
      window.captureState = { enabled: false, active: false, count: 0 };
      window.publishPreparation = state => listeners.forEach(listener => listener({
        preparations: { newValue: { [window.currentTab.id]: state } },
      }, 'session'));
      let selections = 0, jobNumber = 0, currentJob = window.bootstrapJobs[0];
      const updateJobs = () => listeners.forEach(listener => listener({ jobs: { newValue: [currentJob] } }, 'session'));
      window.completeJob = () => { currentJob = { ...currentJob, status: 'completed', percent: 100 }; updateJobs(); };
      window.progressJob = percent => { currentJob = { ...currentJob, percent }; updateJobs(); };
      window.chrome = {
        runtime: {
          getManifest: () => ({ version: extensionVersion }),
          id: 'abcdefghijklmnopabcdefghijklmnop',
          reload() { window.updateActivated = true; },
          async sendMessage(message) {
            window.actions.push(message);
            // Simulate the popup's first cached lookup arriving after a newer scan.
            if (message.action === 'preparation' && !window.releaseInitialPreparation) {
              return new Promise(resolve => {
                window.releaseInitialPreparation = () => resolve({ ok: true, data: { status: 'waiting' } });
              });
            }
            if (message.action === 'captureStatus') return { ok: true, data: window.captureState };
            if (message.action === 'startCapture') { window.captureState.active = true; return { ok: true, data: window.captureState }; }
            if (message.action === 'stopCapture') { window.captureState.active = false; return { ok: true, data: window.captureState }; }
            if (window.testMode === 'missing') return { ok: false, error: 'تعذّر الاتصال بالبرنامج المساعد. شغّل Install.cmd ثم أعد المحاولة.' };
            if (message.action === 'bootstrap') return { ok: true, data: { companion: { version: 'test', ...window.destination,
              capabilities: window.testMode === 'legacy' ? undefined : { audioTracks: true, folderPicker: true, openFolder: true, pauseResume: true } }, jobs: window.bootstrapJobs } };
            if (message.action === 'chooseFolder') {
              if (window.folderOutcome === 'error') return { ok: false, error: 'Folder is not writable.' };
              if (window.folderOutcome === 'cancel') return { ok: true, data: { ...window.destination, cancelled: true } };
              window.destination.choosingFolder = true;
              listeners.forEach(listener => listener({ destination: { newValue: { ...window.destination } } }, 'session'));
              await new Promise(resolve => setTimeout(resolve, 80));
              window.destination = { downloadDir: ++selections === 1 ? 'D:\\الفيديوهات المختارة' : 'E:\\Other videos', choosingFolder: false };
              listeners.forEach(listener => listener({ destination: { newValue: { ...window.destination } } }, 'session'));
              return { ok: true, data: { ...window.destination, cancelled: false } };
            }
            if (message.action === 'analyze' || message.action === 'selectSource') {
              if (window.testMode === 'player' && !message.scanPlayer) return { ok: false, error: 'شغّل الفيديو ثم افحص المشغّل.', playerOrigins: ['https://player.hotmart.com/*'] };
              if (window.testMode === 'unsupported') return { ok: false, error: 'No downloadable video with audio was found.' };
              const slow = message.url.endsWith('/slow-video');
              if (slow) await new Promise(resolve => { window.releaseSlowAnalysis = resolve; });
              const title = slow ? 'Old delayed video' : message.url.endsWith('/latest-video') ? 'Latest video'
                : window.testMode === 'unsafe-title' ? '<script>alert(1)</script> — فيديو تجريبي' : 'رحلة قصيرة إلى البحر — فيديو تجريبي';
              return { ok: true, data: { token: 'video', title, duration: 83, site: 'Test site',
                browser: window.testMode === 'multiple' && message.sourceIndex === 1,
                sourceIndex: message.sourceIndex || 0,
                detectedSources: window.testMode === 'multiple' ? [{ index: 0, label: 'HLS · first.test' }, { index: 1, label: 'فيديو · second.test' }] : undefined,
                options: [
                { id: '1080', height: 1080, fps: 60, container: 'mp4', label: '1080p · 60 fps · MP4', bytes: 1024 ** 2 * 85 },
                { id: '1080-webm', height: 1080, fps: 30, container: 'webm', label: '1080p · WEBM' },
                { id: '720', height: 720, fps: 30, container: 'mp4', label: '720p · MP4', bytes: 1024 ** 2 * 40 },
                { id: '480', height: 480, fps: 30, container: 'mp4', label: '480p · MP4' },
                { id: '360', height: 360, fps: 30, container: 'mp4', label: '360p · MP4' },
              ] } };
            }
            if (message.action === 'download') {
              currentJob = { id: `job${++jobNumber}`, title: 'فيديو تجريبي', quality: '720p · MP4', downloadDir: window.destination.downloadDir, status: 'downloading', percent: 45, speed: 2 * 1024 ** 2 };
              currentJob.canPause = jobNumber === 1;
              updateJobs();
              return { ok: true, data: currentJob };
            }
            if (message.action === 'pause') {
              currentJob = { ...currentJob, status: 'paused', canPause: false, received: 22 * 1024 ** 2, total: 40 * 1024 ** 2 };
              updateJobs();
              return { ok: true, data: currentJob };
            }
            if (message.action === 'resume') {
              currentJob = { ...currentJob, status: 'downloading', canPause: false, errorCode: undefined, error: undefined };
              updateJobs();
              if (window.holdResume) await new Promise(resolve => { window.releaseResume = resolve; });
              currentJob = window.refuseResume
                ? { ...currentJob, status: 'paused', errorCode: 'UNSAFE_RESUME', error: 'Cannot verify' }
                : { ...currentJob, status: 'downloading', canPause: true, errorCode: undefined, error: undefined };
              updateJobs();
              return { ok: true, data: currentJob };
            }
            if (message.action === 'cancel') {
              currentJob = { ...currentJob, status: 'cancelled' }; updateJobs();
            }
            return { ok: true, data: {} };
          },
        },
        tabs: { query: async () => [{ ...window.currentTab }] },
        permissions: { contains: async value => window.captureState.enabled || !value.origins.includes('https://*/*') && window.allowPlayer === true, request: async value => {
          window.permissionRequests = (window.permissionRequests || 0) + 1;
          window.requestedOrigins = value.origins;
          if (value.origins.includes('https://*/*')) {
            if (window.allowFull === true) window.captureState.enabled = true;
            return window.allowFull === true;
          }
          return window.allowPlayer === true;
        }, remove: async () => { window.captureState.enabled = false; return true; } },
        storage: {
          session: { get: async () => ({ jobs: [] }) },
          local: {
            get: async key => {
              if (key === 'language') return { language: localStorage.getItem('mock-language') };
              const theme = localStorage.getItem('mock-theme');
              if (localStorage.getItem('delay-theme')) await new Promise(resolve => { window.releaseThemeRead = resolve; });
              return { theme };
            },
            set: async ({ theme, language }) => {
              if (theme) localStorage.setItem('mock-theme', theme);
              if (language) localStorage.setItem('mock-language', language);
            },
          },
          onChanged: { addListener: callback => listeners.push(callback) },
        },
      };
    }, manifest.version);
    const [artwork] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/icons/media.svg'),
      page.goto(`${base}/popup.html`),
    ]);
    assert.equal(artwork.status(), 200);
    await page.locator('#video').waitFor({ state: 'visible' });
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => [...document.fonts].some(font => font.family === 'Readex' && font.status === 'loaded')));
    assert.equal(await page.locator('#extension-version').innerText(), 'v' + manifest.version);
    await page.setViewportSize({ width: 400, height: 600 });
    await page.locator('#discovery-settings').click();
    await page.locator('#enable-discovery').click();
    await page.waitForFunction(() => document.getElementById('capture-status').textContent.includes('لم يتم منح'));
    await page.evaluate(() => { window.allowFull = true; });
    await page.locator('#enable-discovery').click();
    await page.locator('#stop-discovery').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#stop-discovery').getAttribute('aria-checked'), 'true');
    assert.deepEqual(await page.evaluate(() => window.requestedOrigins), ['http://*/*', 'https://*/*']);
    const dialogBounds = await page.locator('#discovery-dialog').boundingBox();
    assert.ok(dialogBounds.y >= 0 && dialogBounds.y + dialogBounds.height <= 600, 'The permissions dialog must fit the real popup viewport.');
    await page.mouse.move(0, 0);
    await page.locator('body').screenshot({ path: path.join(artifacts, 'popup-comprehensive.png'), animations: 'disabled' });
    await page.locator('#stop-discovery').click();
    await page.locator('#start-discovery').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#start-discovery').getAttribute('aria-checked'), 'false');
    await page.locator('#start-discovery').click();
    await page.locator('#disable-discovery').click();
    await page.locator('#enable-discovery').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#discovery-settings').evaluate(element => element === document.activeElement), true);
    assert.equal(await page.locator('.quality-option').count(), 3);
    const quality = page.locator('#quality-presets input:checked');
    const options = page.locator('#picker-dialog .picker-option');
    const selectedQuality = await quality.inputValue();
    await page.locator('#quality-more').click();
    assert.equal(await options.count(), 5);
    assert.equal(await page.locator('#picker-dialog .picker-option[aria-pressed=true]').getAttribute('value'), selectedQuality);
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#quality-more').evaluate(button => document.activeElement === button));
    assert.equal(await quality.inputValue(), selectedQuality);
    const requestsBeforeSwitch = await page.evaluate(() => window.actions.filter(action => action.action === 'analyze').length);
    await page.getByRole('button', { name: 'Switch to English' }).click();
    assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
    assert.match(await page.locator('#download').innerText(), /^Download video/);
    assert.equal(await quality.inputValue(), selectedQuality);
    assert.equal(await page.evaluate(() => window.actions.filter(action => action.action === 'analyze').length), requestsBeforeSwitch);
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.equal(await page.locator('#brand img').evaluate(element => element.complete && element.naturalWidth > 0), true);
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.getByRole('switch', { name: 'الوضع الداكن' }).click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    assert.equal(await page.evaluate(() => localStorage.getItem('mock-theme')), 'light');
    await page.reload();
    await page.locator('#video').waitFor({ state: 'visible' });
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    assert.equal(await page.getByRole('switch').getAttribute('aria-checked'), 'false');
    await page.getByRole('switch').focus();
    await page.keyboard.press('Space');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.locator('#tab-video').focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.locator('#tab-downloads').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#empty').isVisible(), true);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#tab-video').getAttribute('aria-selected'), 'true');
    await page.evaluate(() => { window.testMode = 'unsafe-title'; });
    await page.locator('#refresh').click();
    assert.match(await page.locator('#title').innerText(), /<script>/);
    assert.equal(await page.locator('#title script').count(), 0);
    await page.setViewportSize({ width: 400, height: 600 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
    await page.evaluate(() => { window.testMode = 'ready'; });
    await page.locator('#refresh').click();
    await page.locator('#video').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#destination-path').inputValue(), 'C:\\Videos');
    await page.evaluate(() => { window.folderOutcome = 'cancel'; });
    await page.locator('#choose-folder').click();
    await page.waitForFunction(() => !document.getElementById('choose-folder').disabled);
    assert.equal(await page.locator('#destination-path').inputValue(), 'C:\\Videos');
    await page.evaluate(() => { window.folderOutcome = 'error'; });
    await page.locator('#choose-folder').click();
    await page.waitForFunction(() => document.getElementById('notice').textContent.includes('not writable'));
    assert.equal(await page.locator('#download').isEnabled(), true);
    await page.evaluate(() => { window.folderOutcome = 'selected'; });
    await page.locator('#choose-folder').click();
    await page.waitForFunction(() => document.getElementById('destination-path').value.startsWith('D:'));
    const downloadBounds = await page.locator('#download').boundingBox();
    const mainBounds = await page.locator('#main-content').boundingBox();
    assert.ok(downloadBounds.y + downloadBounds.height <= mainBounds.y + mainBounds.height, 'The primary action must fit without scrolling.');
    const title = await page.locator('#title').innerText();
    await page.locator('#title').evaluate(element => { element.textContent = 'فيديو طويل العنوان لاختبار عرض سطرين داخل نافذة الإضافة مع بقاء زر التحميل ظاهرًا وسهل الاستخدام'; });
    const longTitleAction = await page.locator('#download').boundingBox();
    assert.ok(longTitleAction.y + longTitleAction.height <= mainBounds.y + mainBounds.height, 'A two-line title must not push the download button out of view.');
    await page.locator('#title').evaluate((element, value) => { element.textContent = value; }, title);
    await page.locator('body').screenshot({ path: path.join(artifacts, 'popup-ready.png'), animations: 'disabled' });
    await page.locator('body').screenshot({ path: path.join(artifacts, 'popup-ready-dark.png'), animations: 'disabled' });
    async function checkContrast() {
      const values = await page.evaluate(() => {
        function luminance(value) {
          const rgb = value.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => v / 255);
          return rgb.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((total, v, i) => total + v * [.2126, .7152, .0722][i], 0);
        }
        function contrast(foreground, background) {
          const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
          return (values[0] + .05) / (values[1] + .05);
        }
        const body = getComputedStyle(document.body);
        const action = getComputedStyle(document.getElementById('download'));
        const tile = document.querySelector('.quality-option:not(:has(:checked))');
        const label = getComputedStyle(tile.querySelector('small'));
        return { body: contrast(body.color, body.backgroundColor), action: contrast(action.color, action.backgroundColor), secondary: contrast(label.color, getComputedStyle(tile).backgroundColor) };
      });
      for (const [name, ratio] of Object.entries(values)) assert.ok(ratio >= 4.5, name + ' contrast must be at least 4.5:1, got ' + ratio);
    }
    await checkContrast();
    await page.getByRole('switch').click();
    await page.locator('body').screenshot({ path: path.join(artifacts, 'popup-ready-light.png'), animations: 'disabled' });
    await checkContrast();
    assert.match(await page.locator('.quality-option:has(:checked) small').innerText(), /85(?:\.0)? MB/);
    assert.doesNotMatch(await page.locator('.quality-option:has(input[value="480"])').innerText(), /≈|[MG]B/);
    await page.locator('.quality-option:has(input[value="480"])').click();
    assert.equal(await quality.inputValue(), '480');
    for (const id of ['360', '1080-webm']) {
      await page.locator('#quality-more').click();
      await page.locator(`#picker-dialog .picker-option[value="${id}"]`).click();
      assert.ok(await page.locator('#picker-dialog').isHidden());
      assert.equal(await quality.inputValue(), id, 'The selected quality must always have a visible tile.');
      assert.equal(await page.locator('.quality-option').count(), 3);
    }
    assert.match(await page.locator('#download').innerText(), /WEBM/i);
    await page.locator('input[value="720"]').focus();
    await page.keyboard.press('Space');
    assert.equal(await quality.inputValue(), '720');
    await page.locator('#download').click();
    await page.locator('.job').waitFor();
    assert.equal(await page.evaluate(() => window.actions.find(action => action.action === 'download').choice), '720');
    assert.equal(await page.locator('#tab-downloads').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#downloads-count').innerText(), '1');
    assert.match(await page.locator('.job-percent').innerText(), /45%/);
    await page.getByRole('button', { name: 'Switch to English' }).click();
    assert.equal(await page.locator('.job-status').innerText(), 'Downloading');
    assert.equal(await page.locator('.job-percent').innerText(), '45%');
    assert.equal(await page.locator('#tab-downloads').getAttribute('aria-selected'), 'true');
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    assert.equal(await page.locator('.job-destination').innerText(), 'D:\\الفيديوهات المختارة');
    await page.locator('.cancel').focus();
    await page.evaluate(() => window.progressJob(55));
    assert.equal(await page.locator('.cancel').evaluate(element => element === document.activeElement), true, 'Progress updates must preserve the focused action.');
    assert.equal(await page.locator('.job-percent').innerText(), '55%');
    await page.screenshot({ path: path.join(artifacts, 'popup-downloading.png'), fullPage: true, animations: 'disabled' });
    await page.getByRole('switch').click();
    await page.screenshot({ path: path.join(artifacts, 'popup-downloads-dark.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'إيقاف مؤقت' }).click();
    assert.equal(await page.locator('.job-status').innerText(), 'متوقف مؤقتًا');
    assert.equal(await page.locator('.job-percent').innerText(), '55%');
    assert.equal(await page.locator('.job-speed').innerText(), '22.0 MB / 40.0 MB');
    assert.equal(await page.locator('#downloads-count').innerText(), '1');
    await page.screenshot({ path: path.join(artifacts, 'popup-paused.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'Switch to English' }).click();
    assert.equal(await page.locator('.job-status').innerText(), 'Paused');
    await page.setViewportSize({ width: 320, height: 600 });
    assert.ok(await page.locator('.job-transfer').evaluate(row => row.scrollWidth <= row.clientWidth));
    await page.setViewportSize({ width: 400, height: 600 });
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Keep download');
    await page.keyboard.press('Escape');
    await page.locator('#discard-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.actions.some(action => action.action === 'cancel')), false);
    await page.evaluate(() => { window.refuseResume = window.holdResume = true; });
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    await page.waitForFunction(() => typeof window.releaseResume === 'function');
    assert.equal(await page.locator('.job-status').innerText(), 'Checking the file and source…');
    assert.ok(await page.locator('.pause-resume').isHidden());
    assert.ok(await page.locator('.cancel').isDisabled());
    await page.keyboard.press('Enter');
    await page.evaluate(() => { window.releaseResume(); window.holdResume = false; });
    await page.locator('.job-error').waitFor({ state: 'visible' });
    assert.match(await page.locator('.job-error').innerText(), /stays paused/);
    assert.deepEqual(await page.evaluate(() => window.actions.filter(action => ['pause', 'resume'].includes(action.action))),
      [{ action: 'pause', jobId: 'job1' }, { action: 'resume', jobId: 'job1' }]);
    assert.equal(await page.evaluate(() => window.actions.filter(action => action.action === 'download').length), 1);
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    assert.match(await page.locator('.job-error').innerText(), /هيفضل متوقف/);
    await page.evaluate(() => { window.refuseResume = false; });
    await page.getByRole('button', { name: 'استكمال', exact: true }).click();
    assert.equal(await page.locator('.job-status').innerText(), 'جارٍ التحميل');
    assert.ok(await page.locator('.job-error').isHidden());
    await page.locator('.cancel').click();
    await page.locator('#discard-dialog button[value="keep"]').click();
    assert.equal(await page.evaluate(() => window.actions.some(action => action.action === 'cancel')), false);
    await page.locator('#tab-video').click();
    await page.locator('#choose-folder').click();
    await page.waitForFunction(() => document.getElementById('destination-path').value.startsWith('E:'));
    await page.evaluate(() => window.completeJob());
    await page.locator('#tab-downloads').click();
    assert.ok(await page.locator('#downloads-count').isHidden());
    await page.locator('.open-job').click();
    assert.equal(await page.evaluate(() => window.actions.filter(action => action.action === 'openFolder').at(-1).jobId), 'job1');
    assert.equal(await page.locator('.job-destination').innerText(), 'D:\\الفيديوهات المختارة');
    await page.locator('#tab-video').click();
    await page.locator('#download').click();
    assert.ok(await page.locator('.pause-resume').isHidden(), 'Unsupported transfers must not expose Pause.');
    await page.locator('.cancel').click();
    assert.match(await page.locator('.job-status').innerText(), /تم الإلغاء/);
    await page.locator('#tab-video').click();
    await page.evaluate(() => { window.currentTab = { id: 1, url: 'https://www.facebook.com/reel/new-video' }; });
    await page.locator('#refresh').click();
    await page.waitForFunction(() => document.getElementById('site').textContent === 'www.facebook.com' && !document.getElementById('video').hidden);
    assert.equal(await page.evaluate(() => window.actions.filter(action => action.action === 'analyze').at(-1).url), 'https://www.facebook.com/reel/new-video');
    await page.evaluate(() => { window.currentTab.url = 'https://www.facebook.com/reel/another-video'; });
    await page.locator('#refresh').click();
    await page.waitForFunction(() => !document.getElementById('video').hidden);
    assert.equal(await page.evaluate(() => window.actions.filter(action => action.action === 'analyze').at(-1).url), 'https://www.facebook.com/reel/another-video');
    await page.evaluate(() => { window.currentTab.url = 'https://www.facebook.com/slow-video'; });
    await page.locator('#refresh').click();
    await page.waitForFunction(() => typeof window.releaseSlowAnalysis === 'function');
    assert.ok(await page.locator('#scanning').isVisible());
    assert.ok(await page.locator('#download').isDisabled());
    await page.evaluate(() => { window.currentTab.url = 'https://www.facebook.com/latest-video'; });
    await page.locator('#refresh').click();
    await page.waitForFunction(() => document.getElementById('title').textContent === 'Latest video');
    await page.evaluate(async () => {
      window.releaseSlowAnalysis();
      window.releaseInitialPreparation();
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    assert.equal(await page.locator('#title').innerText(), 'Latest video');
    assert.ok(await page.locator('#video').isVisible(), 'A late cached snapshot must not clear a new video.');
    await page.evaluate(() => { window.testMode = 'legacy'; document.getElementById('setup').hidden = false; });
    await page.locator('#reconnect').click();
    await page.locator('#helper-update').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#choose-folder').isDisabled(), true);
    assert.equal(await page.locator('#folder').isDisabled(), true);
    assert.match(await page.locator('#helper-update').innerText(), /Update.cmd/);
    await page.screenshot({ path: path.join(artifacts, 'popup-update-dark.png'), animations: 'disabled' });
    await page.evaluate(() => { window.bootstrapJobs = [{ id: 'active', status: 'downloading' }]; });
    await page.locator('#activate-update').click();
    await page.waitForFunction(() => document.getElementById('notice').textContent.includes('انتظر انتهاء'));
    assert.equal(await page.evaluate(() => !!window.updateActivated), false);
    await page.evaluate(() => { window.bootstrapJobs = []; });
    await page.locator('#activate-update').click();
    await page.waitForFunction(() => window.updateActivated === true);
    await page.evaluate(() => { window.testMode = 'ready'; document.getElementById('setup').hidden = false; });
    await page.locator('#reconnect').click();
    await page.locator('#helper-update').waitFor({ state: 'hidden' });
    await page.locator('#video').waitFor({ state: 'visible' });
    await page.evaluate(() => { window.testMode = 'unsupported'; });
    await page.locator('#refresh').click();
    await page.waitForFunction(() => document.getElementById('notice').textContent.includes('No downloadable'));
    assert.equal(await page.locator('#video').isVisible(), false);
    await page.screenshot({ path: path.join(artifacts, 'popup-error.png'), fullPage: true });
    await page.evaluate(() => { window.testMode = 'player'; window.currentTab.url = 'https://courses.example.com/lesson'; });
    await page.locator('#refresh').click();
    await page.locator('#scan-player').waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(artifacts, 'popup-player.png'), animations: 'disabled' });
    await page.locator('#scan-player').click();
    await page.waitForFunction(() => document.getElementById('notice').textContent.includes('لم يتم السماح'));
    assert.deepEqual(await page.evaluate(() => window.requestedOrigins), ['http://*/*', 'https://*/*']);
    await page.evaluate(() => { window.allowFull = true; });
    await page.locator('#scan-player').click();
    await page.locator('#video').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#scan-player').isVisible(), false);
    assert.equal(await page.evaluate(() => window.actions.filter(action => action.action === 'analyze').at(-1).scanPlayer), true);
    const permissionRequests = await page.evaluate(() => window.permissionRequests);
    await page.evaluate(() => { window.currentTab.url = 'https://another.example/video'; });
    await page.locator('#refresh').click();
    await page.locator('#video').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => window.permissionRequests), permissionRequests, 'Saved access must scan a different website automatically without request().');
    assert.equal(await page.evaluate(() => window.actions.filter(action => action.action === 'analyze').at(-1).scanPlayer), true);
    assert.equal(await page.locator('#scan-player').isVisible(), false);
    // Previously saved per-player access is also reused without broadening it.
    await page.evaluate(() => { window.captureState.enabled = false; window.allowPlayer = true; window.currentTab.url = 'https://courses.example.com/second'; });
    await page.locator('#refresh').click();
    await page.locator('#video').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => window.permissionRequests), permissionRequests);
    await page.evaluate(() => { window.testMode = 'multiple'; });
    await page.locator('#refresh').click();
    await page.locator('#source-picker').waitFor({ state: 'visible' });
    await page.locator('#video-source').click();
    assert.equal(await options.count(), 2);
    await page.locator('#picker-dialog .picker-option[value="1"]').click();
    await page.locator('#browser-note').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => window.actions.at(-1).action), 'selectSource');
    assert.equal(await page.locator('#video-source').evaluate(button => button.value), '1');
    assert.match(await page.locator('#browser-note').innerText(), /صفحة الفيديو مفتوحة/);
    await page.locator('#video-source').click();
    await page.evaluate(() => window.publishPreparation({ status: 'ready', media: {
      token: 'video', title: 'Only one player remains', site: 'Generic',
      options: [{ id: '360', height: 360, label: '360p · MP4' }],
    } }));
    assert.ok(await page.locator('#picker-dialog').isHidden(), 'Close the list if a second player disappears.');
    assert.equal(await page.locator('#extractor').innerText(), 'courses.example.com');
    assert.equal(await quality.inputValue(), '360');
    await page.evaluate(() => { window.testMode = 'missing'; });
    // Reconnect through the same initialization path used by the real popup.
    await page.locator('#reconnect').evaluate(element => { element.closest('#setup').hidden = false; });
    await page.locator('#reconnect').click();
    await page.locator('#setup').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.getElementById('connection-label').textContent === 'غير متصل');
    assert.equal(await page.locator('#extension-id').inputValue(), 'abcdefghijklmnopabcdefghijklmnop');
    await page.screenshot({ path: path.join(artifacts, 'popup-setup.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log('Popup current-page refresh, legacy-helper detection, folder actions, quality selection, progress, setup and layout passed.');
    await require('./audio-tracks-browser-test.cjs').run(context, base, artifacts, manifest.version);
    const guide = installExtension(root, path.join(profile, 'VidRush & اسم'), 'D:\\My Videos');
    await page.goto(pathToFileURL(guide.guidePath).href);
    assert.equal(await page.locator('#extension-path').inputValue(), guide.extensionPath);
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.copiedPath = value; } }, configurable: true }); });
    await page.locator('#copy-path').click();
    assert.equal(await page.evaluate(() => window.copiedPath), guide.extensionPath);
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('Clipboard unavailable'); } }, configurable: true }); });
    await page.locator('#copy-path').click();
    assert.match(await page.locator('#copy-status').innerText(), /Ctrl\+C/);
    await page.setViewportSize({ width: 375, height: 850 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
    await page.screenshot({ path: path.join(artifacts, 'setup-guide.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log('Installed setup guide, escaped Unicode paths, copy/fallback actions and narrow layout passed.');

    await page.goto(base + '/popup.html');
    await page.locator('#video').waitFor({ state: 'visible' });
    await page.evaluate(() => localStorage.setItem('restored-jobs', JSON.stringify([{
      id: 'restored', title: 'Restored video', status: 'paused', percent: 73, errorCode: 'INTERRUPTED',
    }])));
    await page.reload();
    await page.locator('#tab-downloads').click();
    await page.locator('.job[data-status="paused"]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.job-percent').innerText(), '73%');
    assert.ok(await page.locator('.job-error').isVisible());
    assert.equal(await page.evaluate(() => window.actions.some(item => ['download', 'resume'].includes(item.action))), false);
    await page.locator('.cancel').click();
    await page.locator('#discard-job').click();
    await page.locator('.job[data-status="cancelled"]').waitFor({ state: 'visible' });
    assert.deepEqual(await page.evaluate(() => window.actions.find(item => item.action === 'cancel')),
      { action: 'cancel', jobId: 'restored', discard: true });
    await page.evaluate(() => localStorage.removeItem('restored-jobs'));
    console.log('Paused progress, explicit resume, unsafe refusal, restoration and confirmed discard passed.');
    if (await page.locator('html').getAttribute('data-theme') !== 'dark') await page.getByRole('switch').click();
    await page.evaluate(() => localStorage.setItem('delay-theme', '1'));
    await page.reload();
    await page.waitForFunction(() => typeof window.releaseThemeRead === 'function');
    await page.getByRole('switch').click();
    await page.evaluate(() => { window.releaseThemeRead(); localStorage.removeItem('delay-theme'); });
    await page.locator('#video').waitFor({ state: 'visible' });
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light', 'A late theme read must not overwrite a newer user choice.');

    // Use the real extension storage, independent of the deterministic helper mock.
    async function openThemePopup(browserContext) {
      const popup = await browserContext.newPage();
      await popup.setViewportSize({ width: 400, height: 600 });
      await popup.addInitScript(() => { chrome.runtime.sendMessage = async () => ({ ok: false, error: 'Theme test without a native companion.' }); });
      await popup.goto('chrome-extension://' + id + '/popup.html');
      await popup.locator('#setup').waitFor({ state: 'visible' });
      assert.equal(await popup.locator('#extension-version').innerText(), 'v' + manifest.version);
      return popup;
    }
    let themePopup = await openThemePopup(context);
    await themePopup.getByRole('switch').click();
    assert.equal(await themePopup.locator('html').getAttribute('data-theme'), 'light');
    await themePopup.waitForFunction(async () => (await chrome.storage.local.get('theme')).theme === 'light');
    await themePopup.getByRole('button', { name: 'Switch to English' }).click();
    await themePopup.getByRole('heading', { name: 'Companion disconnected' }).waitFor();
    await themePopup.locator('#about-button').click();
    const inlineProfile = themePopup.locator('#about-dialog .about-card');
    await inlineProfile.waitFor({ state: 'visible' });
    assert.match(await inlineProfile.innerText(), /Mahmoud Saadallah/);
    const inlineLinks = await inlineProfile.locator('a').evaluateAll(links => links.map(link => link.href));
    await themePopup.screenshot({ path: path.join(artifacts, 'popup-about.png'), animations: 'disabled' });
    const [about] = await Promise.all([
      context.waitForEvent('page'),
      themePopup.getByRole('link', { name: 'About', exact: true }).click(),
    ]);
    await themePopup.keyboard.press('Escape');
    await themePopup.locator('#about-dialog').waitFor({ state: 'hidden' });
    await about.getByRole('heading', { name: 'About VidRush' }).waitFor();
    assert.equal(new URL(about.url()).pathname, '/about.html');
    assert.equal(await about.locator('#about-version').innerText(), 'v' + manifest.version);
    assert.equal(await about.locator('html').getAttribute('data-theme'), 'light');
    const contact = about.getByRole('navigation', { name: 'Get in touch' });
    assert.deepEqual(inlineLinks, await contact.getByRole('link').evaluateAll(links => links.map(link => link.href)));
    assert.deepEqual(await contact.getByRole('link').evaluateAll(links => links.map(link => link.href)), [
      'https://www.linkedin.com/in/mahmoudsaaadallah/',
      'https://www.facebook.com/mahmoudsaaadallah/',
      'mailto:mahmoud.saadallah73@gmail.com',
      'https://github.com/mahmoudSaaadallah',
    ]);
    assert.match(await about.locator('.about-card p').innerText(), /creator of Fullstack Engineering Workflow/);
    for (const width of [375, 768, 1280]) {
      await about.setViewportSize({ width, height: 600 });
      assert.equal(await about.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await about.setViewportSize({ width: 520, height: 520 });
    await about.screenshot({ path: path.join(artifacts, 'about-english.png') });
    await about.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await about.getByRole('heading', { name: 'عن VidRush' }).waitFor();
    await about.getByRole('navigation', { name: 'تواصل معي' }).waitFor();
    assert.match(await about.locator('.about-card p').innerText(), /أنا محمود سعد الله/);
    assert.equal(await about.locator('html').getAttribute('dir'), 'rtl');
    await themePopup.getByRole('heading', { name: 'البرنامج المساعد غير متصل' }).waitFor();
    await about.screenshot({ path: path.join(artifacts, 'about-arabic.png') });
    await about.getByRole('button', { name: 'Switch to English' }).click();
    await about.waitForFunction(async () => (await chrome.storage.local.get('language')).language === 'en');
    await about.close();
    await themePopup.evaluate(() => localStorage.setItem('vidrush-theme', 'dark'));
    await context.close();
    context = await chromium.launchPersistentContext(profile, launchOptions);
    themePopup = await openThemePopup(context);
    assert.equal(await themePopup.locator('html').getAttribute('data-theme'), 'light');
    assert.equal(await themePopup.locator('html').getAttribute('lang'), 'en');
    await themePopup.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await themePopup.waitForFunction(async () => (await chrome.storage.local.get('language')).language === 'ar');
    await themePopup.getByRole('switch').click();
    await themePopup.waitForFunction(async () => (await chrome.storage.local.get('theme')).theme === 'dark');
    await themePopup.close();
    themePopup = await openThemePopup(context);
    assert.equal(await themePopup.locator('html').getAttribute('data-theme'), 'dark');
    console.log('Theme and language persisted across browser restart. Localized About opened without the companion; contact links and responsive layout passed.');
    await context.close();
    await require('./discovery-browser-test.cjs').run(chromium, extensionPath);
    await require('./browser-transfer-browser-test.cjs').run(chromium, extensionPath);
    await require('./analysis-cache-browser-test.cjs').run(chromium, extensionPath);
    await require('./preparation-browser-test.cjs').run(chromium, extensionPath);
    await require('./reels-browser-test.cjs').run(chromium, extensionPath);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await context.close();
    const relative = path.relative(os.tmpdir(), profile);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) fs.rmSync(profile, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
