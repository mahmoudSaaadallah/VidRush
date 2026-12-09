'use strict';

const $ = id => document.getElementById(id);
const { translate, bind: uiText } = vidrushLocale;
let activeTab;
let media;
let analyzing = false;
let connected = false;
let destination = { downloadDir: '', choosingFolder: false };
let folderFeatures = false;
let analysisSequence = 0;
let themeRevision = 0;
let playerOrigins = [];
let capturePoll;
let audioSelections = {};
const SCAN_ORIGINS = ['http://*/*', 'https://*/*'];
const jobElements = new Map();
const cancelling = new Set();

function text(node, value) {
  const next = String(value ?? '');
  if (node.textContent !== next) node.textContent = next;
}

function applyTheme(theme) {
  const value = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = value;
  $('theme-toggle').setAttribute('aria-checked', String(value === 'dark'));
  $('theme-icon').setAttribute('href', value === 'dark' ? '#i-moon' : '#i-sun');
  try { localStorage.setItem('vidrush-theme', value); } catch { /* Optional first-paint cache. */ }
}

async function loadTheme() {
  applyTheme(document.documentElement.dataset.theme);
  const revision = themeRevision;
  try {
    const stored = await chrome.storage.local.get('theme');
    if (revision === themeRevision && ['light', 'dark'].includes(stored.theme)) applyTheme(stored.theme);
  } catch { /* A missing setting never blocks the downloader. */ }
}

function setTab(name, focus = false) {
  for (const key of ['video', 'downloads']) {
    const selected = key === name;
    $('tab-' + key).setAttribute('aria-selected', String(selected));
    $('tab-' + key).tabIndex = selected ? 0 : -1;
    $('panel-' + key).hidden = !selected;
  }
  $('main-content').scrollTop = 0;
  if (focus) $('tab-' + name).focus();
}

function renderDestination(value) {
  destination = { ...destination, ...value };
  $('destination-path').value = destination.downloadDir || '';
  $('destination-path').title = destination.downloadDir || '';
  $('folder').title = destination.downloadDir || '';
  $('choose-folder').disabled = !connected || !folderFeatures || destination.choosingFolder;
  uiText($('choose-folder'), destination.choosingFolder ? 'مفتوح…' : 'تغيير');
  $('destination').setAttribute('aria-busy', String(destination.choosingFolder));
  $('download').disabled = !connected || !media || destination.choosingFolder;
  if (!media) {
    const downloadSpan = $('download')?.querySelector('span');
    if (downloadSpan) uiText(downloadSpan, 'تحميل الفيديو');
  }
}

async function call(action, data = {}) {
  const response = await chrome.runtime.sendMessage({ action, ...data });
  if (!response?.ok) {
    const error = new Error(response?.error || 'تعذّر إكمال الطلب. أعد المحاولة.');
    error.playerOrigins = response?.playerOrigins || [];
    throw error;
  }
  return response.data;
}

function notice(value, type = '') {
  uiText($('notice'), value);
  $('notice').className = 'notice ' + type;
  $('notice').hidden = !value;
}

function bytes(value) {
  if (!value) return '';
  const unit = value >= 1024 ** 3 ? 'GB' : 'MB';
  return (value / (unit === 'GB' ? 1024 ** 3 : 1024 ** 2)).toFixed(1) + ' ' + unit;
}

function qualityTitle(choice) {
  return choice.height ? choice.height + 'p' : choice.label.match(/\d+p/)?.[0] || translate('الأصلية');
}

function saveAudioSelection() {
  if (!media?.audioTracks?.length) return;
  const selection = { audioTrackId: $('audio-track').value, choiceId: $('quality').value };
  delete audioSelections[media.token];
  audioSelections[media.token] = selection;
  audioSelections = Object.fromEntries(Object.entries(audioSelections).slice(-32));
  void chrome.storage.session.set({ audioSelections }).catch(() => {});
}

function audioTrackLabel(track) {
  let name = track.language || translate('لغة غير محددة');
  if (track.language) {
    try { name = new Intl.DisplayNames([document.documentElement.lang], { type: 'language' }).of(track.language.replace(/-desc$/i, '').replaceAll('_', '-')) || track.label; }
    catch { name = track.label; }
  }
  const details = [track.isDescriptive && translate('وصف صوتي'), track.isOriginal ? translate('الأصلي') : track.isDefault && translate('الافتراضي من المصدر')];
  return [name, ...details.filter(Boolean)].join(' · ');
}

