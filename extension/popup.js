'use strict';

const $ = id => document.getElementById(id);
const { translate, bind: uiText } = vidrushLocale;
let activeTab;
let media;
let selectedQuality;
let startingDownload = false;
let analyzing = false;
let connected = false;
let destination = { downloadDir: '', choosingFolder: false };
let folderFeatures = false;
let pauseResume = false;
let analysisSequence = 0;
let themeRevision = 0;
let playerOrigins = [];
let capturePoll;
let audioSelections = {};
const SCAN_ORIGINS = ['http://*/*', 'https://*/*'];
const jobElements = new Map();

function text(node, value) {
  const next = String(value ?? '');
  if (node.textContent !== next) node.textContent = next;
}

function applyTheme(theme) {
  const value = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = value;
  $('theme-toggle').setAttribute('aria-checked', String(value === 'dark'));
  $('theme-icon').setAttribute('href', value === 'dark' ? '#i-sun' : '#i-moon');
  uiText($('theme-toggle'), value === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن', undefined, 'title');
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
  $('download').disabled = !connected || !media || !selectedQuality || destination.choosingFolder || startingDownload || $('video-source').disabled;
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
  $('scanning').hidden = type !== 'scanning';
  $('notice').className = type === 'scanning' ? 'sr-only' : 'notice ' + type;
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
  const selection = { audioTrackId: $('audio-track').value, choiceId: selectedQuality.id };
  delete audioSelections[media.token];
  audioSelections[media.token] = selection;
  audioSelections = Object.fromEntries(Object.entries(audioSelections).slice(-32));
  void chrome.storage.session.set({ audioSelections }).catch(() => {});
}

function audioTrackName(track) {
  let name = translate('لغة غير محددة');
  if (track.language) {
    try {
      const language = track.language.replace(/-desc$/i, '').replaceAll('_', '-');
      name = new Intl.DisplayNames([document.documentElement.lang], { type: 'language' }).of(language);
    } catch { name = track.label || track.language; }
  }
  const description = track.isDescriptive && translate('وصف صوتي');
  const sourceDefault = !track.isOriginal && track.isDefault && translate('الافتراضي من المصدر');
  return [name, description, sourceDefault].filter(Boolean).join(' · ');
}

function renderAudioTracks(preferredId) {
  const tracks = media.audioTracks || [];
  const track = tracks.find(item => item.id === preferredId)
    || tracks.find(item => item.id === media.defaultAudioTrackId) || tracks[0];
  const button = $('audio-track');
  button.value = track?.id || '';
  button.disabled = tracks.length < 2;
  $('audio-picker').hidden = media.browser || !track || (tracks.length === 1 && !track.language);
  $('audio-note').hidden = !$('audio-picker').hidden || media.browser;
  text($('audio-language'), track ? audioTrackName(track) : '');
  button.querySelector('.original').hidden = !track?.isOriginal;
  uiText($('audio-hint'), tracks.some(item => item.isOriginal)
    ? 'اختار لغة الصوت للملف اللي هيتحمّل.' : 'المصدر لم يحدّد التراك الأصلي. اختار اللغة المناسبة.');
  button.title = [$('audio-language').textContent, $('audio-hint').textContent].join(' · ');
}

function qualityFormat(choice) {
  const container = choice.container?.toUpperCase() || choice.label.match(/\b(MP4|MKV|WEBM)\b/i)?.[0];
  const fps = choice.fps || Number(choice.label.match(/(\d+) fps/)?.[1]);
  return [container, fps ? fps + ' fps' : ''].filter(Boolean).join(' · ');
}

function estimatedSize(choice) {
  return choice.bytes ? '≈ ' + bytes(choice.bytes).replace('.0 ', ' ') : '';
}

function currentChoices() {
  return media.audioTracks?.length
    ? media.options.filter(choice => choice.audioTrackId === $('audio-track').value)
    : media.options;
}

function selectQuality(choice) {
  selectedQuality = choice;
  text($('quality-details'), qualityFormat(choice));
  uiText($('download'), 'تحميل الفيديو ({quality})', { quality: qualityTitle(choice) }, 'aria-label');
}

function renderQualities(preferred) {
  const choices = currentChoices();
  const selected = choices.find(choice => choice.id === preferred?.id)
    || choices.find(choice => choice.height === preferred?.height && choice.fps === preferred?.fps && choice.container === preferred?.container)
    || choices.find(choice => choice.height === preferred?.height)
    || choices[0];
  if (!selected) throw new Error(translate('لم تظهر جودات قابلة للتحميل بعد.'));

  // Pin an explicit format or lower resolution to its own visible tile.
  const presets = new Map();
  for (const choice of choices) {
    const title = qualityTitle(choice);
    if (!presets.has(title)) presets.set(title, choice);
    if (presets.size === 3) break;
  }
  const selectedTitle = qualityTitle(selected);
  if (!presets.has(selectedTitle)) presets.delete([...presets.keys()].at(-1));
  presets.set(selectedTitle, selected);

  const container = $('quality-presets');
  container.replaceChildren();
  for (const [title, choice] of presets) {
    const label = $('quality-template').content.firstElementChild.cloneNode(true);
    const input = label.querySelector('input');
    label.title = choice.label;
    input.value = choice.id;
    input.checked = selected === choice;
    input.setAttribute('aria-label', [choice.label, estimatedSize(choice)].filter(Boolean).join(' · '));
    text(label.querySelector('strong'), title);
    text(label.querySelector('small'), estimatedSize(choice) || qualityFormat(choice));
    input.addEventListener('change', () => { selectQuality(choice); saveAudioSelection(); });
    container.append(label);
  }
  $('quality-more').hidden = choices.length <= presets.size;
  selectQuality(selected);
}

function sourceLabel(source) {
  const [kind, ...details] = source.label.split(' · ');
  return Number.isInteger(source.index) || source.label === 'فيديو جاهز'
    ? [translate(kind), ...details].join(' · ') : source.label;
}

function showMedia(result) {
  const sameVideo = media?.token === result.token;
  const saved = audioSelections[result.token];
  const previousChoice = sameVideo ? selectedQuality : result.options.find(choice => choice.id === saved?.choiceId);
  const previousTrack = sameVideo ? $('audio-track').value : saved?.audioTrackId;
  if (!sameVideo) $('picker-dialog').close();
  media = result;
  $('browser-note').hidden = !media.browser;
  text($('title'), media.title);
  $('title').title = media.title;
  const youtube = /^youtube$/i.test(media.site);
  const site = !media.site || /^(generic|website|browser video)$/i.test(media.site) ? $('site').textContent : media.site;
  $('youtube').toggleAttribute('hidden', !youtube);
  text($('extractor'), youtube ? 'YouTube' : site);
  $('extractor').title = $('site').textContent;
  text($('duration'), media.duration ? Math.floor(media.duration / 60) + ':' + String(Math.floor(media.duration % 60)).padStart(2, '0') : '');

  const sources = media.detectedSources || [];
  const index = Math.max(0, sources.findIndex(source => source.index === media.sourceIndex));
  $('source-picker').hidden = sources.length < 2;
  $('video-source').value = String(sources[index]?.index ?? 0);
  text($('video-source').querySelector('bdi'), `${index + 1} / ${sources.length}`);
  $('video-source').title = sources[index] ? sourceLabel(sources[index]) : '';
  renderAudioTracks(previousTrack);
  renderQualities(previousChoice);
  $('video').hidden = false;
  showPlaceholder(false);
  if ($('picker-dialog').open) renderPicker();
}

function clearMedia() {
  $('picker-dialog').close();
  media = null;
  selectedQuality = null;
  $('video').hidden = true;
  renderDestination(destination);
}

// The three lists share a modal, with native focus containment and Escape.
function renderPicker() {
  const kind = $('picker-dialog').dataset.kind;
  const audio = kind === 'audio';
  const source = kind === 'source';
  const selected = audio ? $('audio-track').value : source ? $('video-source').value : selectedQuality.id;
  const items = audio ? media.audioTracks : source ? media.detectedSources : currentChoices();
  if (!items || items.length < 2 || (kind === 'quality' && $('quality-more').hidden)) {
    $('picker-dialog').close();
    return;
  }
  const list = $('picker-options');
  text($('picker-title'), translate(audio ? 'المسار الصوتي' : source ? 'اختيار الفيديو المكتشف' : 'كل الجودات'));
  $('picker-note').hidden = !audio || items.some(track => track.isOriginal);
  text($('picker-note'), $('audio-hint').textContent);
  const focused = list.contains(document.activeElement) ? document.activeElement.value : null;
  list.replaceChildren();
  for (const item of items) {
    const button = $('picker-template').content.firstElementChild.cloneNode(true);
    button.value = source ? String(item.index) : item.id;
    button.setAttribute('aria-pressed', String(selected === button.value));
    const label = audio ? audioTrackName(item) : source ? sourceLabel(item) : item.label;
    text(button.querySelector('bdi'), label);
    const original = button.querySelector('.original');
    original.hidden = !audio || !item.isOriginal;
    if (!original.hidden) text(original, translate('الأصلي'));
    if (kind === 'quality') text(button.querySelector('small'), estimatedSize(item));
    list.append(button);
  }
  if (focused) ([...list.children].find(button => button.value === focused) || list.firstElementChild).focus();
  return true;
}

function openPicker(kind) {
  const dialog = $('picker-dialog');
  dialog.dataset.kind = kind;
  if (!renderPicker()) return;
  dialog.showModal();
  dialog.querySelector('[aria-pressed="true"]')?.focus();
}

$('quality-more').addEventListener('click', () => openPicker('quality'));
$('audio-track').addEventListener('click', () => openPicker('audio'));
$('video-source').addEventListener('click', () => openPicker('source'));
$('picker-options').addEventListener('keydown', event => {
  const list = event.currentTarget;
  const adjacent = {
    ArrowDown: event.target.nextElementSibling || list.firstElementChild,
    ArrowUp: event.target.previousElementSibling || list.lastElementChild,
    Home: list.firstElementChild,
    End: list.lastElementChild,
  };
  if (!Object.hasOwn(adjacent, event.key)) return;
  event.preventDefault();
  adjacent[event.key].focus();
});
$('picker-options').addEventListener('click', event => {
  const option = event.target.closest('.picker-option');
  if (!option) return;
  const kind = $('picker-dialog').dataset.kind;
  $('picker-dialog').close();
  if (option.getAttribute('aria-pressed') === 'true') return;
  if (kind === 'source') {
    void selectSource(option.value);
    return;
  }
  if (kind === 'audio') {
    renderAudioTracks(option.value);
    renderQualities(selectedQuality);
  } else {
    renderQualities(currentChoices().find(choice => choice.id === option.value));
  }
  saveAudioSelection();
});

function showPreparation(state) {
  if (!state?.status) return;
  if (state.media?.options?.length) {
    showMedia(state.media); notice(''); renderDestination(destination);
    return;
  }
  clearMedia();
  if (state.status === 'queued' || state.status === 'analyzing') {
    showPlaceholder(false); notice('جارٍ تجهيز الجودات في الخلفية…', 'scanning');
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
  $('disable-hint').hidden = !status.enabled;
  uiText($('capture-status'), status.active ? 'التجهيز التلقائي شغال · الفيديوهات الجاهزة: {count}' : status.enabled ? 'التجهيز التلقائي متوقف.' : 'الفحص الشامل غير مفعّل.', { count: status.count });
}

const pausedErrors = {
  UNSAFE_RESUME: 'تعذّر التحقق من المصدر أو الجزء المحفوظ. التحميل هيفضل متوقف. لو عايز تبدأ من الأول، افتح صفحة الفيديو وابدأ تحميل جديد بنفسك.',
  INTERRUPTED: 'التحميل اتقطع. تأكد من الاتصال ومجلد الحفظ واضغط استكمال للمحاولة تاني.',
  PROCESSING_FAILED: 'تعذّر تجهيز الملف النهائي. تأكد من مساحة التخزين واضغط استكمال لإعادة المحاولة.',
};

async function controlJob(article, action, discard = false) {
  const controls = article.querySelector('.job-actions');
  if (controls.getAttribute('aria-busy') === 'true') return;
  controls.setAttribute('aria-busy', 'true');
  const buttons = controls.querySelectorAll('button');
  for (const button of buttons) button.setAttribute('aria-disabled', 'true');
  const error = article.querySelector('.job-error');
  error.hidden = true;
  try {
    // State arrives through the session listener even if this popup closes.
    await call(action, { jobId: article.dataset.jobId, ...(discard ? { discard } : {}) });
  } catch (failure) {
    uiText(error, failure.message);
    error.hidden = false;
  } finally {
    controls.removeAttribute('aria-busy');
    for (const button of buttons) button.removeAttribute('aria-disabled');
  }
}

function confirmDiscard(article) {
  const dialog = $('discard-dialog');
  const status = article.dataset.status;
  dialog.returnValue = '';
  text($('discard-name'), article.querySelector('.job-title').textContent);
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'discard' && article.isConnected && article.dataset.status === status) {
      void controlJob(article, 'cancel', status === 'paused');
    }
  }, { once: true });
  dialog.showModal();
}

