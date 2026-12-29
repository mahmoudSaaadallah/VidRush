'use strict';

// Keep the Arabic interface as the default and translate only VidRush labels
// and known messages. Video titles, paths and external errors are shown as received.
const vidrushLocale = (() => {
  const root = document.documentElement;
  const originals = new WeakMap();
  const changes = new Set();
  const english = new Map(Object.entries({
    'جارٍ الاتصال': 'Connecting',
    'جارٍ الاتصال بالبرنامج المساعد…': 'Connecting to the companion…',
    'الوضع الداكن': 'Dark mode',
    'الفحص الشامل': 'Deep scan',
    'فحص المشغّل': 'Player detection',
    'إيقاف فحص المشغّل يوقف التجهيز ويطلب من Chrome إزالة إذن الوصول للمواقع.': 'Turning off player detection stops preparation and asks Chrome to remove site access.',
    'تجهيز الجودات في الخلفية': 'Prepare qualities in the background',
    'أقسام VidRush': 'VidRush sections',
    'الفيديو الحالي': 'Current video',
    'جودة الفيديو': 'Video quality',
    'جاهز للتحميل': 'Ready to download',
    'الوضع الفاتح': 'Light mode',
    'فتح في علامة تبويب جديدة': 'Open in a new tab',
    'يفحص مشغّل الفيديو تلقائيًا لو تعذّر تحليل رابط الصفحة.': 'Checks the video player automatically when the page URL can’t be analyzed.',
    'تم': 'Done',
    'تحميل الفيديو': 'Download video',
    'تحميل الفيديو ({quality})': 'Download video ({quality})',
    'التحميلات': 'Downloads',
    'التحميلات، {count}': 'Downloads, {count}',
    'صفحة الفيديو الحالية': 'Current video page',
    'الصفحة الحالية': 'Current page',
    'تحديث': 'Refresh',
    'إعادة فحص الصفحة الحالية': 'Scan the current page again',
    'تحديث بسيط مطلوب': 'Update required',
    'حدّث البرنامج المساعد لتفعيل الإيقاف المؤقت والاستكمال.': 'Update the companion to enable pause and resume.',
    'شغّل Update.cmd من نسخة المشروع الجديدة.': 'Run Update.cmd from the updated project.',
    'ثم فعّل التحديث من الزر التالي.': 'Then activate the update below.',
    'تفعيل التحديث': 'Activate update',
    'انتظر انتهاء التحميلات أولًا.': 'Wait for active downloads to finish first.',
    'البرنامج المساعد غير متصل': 'Companion disconnected',
    'شغّل Install.cmd من مجلد المشروع.': 'Run Install.cmd from the project folder.',
    'انتظر نجاح التثبيت، ثم أعد الاتصال.': 'Wait for installation to finish, then reconnect.',
    'إعادة الاتصال': 'Reconnect',
    'معلومات الدعم': 'Support information',
    'معرّف الإضافة': 'Extension ID',
    'افتح صفحة فيديو لعرض الجودات المتاحة.': 'Open a video page to see available qualities.',
    'تفعيل الفحص التلقائي': 'Enable automatic scanning',
    'مرة واحدة: اسمح بالوصول إلى مواقع الويب ليعمل فحص المشغّلات تلقائيًا. تقدر تلغي الإذن من إعدادات الفحص الشامل. لو أُغلقت النافذة بعد السماح افتحها مجددًا.': 'Allow website access once to scan players automatically. You can revoke access in deep scan settings. Reopen the popup if it closes after you grant access.',
    'خيارات الفيديو': 'Video options',
    'الفيديو المكتشف': 'Detected video',
    'اختيار الفيديو المكتشف': 'Choose a detected video',
    'التحميل عبر المتصفح: سيب صفحة الفيديو مفتوحة لحد ما التحميل يخلص.': 'Browser download: keep the video page open until the download finishes.',
    'المسار الصوتي': 'Audio track',
    'جودة التحميل': 'Download quality',
    'الجودة': 'Quality',
    'كل الجودات': 'All qualities',
    'اختيار الجودة من القائمة الكاملة': 'Choose a quality from the full list',
    'الصوت مضمّن': 'Audio included',
    'مكان الحفظ': 'Save to',
    'اختيار مجلد الحفظ': 'Choose a save folder',
    'تغيير': 'Change',
    'اختار المجلد في نافذة Windows، ثم افتح الإضافة مجددًا لو اتقفلت.': 'Choose a folder in the Windows dialog. Reopen the popup if it closes.',
    'فتح المجلد': 'Open folder',
    'لسه مفيش تحميلات': 'No downloads yet',
    'اختار جودة الفيديو وابدأ التحميل علشان تتابعه هنا.': 'Choose a quality and start a download to see its progress here.',
    'اختار فيديو': 'Choose a video',
    'قائمة التحميلات': 'Download list',
    'التحميل بيكمل بعد إغلاق نافذة الإضافة. زر الإيقاف المؤقت بيظهر بس لو المصدر بيدعم الاستكمال الآمن.': 'Downloads continue when you close this popup. Pause appears only when the source supports safe resumption.',
    'تحذف الجزء المحفوظ؟': 'Delete the partial download?',
    'هتلغي التحميل ومش هتقدر تكمّله من مكان ما وقفت.': 'This cancels the download and removes your saved progress.',
    'الاحتفاظ بالتحميل': 'Keep download',
    'حذف الجزء المحفوظ': 'Delete partial download',
    'بعد إعادة تشغيل Chrome أو الجهاز، افتح التحميلات واضغط استكمال.': 'After you restart Chrome or your computer, open Downloads and select Resume.',
    'إصدار VidRush': 'VidRush version',
    'إصدار الإضافة': 'Extension version',
    'عن الإضافة': 'About',
    'إغلاق إعدادات الفحص': 'Close scan settings',
    'إغلاق': 'Close',
    'يجهّز جودات الفيديو تلقائيًا أثناء التشغيل، حتى والنافذة مقفولة.': 'Prepares video qualities during playback, even while the popup is closed.',
    'يعمل في التبويبات التي تسمح لها في Chrome. الرقم على الأيقونة يعبّر عن الفيديوهات الجاهزة. لا ينسخ كلمات السر أو كوكيز الحساب.': 'Works on tabs you allow in Chrome. The icon counts ready videos. Passwords and account cookies are never copied.',
    'جارٍ قراءة حالة الفحص…': 'Checking scan status…',
    'تفعيل الفحص الشامل': 'Enable deep scan',
    'تشغيل التجهيز التلقائي': 'Start automatic preparation',
    'إيقاف التجهيز التلقائي': 'Stop automatic preparation',
    'إيقاف الفحص وإزالة الصلاحية إن أمكن': 'Stop scanning and revoke access if possible',
    'السماح مرة واحدة. بعدها نفحص المشغّل تلقائيًا إذا تعذّر تحليل رابط الصفحة. شغّل الفيديو أولًا؛ ولو غيّرت الفيديو أو الجودة اضغط تحديث. مش كل طرق البث أو المحتوى المحمي مدعومين.': 'Grant access once so VidRush can scan the player when page analysis fails. Start playback first. If the video or quality changes, click Refresh. Some streams and protected content are unsupported.',
    'تقدّم التحميل': 'Download progress',
    'إلغاء': 'Cancel',
    'عن VidRush': 'About VidRush',
    'إضافة لتنزيل الفيديوهات من Chrome': 'A video downloader for Chrome',
    'عن المطوّر': 'About the author',
    'أنا محمود سعد الله، مطوّر Full‑Stack ومؤسّس Fullstack Engineering Workflow. أعمل على تطوير برمجيات مفتوحة المصدر وأدوات لوكلاء البرمجة بالذكاء الاصطناعي، وعندي خبرة في أنظمة إدارة علاقات العملاء ومنصّات التعليم الإلكتروني وروبوتات المحادثة وإضافات المتصفّح.': "I'm Mahmoud Saadallah, a full-stack developer and the creator of Fullstack Engineering Workflow. I build open-source software and tools for AI coding agents, with experience across CRM and e-learning platforms, chatbots, and browser extensions.",
    'تواصل معي': 'Get in touch',
    'تواصل معي على LinkedIn.': 'Connect with me on LinkedIn.',
    'تابعني على Facebook.': 'Find me on Facebook.',
    'راسلني بالبريد الإلكتروني': 'Email me',
    'استكشف مشاريعي مفتوحة المصدر على GitHub.': 'Explore my open-source projects on GitHub.',
    'مفتوح…': 'Open…',
    'تعذّر إكمال الطلب. أعد المحاولة.': 'Could not complete the request. Try again.',
    'الأصلية': 'Original',
    'لغة غير محددة': 'Unspecified language',
    'وصف صوتي': 'Audio description',
    'الأصلي': 'Original',
    'الافتراضي من المصدر': 'Source default',
    'اختار لغة الصوت للملف اللي هيتحمّل.': 'Choose the audio language for your download.',
    'المصدر لم يحدّد التراك الأصلي. اختار اللغة المناسبة.': 'The source does not identify the original track. Choose the language you want.',
    'الملف حسب المصدر': 'Audio depends on the source',
    'جارٍ تجهيز الجودات في الخلفية…': 'Preparing video qualities in the background…',
    'جارٍ تجهيز الجودات…': 'Preparing qualities…',
    'تقدر تقفل النافذة. هنكمّل الفحص في الخلفية.': 'You can close this window. Scanning will continue in the background.',
    'شغّل الفيديو داخل الصفحة لاكتشافه تلقائيًا.': 'Play the video on the page to detect it automatically.',
    'التجهيز التلقائي شغال · الفيديوهات الجاهزة: {count}': 'Automatic preparation on · Ready videos: {count}',
    'التجهيز التلقائي متوقف.': 'Automatic preparation is paused.',
    'الفحص الشامل غير مفعّل.': 'Deep scan is off.',
    'جارٍ التحميل': 'Downloading',
    'إيقاف مؤقت': 'Pause',
    'متوقف مؤقتًا': 'Paused',
    'جارٍ التحقق من الملف والمصدر…': 'Checking the file and source…',
    'استكمال': 'Resume',
    'حذف': 'Delete',
    'تغيّرت حالة التحميل. أعد المحاولة.': 'The download status changed. Please try again.',
    'انقطع الاتصال. أعد فتح الإضافة للتحقق من التقدّم المحفوظ.': 'Connection lost. Reopen VidRush to check for saved progress.',
    'تعذّر التحقق من المصدر أو الجزء المحفوظ. التحميل هيفضل متوقف. لو عايز تبدأ من الأول، افتح صفحة الفيديو وابدأ تحميل جديد بنفسك.': 'VidRush could not verify the source or partial file. The download stays paused. To start over, open the video page and start a new download.',
    'التحميل اتقطع. تأكد من الاتصال ومجلد الحفظ واضغط استكمال للمحاولة تاني.': 'Download interrupted. Check your connection and save folder, then select Resume to retry.',
    'تعذّر تجهيز الملف النهائي. تأكد من مساحة التخزين واضغط استكمال لإعادة المحاولة.': 'Could not finish the file. Check your available disk space and select Resume to retry.',
    'دمج الصوت والفيديو…': 'Merging audio and video…',
    'اكتمل التحميل': 'Completed',
    'تم الإلغاء': 'Cancelled',
    'تعذّر التحميل': 'Download failed',
    'باقي {count} دقيقة': '{count} min left',
    'باقي {count} ثانية': '{count} sec left',
    'افتح صفحة الفيديو': 'Open a video page',
    'افتح صفحة فيديو على موقع ويب، ثم اضغط تحديث.': 'Open a video page on a website, then click Refresh.',
    'جارٍ فحص المشغّل تلقائيًا…': 'Scanning the player automatically…',
    'الفيديو موجود داخل مشغّل مضمّن في الصفحة.': 'The page contains an embedded video player.',
    'فعّل الفحص التلقائي مرة واحدة للوصول إلى المشغّلات المضمّنة، ثم هنفحصها تلقائيًا.': 'Enable automatic scanning once to scan embedded players automatically.',
    'متصل': 'Connected',
    'يحتاج تحديث': 'Update needed',
    'غير متصل': 'Disconnected',
    'تعذّر حفظ اختيار المظهر. جرّب مرة أخرى.': 'Could not save the theme. Try again.',
    'تعذّر حفظ اختيار اللغة. جرّب مرة أخرى.': 'Could not save the language. Try again.',
    'انتظر انتهاء التحميلات الحالية قبل تفعيل التحديث.': 'Wait for active downloads to finish before activating the update.',
    'لم يتم منح الصلاحية. الفحص الشامل لم يتفعّل.': 'Access was denied. Deep scan is still off.',
    'التجهيز التلقائي متوقف. لتغيير وصول المواقع، افتح تفاصيل VidRush في chrome://extensions.': 'Automatic preparation is off. To change site access, open VidRush details at chrome://extensions.',
    'لم يتم السماح بفحص المشغّل. تقدر تسمح له من نفس الزر وقت ما تحب.': 'Player access was denied. You can grant access later using the same button.',
    'اختار المجلد من نافذة Windows، ثم افتح الإضافة مجددًا.': 'Choose the folder in the Windows dialog, then reopen VidRush.',
    'لم يتغيّر مجلد الحفظ.': 'The save folder is unchanged.',
    'تم حفظ مكان التحميل.': 'Save location updated.',
    'بدأ التحميل. تقدر تقفل النافذة وتسيب Chrome مفتوح.': 'Download started. You can close this popup and keep Chrome open.',
    'بث مدمج': 'Combined stream',
    'فيديو': 'Video',
    'مشغّل': 'Player',
    'فيديو جاهز': 'Ready video',
    'المشغّل يستخدم حماية DRM. تحميل الفيديو المحمي غير مدعوم في VidRush.': 'The player uses DRM. VidRush cannot download protected videos.',
    'المصدر المتاح ناقص مسار الصوت أو الصورة. VidRush يحتاج مصدرًا يوفّر المسارين.': 'The available source is missing audio or video. VidRush needs both tracks.',
    'انتهت مهلة تجهيز الفيديو. اضغط تحديث للمحاولة مجددًا.': 'Video preparation timed out. Click Refresh to retry.',
    'تغيّرت الصفحة أثناء الفحص.': 'The page changed during scanning.',
    'تغيّر الفيديو أثناء الفحص. اضغط تحديث للفيديو الحالي.': 'The video changed during scanning. Click Refresh to scan the current video.',
    'لم تظهر جودات قابلة للتحميل بعد.': 'No downloadable qualities are available yet.',
    'تغيّرت الصفحة أو انتهت نتائج الفحص. اضغط تحديث.': 'The page changed or the scan expired. Click Refresh.',
    'هذا الفيديو يحتاج النقل عبر المتصفح. شغّل Update.cmd ثم أعد تحميل الإضافة.': 'This video needs browser transfer. Run Update.cmd, then reload the extension.',
    'عرض جودات المشغّل يحتاج البرنامج المساعد الجديد. شغّل Update.cmd ثم أعد تحميل الإضافة بعد انتهاء التحميلات.': 'Player qualities require the updated companion. Run Update.cmd and reload the extension after active downloads finish.',
    'تغيّرت الصفحة أثناء الفحص. اضغط تحديث على الفيديو الجديد.': 'The page changed during scanning. Click Refresh on the new video.',
    'تعذّر الاتصال بالبرنامج المساعد. أعد الاتصال أو شغّل Update.cmd.': 'Could not connect to the companion. Reconnect or run Update.cmd.',
    'تعذّر الاتصال بالبرنامج المساعد. شغّل Install.cmd ثم أعد المحاولة.': 'Could not connect to the companion. Run Install.cmd and try again.',
    'انتهت مهلة الطلب. أعد المحاولة.': 'The request timed out. Try again.',
    'تعذّر فحص الصفحة المفتوحة. افتح الإضافة من أيقونتها على صفحة الفيديو وأعد المحاولة.': 'Could not scan the current page. Open VidRush from its icon on the video page and try again.',
    'شغّل Update.cmd لتحديث البرنامج المساعد.': 'Run Update.cmd to update the companion.',
    'الفحص الشامل يحتاج البرنامج المساعد الجديد. شغّل Update.cmd.': 'Deep scan needs the updated companion. Run Update.cmd.',
    'الفحص الشامل شغال. أعد تشغيل الفيديو أو غيّر الجودة، ثم اضغط تحديث. لم يظهر بث MP4 أو HLS أو DASH قابل للتحميل حتى الآن؛ بعض المشغّلات تستخدم نقلًا خاصًا غير مدعوم.': 'Deep scan is active. Replay the video or change its quality, then click Refresh. No downloadable MP4, HLS, or DASH stream was detected.',
    'لم يظهر رابط بث مباشر قابل للتحميل. تم تفعيل الالتقاط الاحتياطي من الذاكرة (MSE Fallback)؛ شغّل الفيديو لبضع ثوانٍ داخل الصفحة ثم اضغط تحديث.': 'No downloadable stream was detected. The in-memory fallback is active. Play the video for a few seconds, then click Refresh.',
    'شغّل الفيديو داخل الموقع، وفعّل الفحص التلقائي مرة واحدة للسماح بالوصول للمشغّلات المضمّنة.': 'Play the video and enable automatic scanning once to allow access to embedded players.',
    'لم يظهر رابط فيديو قابل للتحميل. شغّل الفيديو ثم اضغط تحديث، أو فعّل الفحص الشامل من أعلى النافذة. بعض المشغّلات والمحتوى المحمي غير مدعومين.': 'No downloadable video was detected. Play it and click Refresh, or enable deep scan. Some players and protected content are unsupported.',
    'فعّل الفحص الشامل واسمح بالصلاحية أولًا.': 'Enable deep scan and grant site access first.',
    'افتح صفحة الفيديو وأعد المحاولة.': 'Open the video page and try again.',
    'افتح صفحة الفيديو أولًا.': 'Open the video page first.',
    'تغيّرت الصفحة. أعد فتح الإضافة.': 'The page changed. Reopen the extension.',
    'انتهت صلاحية الاختيار. يجري تجهيز الفيديو مجددًا.': 'The selection expired. VidRush is preparing the video again.',
    'انتهت نتائج الفحص. اضغط تحديث.': 'The scan results expired. Click Refresh.',
    'تغيّرت الصفحة. أعد فحص الفيديو قبل التحميل.': 'The page changed. Scan the video again before downloading.',
    'انتهى اختيار الجودة. أعد فحص الفيديو واختر الجودة مرة أخرى.': 'The quality selection expired. Scan the video again and choose a quality.',
    'اختيار المجلد مفتوح بالفعل. أكمل الاختيار أو ألغِه.': 'The folder picker is already open. Finish or cancel it.',
    'التحميل غير موجود في سجل الجلسة.': 'The download is not in this session.',
    'التجهيز في الخلفية يحتاج البرنامج المساعد الجديد. شغّل Update.cmd ثم أعد تحميل VidRush.': 'Background preparation needs the updated companion. Run Update.cmd and reload VidRush.',
  }));

  function translate(message, args = {}) {
    const source = String(message ?? '');
    const detail = source.indexOf('. (');
    const prefix = detail < 0 ? source.trimEnd() : source.slice(0, detail + 1);
    const translated = root.lang === 'en' && english.get(prefix);
    const value = translated ? translated + source.slice(prefix.length) : source;
    return value.replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(args, key) ? args[key] : match);
  }

  function render(node) {
    for (const [attribute, { value, args }] of originals.get(node)) {
      const translated = translate(value, args);
      if (attribute === 'text') {
        if (node.textContent !== translated) node.textContent = translated;
      } else if (node.getAttribute(attribute) !== translated) node.setAttribute(attribute, translated);
    }
  }

  function bind(node, value, args, attribute = 'text') {
    if (!originals.has(node)) originals.set(node, new Map());
    node.setAttribute('data-localized', '');
    originals.get(node).set(attribute, { value, args });
    render(node);
  }

  function register(scope) {
    for (const node of scope.querySelectorAll('[data-ui], [data-ui-attrs]')) {
      if (node.hasAttribute('data-ui')) bind(node, node.textContent);
      for (const attribute of (node.getAttribute('data-ui-attrs') || '').split(' ').filter(Boolean)) {
        bind(node, node.getAttribute(attribute), undefined, attribute);
      }
    }
  }

  function apply(language) {
    root.lang = language === 'en' ? 'en' : 'ar';
    root.dir = root.lang === 'en' ? 'ltr' : 'rtl';
    document.title = translate(root.dataset.title || 'VidRush');
    for (const node of document.querySelectorAll('[data-localized]')) render(node);
    const toggle = document.getElementById('language-toggle');
    const label = root.lang === 'en' ? 'التبديل إلى العربية' : 'Switch to English';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    toggle.querySelector('span').textContent = root.lang === 'en' ? 'عربي' : 'EN';
    changes.forEach(callback => callback());
  }

  async function initialize(onSaveError) {
    register(document);
    const toggle = document.getElementById('language-toggle');
    const { language } = await chrome.storage.local.get('language').catch(() => ({}));
    apply(language);
    chrome.storage.onChanged.addListener((updates, area) => {
      if (area === 'local' && updates.language && root.lang !== updates.language.newValue) apply(updates.language.newValue);
    });
    toggle.addEventListener('click', () => {
      const next = root.lang === 'en' ? 'ar' : 'en';
      apply(next);
      chrome.storage.local.set({ language: next }).catch(onSaveError);
    });
    toggle.disabled = false;
  }

  return { translate, bind, register, initialize, onChange: callback => changes.add(callback) };
})();