function renderAudioTracks(preferredId) {
  const tracks = media.audioTracks || [];
  $('audio-track').replaceChildren();
  for (const track of tracks) {
    const option = document.createElement('option');
    option.value = track.id; option.textContent = audioTrackLabel(track);
    $('audio-track').append(option);
  }
  const selectedId = tracks.some(track => track.id === preferredId) ? preferredId : media.defaultAudioTrackId;
  $('audio-track').value = selectedId || tracks[0]?.id || '';
  $('audio-picker').hidden = media.browser || !tracks.length || (tracks.length === 1 && !tracks[0].language);
  $('audio-track').disabled = tracks.length < 2;
  uiText($('audio-hint'), tracks.some(track => track.isOriginal)
    ? 'اختار لغة الصوت للملف اللي هيتحمّل.' : 'المصدر لم يحدّد التراك الأصلي. اختار اللغة المناسبة.');
}

function updateQuality() {
  const selected = media?.options.find(option => option.id === $('quality').value);
  if (!selected) return;
  for (const input of $('quality-presets').querySelectorAll('input')) input.checked = input.value === selected.id;
  const container = selected.container?.toUpperCase() || selected.label.match(/\b(MP4|MKV|WEBM)\b/i)?.[0] || '';
  const fps = selected.fps || Number(selected.label.match(/(\d+) fps/)?.[1]);
  const details = [container, fps ? fps + ' fps' : '', selected.bytes ? '≈ ' + bytes(selected.bytes) : ''].filter(Boolean);
  text($('quality-details'), details.join(' · ') || selected.label);
  const title = qualityTitle(selected);
  const track = media.audioTracks?.find(track => track.id === selected.audioTrackId);
  uiText($('audio-note'), track?.language ? audioTrackLabel(track) : media.browser ? 'الملف حسب المصدر' : 'الصوت مضمّن');
  const downloadSpan = $('download')?.querySelector('span');
  if (downloadSpan) uiText(downloadSpan, title ? 'تحميل الفيديو ({quality})' : 'تحميل الفيديو', { quality: title });
}

function renderQualities(preferred) {
  const choices = media.audioTracks?.length ? media.options.filter(choice => choice.audioTrackId === $('audio-track').value) : media.options;
  $('quality').replaceChildren();
  $('quality-presets').replaceChildren();
  const presets = [];
  const resolutions = new Set();
  for (const choice of choices) {
    const option = document.createElement('option');
    option.value = choice.id;
    option.textContent = choice.label + (choice.bytes ? ' · ≈ ' + bytes(choice.bytes) : '');
    $('quality').append(option);
    const title = qualityTitle(choice);
    if (presets.length < 3 && !resolutions.has(title)) {
      resolutions.add(title);
      presets.push(choice);
    }
  }
  for (const choice of presets) {
    const label = document.createElement('label');
    label.className = 'quality-option';
    label.title = choice.label;
    const input = document.createElement('input');
    input.type = 'radio'; input.name = 'quality-preset'; input.value = choice.id;
    input.setAttribute('aria-label', choice.label);
    const caption = document.createElement('span');
    caption.textContent = qualityTitle(choice);
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'icon'); icon.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-check'); icon.append(use);
    label.append(input, caption, icon);
    input.addEventListener('change', () => { $('quality').value = choice.id; updateQuality(); saveAudioSelection(); });
    $('quality-presets').append(label);
  }
  $('quality-presets').style.setProperty('--quality-count', Math.max(1, presets.length));
  $('quality-more').hidden = choices.length === presets.length;
  $('quality-more').open = false;
  $('quality').value = (choices.find(choice => choice.id === preferred?.id)
    || choices.find(choice => choice.height === preferred?.height && choice.fps === preferred?.fps && choice.container === preferred?.container)
    || choices[0])?.id || '';
  updateQuality();
}

