# VidRush

**Open a video page, choose a quality, and download the video to your Windows PC.**

VidRush consists of a Chrome extension and a local companion powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp). The extension provides the controls; the companion analyzes the URL and downloads the file. [FFmpeg](https://github.com/yt-dlp/FFmpeg-Builds) combines video and audio when a website provides them separately.

> **Important:** VidRush supports many websites through yt-dlp. It does **not** work on every website, and it does **not** bypass DRM. It downloads individual videos. Playlists and live streams are unsupported.

<img src="docs/popup.png" width="300" alt="VidRush's redesigned Arabic popup in dark mode"> <img src="docs/popup-light.png" width="300" alt="The same VidRush popup in light mode">

Click the blue **V** in Chrome's toolbar. Use **Current video** to choose what to save and **Downloads** to follow progress. The globe at the top switches between Arabic and English. The sun and moon switch between light and dark mode.

*The screenshots show example video details and file sizes. The blue artwork is part of VidRush. Check the title and source to identify your video.*

**VidRush 0.8.1** · [Pause a supported download and resume after restarting Chrome or Windows](#pause-and-resume-a-download).

**Already using VidRush?** Get the updated project files and double-click **`Update.cmd`**. Wait for all active downloads to finish before clicking **Reload** on VidRush at `chrome://extensions`. See [Apply an update](#apply-an-update) for details.

## Quick start — no programming knowledge needed

1. Download this project using GitHub's **Code → Download ZIP** button, then **Extract All**. Do not run setup from inside the ZIP.
2. Open the extracted folder and double-click **`Install.cmd`**. Wait while it prepares everything; no terminal commands or manual Node.js installation are needed.
3. Chrome opens a setup guide and the Extensions page. Follow the guide: turn on **Developer mode**, click **Load unpacked**, and select the installed extension folder using the **Copy folder path** button.
4. Pin VidRush from Chrome's Extensions menu, open a video page, and click VidRush to choose a quality and download.

**One file prepares all downloading tools. Chrome activation still needs your clicks once.** Chrome does not allow this unpublished extension to be silently enabled by a normal Windows installer. See [Chrome's installation rules](https://developer.chrome.com/docs/extensions/how-to/distribute/install-extensions). VidRush does not modify browser policies or profile settings to work around that restriction.

## What you can do

- Analyze the video page currently open in Chrome.
- Choose from available resolutions, frame rates, and output containers.
- Choose a download folder with the Windows folder picker; your choice is remembered.
- Download video **with audio**, including formats that require merging.
- Follow progress, cancel a download, and open the download folder.
- Close the popup while downloads continue in Chrome.
- Pause supported downloads and resume them later, even after your PC restarts.

## Requirements

| Requirement | Details |
| --- | --- |
| Operating system | Windows 10 or 11, 64-bit x64 or ARM64 |
| Browser | Google Chrome 120 or newer; use a current version |
| Internet | Required for setup, video analysis, and downloading |
| Disk space | Allow about 1 GB for setup and temporary extraction, plus space for your videos |

You do **not** need Node.js, Python, npm, Git, a paid account, a server, or administrator privileges to install VidRush. `Install.cmd` reuses a compatible Node.js runtime if available, or downloads a private Node.js LTS runtime from [nodejs.org](https://nodejs.org/). It then downloads yt-dlp and FFmpeg and verifies SHA-256 hashes. The private runtime does not change your system `PATH` or replace your system Node.js.

Google Chrome itself must be installed. If it is missing, the generated guide includes the official Chrome download link; VidRush does not silently install a different browser.

## Install: step by step

### 1. Get the project

On this repository's GitHub page, click **Code → Download ZIP**. Right-click the ZIP in Windows and choose **Extract All**, then open the extracted folder. You do not need Git or a terminal.

### 2. Run the installer

1. Close Chrome, particularly before reinstalling or updating VidRush.
2. In the project folder, double-click **`Install.cmd`**.
3. Wait for the runtime, yt-dlp, and FFmpeg to download. FFmpeg is a large download; extraction can take a minute. The installer prints progress and checks each downloaded release before using it.
4. Check that the terminal says **`Installed successfully`**. If it reports an error, setup is incomplete; see [Troubleshooting](#troubleshooting).
5. Follow the setup guide opened in Chrome, then press a key to close the installer window.

You can also run setup from PowerShell in the project folder:

```powershell
.\Install.cmd
```

Do not run this as administrator. Setup registers the companion for your current Windows account.

### 3. Activate the Chrome extension once

1. Switch to the **Extensions** tab opened by setup. If it is missing, enter `chrome://extensions` in Chrome's address bar.
2. Turn on **Developer mode** in the top-right corner.
3. Click **Load unpacked**.
4. In the setup guide, click **Copy folder path**. In the folder dialog, paste the path into its address bar, press Enter, then click **Select Folder**. This selects the installed folder at `%LOCALAPPDATA%\VidRush\extension`. **Do not select the project folder or ZIP.**
5. Open Chrome's Extensions menu (the puzzle-piece button) and pin **VidRush** for easy access.

There is no extension ID to copy or paste. A checked-in public key keeps the extension ID stable, and setup registers that ID automatically. The public key is not a secret or a signing credential.

The guide is saved at `%LOCALAPPDATA%\VidRush\setup-guide.html`; double-click it to read the instructions again. The extension and companion are now in a permanent folder, so you can move or delete the original extracted project after activation. Keep or download another project copy when you want to update or uninstall.

**Upgrading from the original project-folder installation?** Remove the old VidRush entry on `chrome://extensions`, then load the permanent folder shown in the new guide. This migration is only needed once.

## Download your first video

1. Open an **individual video page** on a site supported by yt-dlp. Avoid a site's home page, search results, or a playlist page.
2. Start playback. VidRush prepares the available qualities in the background, even while its popup is closed.
3. The toolbar shows **`…`** while preparing and a **number** when videos are ready. Click VidRush to see the prepared qualities. If preparation is still running, the popup follows that same operation.
4. In **Current video** (`الفيديو الحالي`), check the source and title in the blue panel. If the page has several videos, select the one you want.
5. If the video offers several languages, click **Audio track** (`المسار الصوتي`) below the quality buttons. Choose a language from the panel that opens at the bottom.
6. Click a resolution such as **720p**. For more options, click **All qualities** (`كل الجودات`) when available. The check mark shows your selection.
7. Check the save location (`مكان الحفظ`) beside the folder icon. Click **Change** (`تغيير`) to choose a folder in Windows. Reopen VidRush if the popup closed. Your selection is saved automatically.
8. Click **Download video** (`تحميل الفيديو`). VidRush saves the file directly to the folder shown.
9. The **Downloads** (`التحميلات`) tab opens automatically. You can close the popup while the download runs. Keep Chrome running while data transfers. To close Chrome, [pause the download first](#pause-and-resume-a-download) if available. If VidRush asks you to keep the video page open, leave that tab on the video too.
10. Once the download finishes, click **Open folder** (`فتح المجلد`) on that download to find the file.

VidRush normally detects when you switch pages or videos. If the title in the blue panel still shows the previous video or a link expires, click the circular **Refresh** (`تحديث`) button to scan the current page again. A delayed result from the previous page cannot replace the newer result.

Up to **two downloads** can run at once. To stop one, open **Downloads** and click **Cancel** (`إلغاء`) beside it.

### Pause and resume a download

1. In **Downloads** (`التحميلات`), look for **Pause** (`إيقاف مؤقت`) beside a running download. The button appears after VidRush checks the source and saves the first part.
2. Click **Pause** and wait for **Paused** (`متوقف مؤقتًا`). You can now close Chrome or restart Windows. The download keeps its quality, audio track and original folder. A paused download frees up a download slot.
3. Reopen Chrome under the same Windows account, click VidRush and open **Downloads**. Click **Resume** (`استكمال`). You can do this from any tab. VidRush checks the saved file and asks the server for the next bytes. Large files may take a moment to check.

<img src="docs/popup-paused.png" width="300" alt="A paused VidRush download showing saved progress, Resume and Delete">

**If Chrome closes unexpectedly**, open Downloads again. A supported download with a saved checkpoint returns as paused. The most recent unsaved bytes may need to be requested again. VidRush waits for you to click Resume.

**If verification fails**, VidRush keeps the download paused. Check your connection and reconnect the original drive if needed. Leave the partial files in place. If a link expires, VidRush can try to renew it for the same video and tracks. A changed source, a missing or edited file, or a server that sends the whole file can prevent resuming. **Resume never starts the download over.** To start from scratch, reopen the video page, select the quality and click **Download video** yourself.

**To remove a paused download**, click **Delete** (`حذف`) and confirm **Delete partial download**. This removes the saved progress. Use **Keep download** to go back.

**Why is Pause missing?** The site must support direct file downloads with a stable file identifier (a strong ETag) and exact byte ranges. Both tracks must pass if audio and video come separately. Segmented HLS/DASH streams and browser-only transfers use the regular download path. Keep Chrome open for these. Pause is also unavailable during final verification or merging.

### Switch between dark and light mode

Click the **sun** at the top of the popup for light mode or the **moon** for dark mode. VidRush starts in dark mode and remembers your choice after you close the popup or restart Chrome. You can change the theme even if the companion is disconnected.

### Switch between Arabic and English

Click the **globe** at the top of the popup to switch between Arabic and English. VidRush remembers your choice across popup openings and browser restarts. Switching the interface language keeps your video quality, audio track and download progress.

### About VidRush and contacting the developer

Click **About** (`عن الإضافة`) at the bottom of the popup. A panel slides up with the author's bio, email address and links to LinkedIn, Facebook and GitHub. Click the open-in-new-tab icon in that panel to see the full About page and your installed VidRush version. You can do this even if the companion app is disconnected.

### Choose the original audio or another language

Some YouTube videos have an original recording and several dubbed audio tracks. VidRush lists the downloadable languages reported by yt-dlp under **Audio track** (`المسار الصوتي`), below the quality choices.

1. Open the video and wait for its prepared choices.
2. Choose a language. **`الأصلي`** means **Original** and is selected automatically when the source identifies it. Original does not always mean English.
3. Choose the quality and click **Download video**. VidRush downloads that language and combines it with the picture when necessary. The Downloads tab includes the selected language.

Changing the language keeps the same resolution, frame rate and container when available; otherwise, the first available quality for that language is selected. Reopening the popup on the same prepared video keeps your language and quality choice. A new video or a new inspection starts with the original track again. These choices stay in Chrome's session storage for up to 32 prepared videos; they are not a permanent preferred-language setting.

When the source does not identify an original track, VidRush says so and uses the source's default when known. It does not guess that English is original. A single named track is displayed without an active language selector. **Unspecified language** means the source provided no language metadata. Browser-file fallback downloads do not offer separate audio tracks. Unavailable, protected or unreported tracks cannot be added to the list. FFmpeg is needed when picture and sound arrive separately; the installer includes it.

If a site's format identifiers change between inspection and download, VidRush rejects a language mismatch instead of silently choosing another dub. Click **Refresh**, choose the track again, and retry.

If VidRush asks for a companion update, [update both the extension and companion](#apply-an-update) to enable audio track selection.

### Where files are saved

By default, files go into **`VidRush` inside your Windows Downloads folder**, including a Downloads folder you relocated in Windows. For a standard account this is:

```text
C:\Users\<your-user>\Downloads\VidRush
```

The popup shows the destination beside the folder icon. Each download also keeps its own destination. In **Downloads**, click **Open folder** above the list to open the current default folder. Click **Open folder** on a completed download to open that video's folder. The companion saves the files, so they do **not** appear in Chrome's built-in download manager.

To change the destination:

1. Open VidRush on a video page and wait for the quality choices.
2. Click **`تغيير`** (Change) beside the save location below the quality choices.
3. Choose an existing folder, or create a new one using the Windows folder dialog, and confirm.
4. Reopen the extension if it closed while the Windows dialog had focus. Check the displayed path, then start the download.

The folder is remembered across Chrome restarts and becomes the default for new downloads. Cancelling leaves the previous setting unchanged. Existing files and downloads already in progress stay in their original folders. If the folder cannot be written to or the setting cannot be saved, VidRush reports an error and keeps the previous destination. No configuration-file editing is required.

Reinstalling preserves your selected folder. When updating an existing installation, run **`Update.cmd`** from the latest project copy, finish active downloads, then reload VidRush at `chrome://extensions` so both the interface and companion use the updated code.

File names include the source video ID and format IDs, so different qualities of the same video can be saved separately. Downloading the same choice again does not overwrite an existing file.

### Understanding quality choices and progress

- Only qualities actually reported by the website are shown. VidRush does not upscale videos.
- Up to three buttons show available resolutions. A number marked **≈** under a resolution is the estimated file size. Some sites do not provide enough information to estimate it.
- **All qualities** opens a panel with every available choice for the selected audio track, including alternatives at the same resolution. The **Download video** button shows the selected file format and frame rate when available, such as **MP4** and **60 fps**.
- Regular downloads use the audio and video from the same source. If an unprotected HLS or DASH stream supplies separate tracks, the companion combines them. The browser-file fallback needs a file that already contains both tracks.
- **MP4** is offered when a suitable source combination is available. Other combinations may produce **MKV**. VidRush does not re-encode the video to force MP4.
- Separate video and audio tracks download in sequence. The percentage can restart for the second track, then the status changes to merging. Wait for **Completed**, rather than a track reaching 100%.
- Cancelling may leave `.part` files or intermediate tracks. Files already on disk are not automatically deleted.

An MP4 file can contain audio only or video only. When yt-dlp leaves the codecs unknown for a direct MP4 or WebM, the companion checks the tracks with the bundled FFmpeg tools. It also checks each saved download before marking it **Completed**. If a track is missing, the job shows an error. A failed download may leave a file in the save folder.

For a standalone, unencrypted HLS playlist with unknown codecs, the companion checks a small sample from the source before offering it. Some streams announce an audio track without supplying readable sound. If a sampled source has an incomplete track, VidRush tries other detected sources. If the download changes after scanning and FFmpeg fails, VidRush checks the retained file for missing or unreadable tracks and reports what it finds.

### Automatic preparation and the toolbar number

With comprehensive scanning enabled and website access allowed in Chrome, VidRush watches for video players and media requests in open HTTP/HTTPS tabs. A detected video starts quality preparation without opening the popup. Ordinary pages without video evidence do not start yt-dlp.

| Toolbar badge | Meaning |
| --- | --- |
| No badge | No prepared video yet, or automatic preparation is paused. Start playback. |
| `…` | A video is queued or its quality choices are being prepared. |
| `1`, `2`, etc. | That many player identities have prepared download choices. A video's qualities and separate tracks count as one video. |
| `!` | Preparation failed and no video is ready. Open VidRush for the reason. |

The number is **not** the number of network URLs or qualities. VidRush counts a result only after the companion returns nonempty quality choices and the page/player identity is still current. Unattributed requests in the same frame are grouped conservatively; the number is not a promise to identify every video on a large feed. A site can still expire a link after preparation. Protected or unsupported sources do not become ready merely because their requests were detected.

Open the popup to use the ready results. If several videos are prepared, use the video selector in the blue panel to choose one. Ready videos stay available while other players are being inspected. A download starts only when you click **Download video**.

The scheduler combines bursts of requests, prioritizes the active tab, and allows at most two native inspections at a time. Each automatic player inspection has a 35-second deadline and one bounded retry for the same failed candidate set. A new source or an explicit Refresh allows another attempt. Automatic preparation does not enable the MSE playback-buffer recorder; that heavier fallback remains in the manual scan path.

### Reopening VidRush without scanning again

Closing the popup does not stop preparation. Reopening it on the same video reuses the prepared qualities and selected video after a quick identity/token check. It also joins an inspection already in progress. Unrelated advertisements and repeated byte-range requests do not restart a completed inspection. A declared playlist's quality switch keeps the same result.

Page navigation, same-URL reloads, changed player sources and replaced/removed video elements invalidate the affected result. VidRush follows history/hash navigation used by single-page websites. Old responses cannot overwrite a newer page's result. A player whose internal changes are not observable may still need **`تحديث`** (Refresh).

The extension tracks up to **32 recent tabs** and prepares up to **eight source groups per pass**. The companion retains up to **32 media selections** and reports evictions so their badges stop claiming readiness. During page preparation, source URLs and player fingerprints stay in bounded memory. Public titles, quality lists and status are shared through Chrome's in-memory session storage; they are not a permanent download history. When the worker/companion restarts, old ready badges are cleared and permitted open tabs are rediscovered. A restarted host's old tokens are never restored as usable selections.

If manual scans work but automatic preparation is unavailable, [update both the extension and companion](#apply-an-update). Chrome may ask you to accept the navigation permission. If website access is restricted, allow the sites you want VidRush to scan in the extension's Chrome settings.

### Embedded players and signed-in lessons

If a video plays in Chrome but VidRush reports **Unsupported URL**, the page may be a wrapper around a separate player. VidRush discovers HTTP(S) frame origins dynamically, without a list of player names. It reads video elements, recent media resources and permitted player frames. Background preparation prefers detected sources; a manual scan can also try the page URL through yt-dlp.

1. Sign in to the course website yourself and open a lesson you can watch.
2. Start the video and let it play for a few seconds. Keep the lesson page open.
3. Wait for preparation, then open VidRush. Accessible player frames are discovered automatically. If the player still needs website access, **`تفعيل الفحص التلقائي`** (Enable automatic scanning) appears as a setup step.
4. Click that button once and allow Chrome's optional access to HTTP/HTTPS websites. VidRush starts scanning immediately and reuses the grant on other websites and after reopening the popup. Previously granted access to individual player sites also continues to work automatically. If Chrome closes the popup during its permission prompt, reopen VidRush. [Chrome requires a user click for the initial permission request](https://developer.chrome.com/docs/extensions/reference/api/permissions#implement_optional_permissions); VidRush cannot silently approve it.
5. Check the title and source before choosing a quality and downloading. If the blue panel offers several videos, select the lesson. A page can also contain advertisements. The companion preserves the available referrer, user agent, and origin for the chosen source.

<img src="docs/popup-player.png" width="300" alt="VidRush offering one-time automatic scanning setup for an embedded lesson">

This helps with non-DRM players that expose a readable file or stream. VidRush does not sign you in or export browser cookies/passwords. For players using `blob:` addresses with MediaSource Extensions (MSE), VidRush can progressively capture playback buffers directly from the browser memory and cleanly remux them.

Website access remains managed by Chrome. Change site access from VidRush's extension details. Use the comprehensive-scan controls to pause automatic preparation.

### Control automatic preparation

1. Open VidRush and click the **gear** at the top of the popup to open **Deep scan** (`الفحص الشامل`).
2. Turn on **Player detection** (`فحص المشغّل`) and accept Chrome's website access prompt if it appears.
3. Turn on **Prepare qualities in the background** (`تجهيز الجودات في الخلفية`). Play the video and close the popup. VidRush will keep preparing qualities on sites you allow.
4. Turn off background preparation to pause automatic discovery across tabs. VidRush remembers this choice after you restart Chrome. You can still use **Refresh** for a manual scan.
5. Turning off **Player detection** also stops preparation and asks Chrome to remove site access. If Chrome keeps the permission, manage site access from VidRush's details at **`chrome://extensions`**.

<img src="docs/popup-comprehensive.png" width="300" alt="Deep scan settings with player detection and background preparation enabled">

The detector recognizes HLS, DASH and supported video files by URL or response Content-Type, including extensionless addresses. It excludes individual transport segments. Embedded frames are inspected where Chrome permits access. Some sites require starting playback before exposing a source; automatic preparation cannot discover a URL the site has not made available.

### Videos served only inside the browser

Some players use a Service Worker to serve a virtual MP4/WebM address. The video plays in the page, but requesting that same address outside Chrome returns 403 or fails. When ordinary yt-dlp analysis fails, VidRush can probe a readable, non-DRM MP4/WebM in its original frame and transfer the file through Chrome to the local companion in small acknowledged chunks. The file goes into your selected save folder normally.

For these downloads, **keep the video page and Chrome open until completion**. Closing the VidRush popup is fine. Closing/navigating the source page, reloading the extension, or revoking its frame access interrupts the transfer. Cancellation may leave a `.part` file.

VidRush checks up to 16 declared files from the video element's `<source>` entries and, when available, the public JW Player playlist API. It reads a small file header to include only readable MP4/WebM files with a known size. It does not switch playback to cycle through qualities. Every option is bound to its own file and size, so selecting 720p downloads that file even if the website is currently playing another quality.

The browser fallback also checks that a partial-file URL can read a different byte offset before offering it as a quality. If a server hides its range information from Chrome scripts, VidRush tries a normal full-file request. A fixed fragment with an unverifiable full size is rejected during preparation, instead of being offered as a complete download.

Quality names come from the player's labels when available. For example, a movie labelled **360p** may contain a cropped image only **272 pixels high**; VidRush keeps the player's 360p label instead of inventing a separate 272p quality. If the player supplies only one file and has no quality menu, VidRush offers only that file. If other files are hidden until the website switches quality, change it in the player and refresh VidRush. This is not universal quality enumeration: private player APIs, separate browser-only audio/video streams, and browser-only HLS/DASH reconstruction remain unsupported by this fallback.

### Facebook Reels

1. Open the Reel's own link, such as `https://www.facebook.com/reel/VIDEO_ID`. Automatic preparation must be enabled.
2. Leave the VidRush popup closed while it prepares the available qualities. The badge becomes **1** when that Reel is ready.
3. Open VidRush, choose a quality and download. yt-dlp resolves the Reel's matching picture and sound tracks, and FFmpeg merges them when needed.
4. Moving to another Reel updates preparation when Facebook changes the address. Old choices are cleared while the new Reel is prepared. If the address still points to the previous Reel, open the current Reel's own link before downloading.

Reel feeds preload neighbouring videos and request small pieces of their files. VidRush uses the current Reel permalink with yt-dlp's existing Facebook extractor; it does not treat those pieces as independent ready videos. A login or extraction error is shown instead of falling back to an unrelated prefetched clip. Private or login-required Reels can still fail because VidRush does not export your browser login.

## Supported websites and limits

Support comes from yt-dlp's [supported sites](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md) and generic extractor. Website changes, authentication, regional restrictions, and anti-bot checks can still prevent a download.

- **DRM-protected videos are unsupported.**
- Login-required, private, subscription, age-restricted, or anti-bot-protected videos may fail. This version does not import browser cookies or credentials.
- Manual analysis normally sends the **page URL** to yt-dlp first, then scans permitted frames on failure. Automatic preparation can start from observed media sources. Facebook Reel permalinks always use the page extractor to avoid neighbouring clips and partial files. Generic player discovery does not need each player domain to be added individually. Proprietary transports, inaccessible browser responses, expired links, and authentication restrictions can still prevent downloading.
- Playlists are not downloaded as a batch. Open the individual video's own page.
- Live streams are outside the supported workflow for this version.
- Closing the popup keeps downloads running. Closing Chrome stops transfers. [Supported downloads](#pause-and-resume-a-download) with a saved checkpoint can be resumed manually.
- Paused downloads survive restarts. Completed, cancelled and failed jobs stay in the current Chrome session.
- The installer currently supports **Windows and Google Chrome**. Other browsers and operating systems are not configured automatically.

Use VidRush for videos you own or have permission to download.

## Update

### Check which version is installed

The bottom of the VidRush popup shows the installed extension version beside the connection status, even if the companion is disconnected. Chrome also shows it on VidRush's card at `chrome://extensions`. For the separate yt-dlp version, connect the companion, open the gear menu and expand **Support information**.

Every delivered update receives a higher extension version. Fixes use a patch bump (for example, 0.2.0 → 0.2.1); new features use a minor bump (0.2.1 → 0.3.0). Pull request checks reject an unchanged or lower version and mismatched project version files.

Updating the source folder or merging a PR alone does not change the installed copy. Run **Update.cmd**, finish active downloads, then click **Reload** on VidRush at `chrome://extensions`. Reopen VidRush and check the displayed version to confirm the update was activated.

**Still seeing an old version after Reload?** Open VidRush's **Details** at `chrome://extensions` and check **Loaded from**. Chrome may be using a different project clone. `Update.cmd` copies files to `%LOCALAPPDATA%\VidRush\extension`; it does not update other project clones. If Chrome points to a project folder, update that exact folder to the intended release or review branch, then reload. Check the version again before testing.

### Apply an update

**For extension/companion code updates, including folder-button fixes:**

1. Get the latest project files (`git pull`, or download and extract a fresh ZIP).
2. Double-click **`Update.cmd`**. This copies code only; it does not download tools, replace the runtime, edit your save-folder setting, or stop running downloads.
3. Wait for active downloads to finish, then open `chrome://extensions` and click **Reload** on VidRush. Reloading closes the old companion; the next popup starts the updated code. If the popup shows an old-helper warning, its **`تفعيل التحديث`** (Activate update) button reloads the extension after checking that no downloads are active.

Merging a pull request or updating the source folder alone does **not** update the installed copy. If the popup says the companion is old, run `Update.cmd` and reload the extension. The folder buttons remain disabled until the companion advertises support, so an outdated helper does not silently accept unavailable actions.

**For first-time installation or updating yt-dlp/FFmpeg/runtime files:**

1. Finish or cancel active downloads and close Chrome.
2. Update the project files (`git pull`, or replace the extracted project with a newer copy).
3. Run **`Install.cmd`** again. This installs current yt-dlp/FFmpeg releases and refreshes the companion and bundled Node.js executable.
4. The setup guide opens again. On `chrome://extensions`, click **Reload** on VidRush. If migrating from a project-folder install, remove the old entry and load the permanent folder instead.

Updates are manual. VidRush does not run an update service in the background. Setup reuses a compatible runtime; a missing or unsupported runtime is prepared automatically.

## Uninstall

Finish or delete any paused downloads before uninstalling. Uninstalling removes the saved checkpoints. Partial files in your video folder may remain but will no longer be resumable.

1. Close Chrome.
2. Double-click **`Uninstall.cmd`** in the project folder. If you deleted that folder after installation, download and extract another copy of the project first.
3. Open `chrome://extensions` and remove **VidRush**.
4. Delete the project folder if you no longer need it.

Uninstall removes the companion and its Chrome registration. **Downloaded videos are kept.** Node.js installed separately on your PC is also kept.

If you customized `downloadDir` to point inside the companion installation folder, the uninstaller refuses to delete it. Move your videos elsewhere and update that setting before retrying.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| No Node.js or programming tools are installed | That is fine: double-click `Install.cmd`. It downloads a private runtime automatically. Do not start `scripts/install.cjs` directly. |
| Setup fails to download Node.js | Check internet access to nodejs.org and rerun `Install.cmd`. A verified cached download is reused on retries. |
| Another setup is already running | Use the existing setup window and wait for it to finish before opening another one. |
| Installer fails while downloading | Check your connection and access to GitHub. Retry setup. Public GitHub API rate limits can require waiting before retrying. |
| Checksum verification fails | Do not use the downloaded file. Rerun setup; an upstream release may have changed during installation. |
| Installer cannot replace a file | Close Chrome and finish any downloads, then rerun setup. A running companion can lock its files. |
| Extension says the companion is unavailable | Run `Install.cmd` under the same Windows account as Chrome. Click `إعادة الاتصال` (Reconnect) in the popup. Check that `%LOCALAPPDATA%\VidRush\config.json` exists. |
| Chrome rejects the extension folder | Use the setup guide's Copy folder path button to select `%LOCALAPPDATA%\VidRush\extension`, rather than the project or a ZIP file. |
| Chrome or the setup tabs do not open | Open `%LOCALAPPDATA%\VidRush\setup-guide.html` manually. If Chrome is missing, use the official download link in that guide, then type `chrome://extensions` in Chrome. |
| No video or qualities found | Open the individual video page and press refresh in VidRush. Update yt-dlp by rerunning setup. The site may be unsupported or require authentication/DRM. |
| Analysis times out | Retry on the individual video's page. Analysis has a 90-second limit. Check the connection and update the companion. |
| yt-dlp says `Failed to extract` or `decompression` before analysis starts | Free space on the drive containing Windows TEMP (usually C:) and retry. The standalone yt-dlp executable needs space for its temporary runtime files. |
| Download fails with a site error | The original yt-dlp error appears in the download card. Update the companion. Authentication and anti-bot restrictions may still prevent downloading. |
| Quality list is old or selection expired | Press the circular-arrow button to analyze the page again. |
| Unsupported URL on a lesson that plays in Chrome | Start playback, reopen VidRush, and enable automatic scanning if offered. Review Chrome's access prompt and reopen the popup if it closed. See [Embedded players and signed-in lessons](#embedded-players-and-signed-in-lessons). |
| New/unknown player, missing scan button, or no source detected | Click the gear at the top of the popup, enable scanning, then restart playback and click **Refresh**. Choose the correct source if several videos are present. |
| Browser-file download stops when leaving a page | Keep the original video page open until the download completes. Reopen, play, and refresh the video before retrying. |
| Facebook Reel says `The browser returned an invalid video byte range` | [Update VidRush](#apply-an-update), refresh Facebook, and open the Reel's own link. VidRush uses yt-dlp's Reel formats instead of the feed's partial-file requests. |
| Player scan finds no source, or a stream returns 403 | Reload the lesson, start playback, and retry. Signed URLs can expire; some streams also need cookies or DRM and remain unsupported. Never paste account credentials into VidRush. |
| MP4 has sound only or picture only | Update VidRush and scan the page again. VidRush needs a source that provides both tracks. If it detects DRM, use the service's official playback options. |
| Postprocessing failed or the source has no readable audio track | Start playback, refresh VidRush, and select another detected source if available. Some HLS renditions cannot supply both tracks. The downloaded file may remain in your save folder, but it is marked failed. |
| Popup closes when choosing a folder | Finish or cancel the Windows dialog, then click VidRush again. The background connection retains your selection. |
| Folder picker is already open | Finish or cancel the existing Windows folder dialog before starting another selection. |
| Folder buttons are disabled, or the popup says the helper is old | Run `Update.cmd` from the latest project folder, finish active downloads, and activate the update or reload VidRush at `chrome://extensions`. Both installed code copies must be updated; merging alone is insufficient. |
| Open folder fails | The popup displays the Windows launch error. Check that the folder/drive exists; run `Update.cmd` and reload if using an older companion. |
| A folder cannot be saved or written to | Choose a writable folder on an available drive, check its permissions and free space, and retry. The previous folder remains selected if saving fails. |
| Download percentage restarts | Separate audio and video tracks have their own progress. Wait until the final status is Completed. |
| No download appears in Chrome's manager | This is expected. Use VidRush's Open folder button; the companion saves files directly. |
| Files stop after closing Chrome | Open **Downloads** and click **Resume** on a paused job. If no checkpoint exists, start a new download only if you want to download the file again. |
| Resume fails after a restart | Use the same Windows account and the original drive and folder. Leave the partial files untouched. See [Pause and resume](#pause-and-resume-a-download). |
| A cancelled download left files | Remove unwanted `.part` files or intermediate tracks manually once the download has stopped. |
| An existing video is not overwritten | VidRush intentionally uses yt-dlp's no-overwrite setting. Move or rename the existing file if you want a fresh download. |

## What is installed and what data is used?

The companion is installed under **`%LOCALAPPDATA%\VidRush`**, containing:

```text
VidRush/
  bin/                    yt-dlp.exe, ffmpeg.exe, ffprobe.exe
  resume/                 encrypted checkpoints for unfinished transfers
  runtime/node.exe        private runtime used by the companion
  setup-runtime/          downloaded Node.js runtime, when needed
  host/                   local companion JavaScript
  extension/              permanent copy loaded by Chrome
  setup-guide.html        final activation steps and copyable folder path
  host.cmd                Chrome's launcher
  config.json             local paths and extension ID
  com.vidrush.companion.json
```

Setup adds the current-user registry key:

```text
HKCU\Software\Google\Chrome\NativeMessagingHosts\com.vidrush.companion
```

Verified release downloads are cached in `%LOCALAPPDATA%\VidRush\cache` so a retry or reinstall can reuse the same release. Reuse requires a matching SHA-256 hash. Large releases use four partial HTTP downloads where supported. Uninstall removes this cache too.

There is no local web server or listening TCP port. Chrome starts the companion using [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging). The native host manifest and companion both check the extension origin.

The extension requests `activeTab`, `scripting`, `webRequest`, `nativeMessaging`, `storage`, and `webNavigation`, with standard HTTP/HTTPS host permissions so it can passively detect video streams and embedded iframe players automatically as videos play. `webRequest` observes media responses and minimal request context without modifying or blocking requests. Cookies, passwords, request bodies, and authorization headers are never exported.

The page URL or a discovered source and validated request context is passed to the local companion for yt-dlp. When you start a resumable download, VidRush saves the source links, request context, track selection, destination and progress in encrypted checkpoints under `%LOCALAPPDATA%\VidRush\resume`. Windows protects the encryption key for your user account. The video bytes are ordinary `.vidrush-*.part` files in your selected download folder. Keep them there until you finish or discard the download. Finishing or discarding removes its checkpoint. Session preparation metadata contains public video titles, quality choices, opaque selection tokens and status; it does not include source URLs, player fingerprints, cookies or authorization headers. `webNavigation` and a lightweight content observer detect new documents and player changes. Error messages redact URL query strings. Browser-file transfers use the original page's normal browser session and Service Worker; file bytes go only to your local companion through Native Messaging. They do not export session cookies. Setup connects to nodejs.org when it needs a runtime and GitHub for yt-dlp/FFmpeg. VidRush has no analytics or remote VidRush backend.

Third-party components retain their own licenses; see [THIRD_PARTY.md](THIRD_PARTY.md).

## Development and tests

For **development only**, install Node.js 22 or newer. End users do not need this step. Clone the repository or extract its ZIP, then run from the project root:

```powershell
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:browser
```

### Temporary test files

Starting in 0.8.1, each `npm test` or `npm run test:...` command creates its own temporary folder. When the tests finish, the runner removes that folder even if a test fails. This includes temporary files that yt-dlp leaves behind. Other runs, saved videos, paused downloads, development tools and screenshots in `artifacts/` stay in place.

Use the npm commands below to get automatic cleanup. Running a test file directly with Node skips the runner. You can run just the Reel tests with `npm run test:reels`. For a single unit test file, use `node scripts/run-tests.cjs --test tests/media.test.cjs`.

If Windows shuts down or the runner is forcibly stopped, a `vr-test-...` folder can remain in your temporary directory. Later tests leave old folders alone because another process may still be using them. Logs you save outside the test folder are also kept.

This change only affects development. Pull the updated project files to use it. No Chrome reload or companion update is required for test cleanup.

### Test coverage

`npm ci` installs development dependencies only; end users do not need it to run VidRush. Browser tests cover the existing popup flows, permission denial/enable/stop/revoke controls, cross-origin frame isolation, generic frame origins, real webRequest capture of extensionless HLS, and isolating media between tabs. A localhost Service Worker fixture serves a virtual MP4 that cannot be fetched by an external downloader; the real MAIN-world transfer is checked byte-for-byte, including cancellation and cleanup. Tests run in isolated temporary browser profiles. Automated tests do not download third-party videos or use your Chrome profile.

On Windows, test setup without relying on the system Node.js runtime:

```powershell
npm run test:bootstrap
```

This downloads and verifies a real portable LTS runtime in an isolated temporary location, exercises verified-cache reuse and corrupt-cache recovery, and does not register a companion or change Chrome. For unattended local setup checks, `Install.cmd -NoOpen` prepares everything without opening browser tabs.

To run an additional end-to-end native test on Windows **after installing the companion**:

```powershell
npm run test:native
npm run test:preparation -- --native
```

The first command generates an original test video using FFmpeg and tests real framed companion messages. A two-quality DASH stream requires the captured referrer, user agent, and origin on both manifest and segment requests. The browser-byte transport also saves the original MP4 byte-for-byte. The test persists an injected folder selection, restarts the companion, and checks real files in that Unicode folder. The graphical picker is mocked; temporary files are isolated from your regular downloads.

The second command opens the real extension in isolated Chromium, starts an original local video, and verifies that the badge and quality choices become ready **before any popup is opened**. It checks popup reuse, multiple players, source changes, SPA navigation and reloads. A test-only loopback bridge connects the worker to the real Companion/yt-dlp/FFprobe; it does not change your registered native host. The normal browser suite covers the same flow with deterministic native replies, plus delayed inspections and expired tokens.

To additionally check that Chrome can launch the **registered** native companion:

```powershell
npm run test:browser -- --native --installed
```

This optional Windows check uses the installed companion. Keep other Chrome windows closed during this test.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the component layout and message flow.