function createJob(job) {
  const article = $('job-template').content.firstElementChild.cloneNode(true);
  vidrushLocale.register(article);
  article.dataset.jobId = job.id;
  const title = article.querySelector('.job-title');
  title.id = 'job-' + job.id;
  article.setAttribute('aria-labelledby', title.id);
  article.querySelector('.pause-resume').addEventListener('click', () => {
    void controlJob(article, article.dataset.status === 'paused' ? 'resume' : 'pause');
  });
  article.querySelector('.cancel').addEventListener('click', event => {
    if (event.currentTarget.getAttribute('aria-disabled') === 'true') return;
    if (article.hasAttribute('data-partial')) confirmDiscard(article);
    else void controlJob(article, 'cancel');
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
  const count = jobs.filter(job => ['downloading', 'processing', 'paused'].includes(job.status)).length;
  text($('downloads-count'), count);
  $('downloads-count').hidden = count === 0;
  uiText($('tab-downloads'), count ? 'التحميلات، {count}' : 'التحميلات', { count }, 'aria-label');
  const retained = new Set(jobs.map(job => job.id));
  for (const [id, node] of jobElements) {
    if (!retained.has(id)) { node.remove(); jobElements.delete(id); }
  }
  for (const [index, job] of [...jobs].reverse().entries()) {
    let article = jobElements.get(job.id);
    if (!article) { article = createJob(job); jobElements.set(job.id, article); }
    if ($('jobs').children[index] !== article) $('jobs').insertBefore(article, $('jobs').children[index] || null);
    article.dataset.status = job.status;
    const paused = job.status === 'paused';
    const active = ['downloading', 'processing'].includes(job.status) || paused;
    const partial = typeof job.canPause === 'boolean' && job.received > 0;
    const verifying = job.status === 'downloading' && partial && !job.canPause;
    article.toggleAttribute('data-partial', paused || (active && partial));
    const labels = { downloading: 'جارٍ التحميل', paused: 'متوقف مؤقتًا', processing: 'دمج الصوت والفيديو…', completed: 'اكتمل التحميل', cancelled: 'تم الإلغاء', failed: 'تعذّر التحميل' };
    text(article.querySelector('.job-title'), job.title);
    article.querySelector('.job-title').title = job.title;
    text(article.querySelector('.job-quality'), job.quality);
    uiText(article.querySelector('.job-status'), verifying ? 'جارٍ التحقق من الملف والمصدر…' : labels[job.status] || job.status);
    text(article.querySelector('.job-percent'), job.status === 'downloading' || paused ? (job.percent || 0) + '%' : '');
    const progress = article.querySelector('progress');
    progress.hidden = !active;
    progress.value = job.percent || 0;
    article.querySelector('.job-transfer').hidden = !active;
    const saved = paused && job.total ? (bytes(job.received) || '0 MB') + ' / ' + bytes(job.total) : '';
    text(article.querySelector('.job-speed'), job.status === 'downloading' && job.speed ? bytes(job.speed) + '/s' : saved);
    const hasEta = job.status === 'downloading' && Number.isFinite(job.eta);
    const inMinutes = job.eta >= 60;
    uiText(article.querySelector('.job-eta'), hasEta ? (inMinutes ? 'باقي {count} دقيقة' : 'باقي {count} ثانية') : '',
      hasEta ? { count: Math.max(0, Math.ceil(job.eta / (inMinutes ? 60 : 1))) } : undefined);
    const toggle = article.querySelector('.pause-resume');
    toggle.hidden = !pauseResume || !(paused || (job.status === 'downloading' && job.canPause === true));
    toggle.querySelector('use').setAttribute('href', paused ? '#i-resume' : '#i-pause');
    uiText(toggle.querySelector('span'), paused ? 'استكمال' : 'إيقاف مؤقت');
    const cancel = article.querySelector('.cancel');
    cancel.disabled = !connected || (paused && !pauseResume);
    uiText(cancel, paused ? 'حذف' : 'إلغاء');
    const location = article.querySelector('.job-destination');
    text(location, job.downloadDir || '');
    location.title = job.downloadDir || '';
    const open = article.querySelector('.open-job');
    open.hidden = job.status !== 'completed';
    open.disabled = !folderFeatures;
    const error = article.querySelector('.job-error');
    const warning = (paused && pausedErrors[job.errorCode]) || job.error || '';
    article.querySelector('.job-note').hidden = !paused || !!warning;
    error.hidden = !warning;
    uiText(error, warning);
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
  $('video-source').disabled = false;
  renderSite();
  let prepared;
  if (!refresh) prepared = await call('preparation', { tabId: tab?.id, url: tab?.url }).catch(() => null);
  if (sequence !== analysisSequence) return;
  if (prepared?.media) showPreparation(prepared);
  else clearMedia();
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
  if (!media) notice('جارٍ تجهيز الجودات في الخلفية…', 'scanning');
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
  const sequence = ++analysisSequence;
  $('reconnect').disabled = true;
  notice('جارٍ الاتصال بالبرنامج المساعد…');
  // Display a cached card during startup, but never replace a later scan or selection.
  void call('preparation', { tabId: activeTab?.id, url: activeTab?.url }).then(state => {
    if (sequence === analysisSequence) showPreparation(state);
  }).catch(() => {});
  try {
    const { companion, jobs } = await call('bootstrap');
    connected = true;
    folderFeatures = companion.capabilities?.folderPicker === true && companion.capabilities?.openFolder === true;
    pauseResume = companion.capabilities?.pauseResume === true;
    const helperCurrent = folderFeatures && companion.capabilities?.audioTracks === true && pauseResume;
    $('helper-update').hidden = helperCurrent;
    uiText($('connection-label'), helperCurrent ? 'متصل' : 'يحتاج تحديث');
    $('connection').className = helperCurrent ? 'badge connected' : 'badge needs-update';
    $('folder').disabled = !folderFeatures;
    $('refresh').disabled = false;
    $('setup').hidden = true;
    text($('version'), companion.version ? 'yt-dlp v' + companion.version : '');
    renderDestination({ downloadDir: companion.downloadDir, choosingFolder: !!companion.choosingFolder });
    renderJobs(jobs);
    await analyze();
  } catch (error) {
    connected = false;
    folderFeatures = false;
    pauseResume = false;
    analysisSequence++;
    analyzing = false;
    clearMedia();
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
  showMedia(media);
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
async function selectSource(value) {
  const sourceIndex = value.startsWith('ready:') ? value : Number(value);
  const sequence = ++analysisSequence;
  analyzing = false;
  $('video-source').disabled = true;
  $('refresh').setAttribute('aria-busy', 'false');
  renderDestination(destination);
  try {
    const result = await call('selectSource', { tabId: activeTab.id, url: activeTab.url, sourceIndex });
    if (sequence !== analysisSequence) return;
    showMedia(result);
    notice('');
  } catch (error) {
    if (sequence === analysisSequence) notice(error.message, 'error');
  } finally {
    if (sequence === analysisSequence) {
      $('video-source').disabled = false;
      renderDestination(destination);
    }
  }
}

for (const dialog of document.querySelectorAll('dialog')) {
  for (const button of dialog.querySelectorAll('.close')) button.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientY < bounds.top || event.clientX < bounds.left || event.clientX > bounds.right) dialog.close();
  });
}

$('about-button').addEventListener('click', async () => {
  const dialog = $('about-dialog');
  dialog.showModal();
  if (dialog.querySelector('.about-card')) return;
  // Reuse only the packaged biography and links, without a second copy or a native call.
  try {
    const response = await fetch('about.html');
    if (!response.ok) throw new Error('Missing About page');
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const card = document.importNode(page.querySelector('.about-card'), true);
    for (const link of card.querySelectorAll('a[data-short-label]')) {
      const name = document.createElement('bdi');
      name.textContent = link.dataset.shortLabel;
      link.firstElementChild.replaceWith(name);
    }
    vidrushLocale.register(card);
    if (!dialog.querySelector('.about-card')) dialog.append(card);
  } catch {
    dialog.close();
    window.open('about.html', '_blank', 'noopener');
  }
});

$('discovery-settings').addEventListener('click', () => {
  $('discovery-dialog').showModal();
  void refreshCaptureState().catch(error => uiText($('capture-status'), error.message));
  capturePoll = setInterval(() => { void refreshCaptureState().catch(() => {}); }, 2000);
});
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
  if (!media || !selectedQuality || startingDownload) return;
  startingDownload = true;
  $('download').disabled = true;
  try {
    await call('download', { token: media.token, choice: selectedQuality.id });
    setTab('downloads', true);
    notice('');
    uiText($('action-status'), 'بدأ التحميل. تقدر تقفل النافذة وتسيب Chrome مفتوح.');
  } catch (error) { notice(error.message, 'error'); }
  finally { startingDownload = false; renderDestination(destination); }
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