function showMedia(result) {
  const previousChoice = media?.token === result.token ? $('quality').value : null;
  const previousTrack = media?.token === result.token ? $('audio-track').value : null;
  media = result;
  const saved = audioSelections[media.token];
  $('browser-note').hidden = !media.browser;
  uiText($('audio-note'), media.browser ? 'الملف حسب المصدر' : 'الصوت مضمّن');
  text($('title'), media.title); $('title').title = media.title;
  text($('extractor'), media.site);
  text($('duration'), media.duration ? Math.floor(media.duration / 60) + ':' + String(Math.floor(media.duration % 60)).padStart(2, '0') : '');
  $('video-source').replaceChildren();
  for (const source of media.detectedSources || []) {
    const option = document.createElement('option');
    option.value = source.index;
    const [kind, ...details] = source.label.split(' · ');
    option.textContent = Number.isInteger(source.index) || source.label === 'فيديو جاهز'
      ? [translate(kind), ...details].join(' · ') : source.label;
    $('video-source').append(option);
  }
  $('video-source').value = String(media.sourceIndex ?? 0);
  $('source-picker').hidden = (media.detectedSources?.length || 0) < 2;
  renderAudioTracks(previousTrack || saved?.audioTrackId);
  renderQualities(media.options.find(choice => choice.id === (previousChoice || saved?.choiceId)));
  $('video').hidden = false; showPlaceholder(false);
}

function showPreparation(state) {
  if (!state?.status) return;
  if (state.media?.options?.length) {
    showMedia(state.media); notice(''); renderDestination(destination);
    return;
  }
  media = null; $('video').hidden = true; renderDestination(destination);
  if (state.status === 'queued' || state.status === 'analyzing') {
    showPlaceholder(false); notice('جارٍ تجهيز الجودات في الخلفية…');
  } else {
    showPlaceholder(true);
    uiText($('placeholder-message'), 'شغّل الفيديو داخل الصفحة لاكتشافه تلقائيًا.');
    notice(state.status === 'error' ? state.error : '', state.status === 'error' ? 'error' : '');
  }
}

async function refreshCaptureState() {
  const status = await call('captureStatus', { tabId: activeTab?.id });
  $('enable-discovery').hidden = status.enabled;
  $('start-discovery').hidden = !status.enabled || status.active;
  $('stop-discovery').hidden = !status.active;
  $('disable-discovery').hidden = !status.enabled;
  uiText($('capture-status'), status.active ? 'التجهيز التلقائي شغال · الفيديوهات الجاهزة: {count}' : status.enabled ? 'التجهيز التلقائي متوقف. اضغط تشغيل لاستئنافه.' : 'الفحص الشامل غير مفعّل.', { count: status.count });
}

function createJob(job) {
  const article = $('job-template').content.firstElementChild.cloneNode(true);
  vidrushLocale.register(article);
  article.dataset.jobId = job.id;
  const cancel = article.querySelector('.cancel');
  cancel.addEventListener('click', async () => {
    cancelling.add(job.id); cancel.disabled = true;
    try { await call('cancel', { jobId: job.id }); }
    catch (error) { notice(error.message, 'error'); }
    finally { cancelling.delete(job.id); cancel.disabled = false; }
  });
  const open = article.querySelector('.open-job');
  open.addEventListener('click', async () => {
    open.disabled = true;
    try { await call('openFolder', { jobId: job.id }); }
    catch (error) { notice(error.message, 'error'); }
    finally { open.disabled = !folderFeatures; }
  });
  return article;
}

function renderJobs(values) {
  const jobs = Array.isArray(values) ? values : [];
  $('empty').hidden = jobs.length > 0;
  text($('downloads-count'), jobs.length);
  $('downloads-count').hidden = jobs.length === 0;
  uiText($('tab-downloads'), jobs.length ? 'التحميلات، {count}' : 'التحميلات', { count: jobs.length }, 'aria-label');
  const retained = new Set(jobs.map(job => job.id));
  for (const [id, node] of jobElements) {
    if (!retained.has(id)) { node.remove(); jobElements.delete(id); }
  }
  for (const [index, job] of [...jobs].reverse().entries()) {
    let article = jobElements.get(job.id);
    if (!article) { article = createJob(job); jobElements.set(job.id, article); }
    if ($('jobs').children[index] !== article) $('jobs').insertBefore(article, $('jobs').children[index] || null);
    article.dataset.status = job.status;
    const active = ['downloading', 'processing'].includes(job.status);
    const labels = { downloading: 'جارٍ التحميل', processing: 'دمج الصوت والفيديو…', completed: 'اكتمل التحميل', cancelled: 'تم الإلغاء', failed: 'تعذّر التحميل' };
    text(article.querySelector('.job-title'), job.title);
    article.querySelector('.job-title').title = job.title;
    text(article.querySelector('.job-quality'), job.quality);
    uiText(article.querySelector('.job-status'), labels[job.status] || job.status);
    text(article.querySelector('.job-percent'), job.status === 'downloading' ? (job.percent || 0) + '%' : '');
    const progress = article.querySelector('progress');
    progress.hidden = !active;
    progress.value = job.percent || 0;
    article.querySelector('.job-icon use').setAttribute('href', job.status === 'completed' ? '#i-check' : '#i-film');
    article.querySelector('.job-transfer').hidden = !active;
    text(article.querySelector('.job-speed'), job.status === 'downloading' && job.speed ? bytes(job.speed) + '/s' : '');
    const hasEta = job.status === 'downloading' && Number.isFinite(job.eta);
    const inMinutes = job.eta >= 60;
    uiText(article.querySelector('.job-eta'), hasEta ? (inMinutes ? 'باقي {count} دقيقة' : 'باقي {count} ثانية') : '',
      hasEta ? { count: Math.max(0, Math.ceil(job.eta / (inMinutes ? 60 : 1))) } : undefined);
    const cancel = article.querySelector('.cancel');
    cancel.hidden = !active;
    cancel.disabled = cancelling.has(job.id);
    const location = article.querySelector('.job-destination');
    text(location, job.downloadDir || '');
    location.title = job.downloadDir || '';
    const open = article.querySelector('.open-job');
    open.hidden = job.status !== 'completed';
    open.disabled = !folderFeatures;
    const error = article.querySelector('.job-error');
    error.hidden = !job.error;
    uiText(error, job.error || '');
  }
}

function showPlaceholder(show) {
  $('video-placeholder').hidden = !show;
}

function renderSite() {
  let label;
  try { label = new URL(activeTab.url).hostname; }
  catch { label = 'افتح صفحة الفيديو'; }
  uiText($('site'), label);
}

async function analyze(refresh = false, scanPlayer = false) {
  let tab;
  try { [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); }
  catch (error) { notice(error.message, 'error'); return; }
  if (analyzing && tab?.id === activeTab?.id && tab?.url === activeTab?.url) return;
  const sequence = ++analysisSequence;
  activeTab = tab;
  renderSite();
  let prepared;
  if (!refresh) prepared = await call('preparation', { tabId: tab?.id, url: tab?.url }).catch(() => null);
  if (sequence !== analysisSequence) return;
  if (prepared?.media) showPreparation(prepared);
  else media = null;
  playerOrigins = [];
  uiText($('placeholder-message'), 'افتح صفحة فيديو لعرض الجودات المتاحة.');
  $('scan-player').hidden = true;
  $('scan-hint').hidden = true;
  $('video').hidden = !media;
  showPlaceholder(false);
  renderDestination(destination);
  if (!activeTab?.url || !/^https?:\/\//i.test(activeTab.url)) {
    analyzing = false;
    $('refresh').setAttribute('aria-busy', 'false');
    showPlaceholder(true);
    notice('افتح صفحة فيديو على موقع ويب، ثم اضغط تحديث.', 'error');
    return;
  }
  analyzing = true;
  $('refresh').disabled = !connected;
  $('refresh').setAttribute('aria-busy', 'true');
  if (!media) notice('جارٍ تجهيز الجودات في الخلفية…');
  try {
    const selection = { tabId: activeTab.id, url: activeTab.url };
    let result;
    try { result = await call('analyze', { ...selection, refresh, scanPlayer }); }
    catch (error) {
      // Chrome keeps optional grants across popup openings. Reuse them without
      // request(), and give a newly loaded/authorized player one automatic retry.
      const allowed = await chrome.permissions.contains({ origins: SCAN_ORIGINS }) ||
        error.playerOrigins?.length && await chrome.permissions.contains({ origins: error.playerOrigins });
      if (scanPlayer || !allowed || sequence !== analysisSequence) throw error;
      notice('جارٍ فحص المشغّل تلقائيًا…');
      await new Promise(resolve => setTimeout(resolve, 1500));
      if (sequence !== analysisSequence) return;
      result = await call('analyze', { ...selection, refresh: true, scanPlayer: true });
    }
    if (sequence !== analysisSequence) return;
    showMedia(result);
    notice('');
  } catch (error) {
    if (sequence === analysisSequence) {
      playerOrigins = error.playerOrigins || [];
      if (playerOrigins.length) uiText($('placeholder-message'), 'الفيديو موجود داخل مشغّل مضمّن في الصفحة.');
      $('scan-player').hidden = !playerOrigins.length;
      $('scan-hint').hidden = !playerOrigins.length;
      notice(playerOrigins.length ? 'فعّل الفحص التلقائي مرة واحدة للوصول إلى المشغّلات المضمّنة، ثم هنفحصها تلقائيًا.' : error.message, playerOrigins.length ? '' : 'error'); showPlaceholder(true);
    }
  } finally {
    if (sequence === analysisSequence) {
      analyzing = false;
      $('refresh').disabled = !connected;
      $('refresh').setAttribute('aria-busy', 'false');
      renderDestination(destination);
    }
  }
}

async function initialize() {
  $('reconnect').disabled = true;
  notice('جارٍ الاتصال بالبرنامج المساعد…');
  void call('preparation', { tabId: activeTab?.id, url: activeTab?.url }).then(showPreparation).catch(() => {});
  try {
    const { companion, jobs } = await call('bootstrap');
    connected = true;
    folderFeatures = companion.capabilities?.folderPicker === true && companion.capabilities?.openFolder === true;
    const helperCurrent = folderFeatures && companion.capabilities?.audioTracks === true;
    $('helper-update').hidden = helperCurrent;
    uiText($('connection-label'), helperCurrent ? 'متصل' : 'يحتاج تحديث');
    $('connection').className = helperCurrent ? 'badge connected' : 'badge needs-update';
    $('folder').disabled = !folderFeatures;
    $('refresh').disabled = false;
    $('setup').hidden = true;
    text($('version'), companion.version ? 'v' + companion.version : '');
    renderDestination({ downloadDir: companion.downloadDir, choosingFolder: !!companion.choosingFolder });
    renderJobs(jobs);
    await analyze();
  } catch (error) {
    connected = false;
    folderFeatures = false;
    analysisSequence++;
    analyzing = false;
    media = null;
    $('video').hidden = true;
    $('helper-update').hidden = true;
    showPlaceholder(false);
    uiText($('connection-label'), 'غير متصل');
    $('connection').className = 'badge';
    $('folder').disabled = true;
    $('refresh').disabled = true;
    $('refresh').setAttribute('aria-busy', 'false');
    $('setup').hidden = false;
    renderDestination({ choosingFolder: false });
    notice(error.message, 'error');
  } finally { $('reconnect').disabled = false; }
}

$('extension-id').value = chrome.runtime.id;
text($('extension-version'), 'v' + chrome.runtime.getManifest().version);
vidrushLocale.onChange(() => {
  if (!media || $('video').hidden) return;
  const expanded = $('quality-more').open;
  showMedia(media);
  $('quality-more').open = expanded;
});
$('theme-toggle').addEventListener('click', () => {
  themeRevision++;
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(theme);
  chrome.storage.local.set({ theme }).catch(() => notice('تعذّر حفظ اختيار المظهر. جرّب مرة أخرى.', 'error'));
});
for (const name of ['video', 'downloads']) {
  $('tab-' + name).addEventListener('click', () => setTab(name));
  $('tab-' + name).addEventListener('keydown', event => {
    const names = ['video', 'downloads'];
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : (names.indexOf(name) + 1) % 2;
    setTab(names[index], true);
  });
}
$('back-to-video').addEventListener('click', () => setTab('video', true));
$('quality').addEventListener('change', () => { updateQuality(); saveAudioSelection(); });
$('audio-track').addEventListener('change', () => {
  const previous = media?.options.find(choice => choice.id === $('quality').value);
  renderQualities(previous);
  saveAudioSelection();
});
$('activate-update').addEventListener('click', async () => {
  $('activate-update').disabled = true;
  try {
    const { jobs } = await call('bootstrap');
    if (jobs.some(job => ['downloading', 'processing'].includes(job.status))) throw new Error('انتظر انتهاء التحميلات الحالية قبل تفعيل التحديث.');
    chrome.runtime.reload();
  } catch (error) { notice(error.message, 'error'); $('activate-update').disabled = false; }
});
$('reconnect').addEventListener('click', () => void initialize());
$('refresh').addEventListener('click', () => void analyze(true));
$('video-source').addEventListener('change', async () => {
  const value = $('video-source').value;
  const sourceIndex = value.startsWith('ready:') ? value : Number(value);
  media = null; renderDestination(destination); $('video-source').disabled = true;
  try {
    const result = await call('selectSource', { tabId: activeTab.id, url: activeTab.url, sourceIndex });
    showMedia(result); notice('');
  } catch (error) { notice(error.message, 'error'); }
  finally { $('video-source').disabled = false; renderDestination(destination); }
});
$('discovery-settings').addEventListener('click', () => {
  $('discovery-dialog').showModal();
  void refreshCaptureState().catch(error => uiText($('capture-status'), error.message));
  capturePoll = setInterval(() => { void refreshCaptureState().catch(() => {}); }, 2000);
});
$('close-discovery').addEventListener('click', () => $('discovery-dialog').close());
$('discovery-dialog').addEventListener('close', () => { clearInterval(capturePoll); $('discovery-settings').focus(); });
async function startCapture() {
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await call('startCapture', { tabId: activeTab?.id, url: activeTab?.url });
  await refreshCaptureState();
}
$('enable-discovery').addEventListener('click', async () => {
  $('enable-discovery').disabled = true;
  try {
    const granted = await chrome.permissions.request({ origins: SCAN_ORIGINS });
    if (!granted) { uiText($('capture-status'), 'لم يتم منح الصلاحية. الفحص الشامل لم يتفعّل.'); return; }
    await startCapture();
    await analyze(true, true);
  } catch (error) { uiText($('capture-status'), error.message); }
  finally { $('enable-discovery').disabled = false; }
});
$('start-discovery').addEventListener('click', () => { void startCapture().catch(error => uiText($('capture-status'), error.message)); });
async function stopCapture() { await call('stopCapture', { tabId: activeTab?.id }); await refreshCaptureState(); }
$('stop-discovery').addEventListener('click', () => { void stopCapture().catch(error => uiText($('capture-status'), error.message)); });
$('disable-discovery').addEventListener('click', async () => {
  $('disable-discovery').disabled = true;
  try {
    await call('stopCapture', { tabId: activeTab?.id });
    const removed = await chrome.permissions.remove({ origins: SCAN_ORIGINS }).catch(() => false);
    await refreshCaptureState();
    if (!removed) uiText($('capture-status'), 'التجهيز التلقائي متوقف. لتغيير وصول المواقع، افتح تفاصيل VidRush في chrome://extensions.');
  }
  catch (error) { uiText($('capture-status'), error.message); }
  finally { $('disable-discovery').disabled = false; }
});
$('scan-player').addEventListener('click', async () => {
  if (!playerOrigins.length) return;
  $('scan-player').disabled = true;
  try {
    // Keep request() in this click handler so Chrome sees the user gesture.
    const granted = await chrome.permissions.request({ origins: SCAN_ORIGINS });
    if (!granted) { notice('لم يتم السماح بفحص المشغّل. تقدر تسمح له من نفس الزر وقت ما تحب.'); return; }
    await startCapture();
    await analyze(true, true);
  } catch (error) { notice(error.message, 'error'); }
  finally { $('scan-player').disabled = false; }
});
$('folder').addEventListener('click', async () => {
  $('folder').disabled = true;
  try { await call('openFolder'); } catch (error) { notice(error.message, 'error'); }
  finally { $('folder').disabled = !folderFeatures; }
});
$('choose-folder').addEventListener('click', async () => {
  renderDestination({ choosingFolder: true });
  notice('اختار المجلد من نافذة Windows، ثم افتح الإضافة مجددًا.');
  try {
    const result = await call('chooseFolder');
    renderDestination(result);
    notice('');
    uiText($('action-status'), result.cancelled ? 'لم يتغيّر مجلد الحفظ.' : 'تم حفظ مكان التحميل.');
  } catch (error) { renderDestination({ choosingFolder: false }); notice(error.message, 'error'); }
});
$('download').addEventListener('click', async () => {
  if (!media) return;
  $('download').disabled = true;
  try {
    await call('download', { token: media.token, choice: $('quality').value });
    setTab('downloads', true);
    notice('بدأ التحميل. تقدر تقفل النافذة وتسيب Chrome مفتوح.', 'success');
  } catch (error) { notice(error.message, 'error'); }
  finally { renderDestination(destination); }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.jobs) renderJobs(changes.jobs.newValue || []);
  if (area === 'session' && changes.destination) renderDestination(changes.destination.newValue || {});
  if (area === 'session' && changes.preparations) {
    const state = changes.preparations.newValue?.[activeTab?.id];
    if (state) showPreparation(state);
    else if (media) showPreparation({ status: 'waiting' });
  }
});
(async () => {
  await Promise.all([
    loadTheme(),
    vidrushLocale.initialize(() => notice('تعذّر حفظ اختيار اللغة. جرّب مرة أخرى.', 'error')),
  ]);
  const stored = await chrome.storage.session.get(['jobs', 'audioSelections']);
  audioSelections = stored.audioSelections || {};
  renderJobs(stored.jobs || []);
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  renderSite();
  await initialize();
})().catch(error => notice(error.message, 'error'));
