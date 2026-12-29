'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { once } = require('node:events');
const { spawn, execFileSync } = require('node:child_process');
const { encode, createDecoder } = require('../host/protocol.cjs');
const assert = require('node:assert/strict');
const { Companion } = require('../host/companion.cjs');
const root = path.resolve(__dirname, '..');

async function main() {
  if (process.platform !== 'win32') throw new Error('The native integration test currently requires Windows.');
  const installedRoot = path.join(process.env.LOCALAPPDATA, 'VidRush');
  const configPath = path.join(installedRoot, 'config.json');
  if (!fs.existsSync(configPath)) throw new Error('Run Install.cmd before this test.');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'vidrush-native-'));
  let server, child;
  const pending = new Map(), events = [];
  try {
    fs.cpSync(path.join(root, 'host'), path.join(fixture, 'host'), { recursive: true, filter: () => true });
    config.downloadDir = path.join(fixture, 'downloads');
    const testConfig = path.join(fixture, 'config.json');
    fs.writeFileSync(testConfig, JSON.stringify(config));
    const selectedDirectory = path.join(fixture, 'chosen مجلد with spaces');
    fs.mkdirSync(selectedDirectory);
    let selection;
    const chooser = new Companion(config, result => { selection = result; }, undefined, {
      configPath: testConfig, selectFolder: async () => selectedDirectory,
    });
    await chooser.handle({ id: 'selection', action: 'chooseFolder' });
    assert.equal(selection.ok, true);
    assert.equal(JSON.parse(fs.readFileSync(testConfig, 'utf8')).downloadDir, selectedDirectory);
    config.downloadDir = selectedDirectory;
    const video = path.join(fixture, 'sample.mp4');
    execFileSync(path.join(config.ffmpegPath, 'ffmpeg.exe'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', video], { windowsHide: true });
    for (const [track, name] of [['a', 'audio-only.mp4'], ['v', 'video-only.mp4']]) {
      execFileSync(path.join(config.ffmpegPath, 'ffmpeg.exe'), ['-hide_banner', '-loglevel', 'error', '-i', video, '-map', '0:' + track, '-c', 'copy', '-movflags', '+faststart', path.join(fixture, name)], { windowsHide: true });
    }
    execFileSync(path.join(config.ffmpegPath, 'ffmpeg.exe'), ['-hide_banner', '-loglevel', 'error', '-i', video,
      '-map', '0:v', '-map', '0:v', '-map', '0:a', '-c:v', 'libx264', '-filter:v:0', 'scale=640:360', '-filter:v:1', 'scale=320:180',
      '-b:v:0', '300k', '-b:v:1', '150k', '-c:a', 'aac', '-f', 'dash', path.join(fixture, 'manifest.mpd')], { windowsHide: true, cwd: fixture });
    const transport = path.join(fixture, 'with-audio.ts');
    execFileSync(path.join(config.ffmpegPath, 'ffmpeg.exe'), ['-hide_banner', '-loglevel', 'error', '-i', video, '-map', '0:v', '-map', '0:a',
      '-c', 'copy', '-streamid', '0:256', '-streamid', '1:257', '-f', 'mpegts', transport], { windowsHide: true });
    const transportBytes = fs.readFileSync(transport);
    const packets = [];
    // Leave the program map's AAC entry in place, but remove its audio packets.
    // FFprobe should see the declared track with zero channels and sample rate.
    for (let offset = 0; offset < transportBytes.length; offset += 188) {
      const packet = transportBytes.subarray(offset, offset + 188);
      assert.equal(packet[0], 0x47);
      if ((packet.readUInt16BE(1) & 0x1fff) !== 257) packets.push(packet);
    }
    fs.writeFileSync(path.join(fixture, 'without-audio.ts'), Buffer.concat(packets));
    for (const [name, segment] of [['rendition', 'without-audio.ts'], ['clear-hls.m3u8', 'with-audio.ts']]) {
      fs.writeFileSync(path.join(fixture, name), '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,\n' + segment + '\n#EXT-X-ENDLIST\n');
    }
    let changeHlsAfterInspection = false;
    const payload = fs.readFileSync(video);
    const ranges = [];
    const etag = '"sample-v1"';
    const resumableFiles = new Map([
      ['resumable.mp4', payload],
      ['resumable-video.mp4', fs.readFileSync(path.join(fixture, 'video-only.mp4'))],
      ['resumable-audio.mp4', fs.readFileSync(path.join(fixture, 'audio-only.mp4'))],
    ]);
    let changed = false;
    server = http.createServer((req, res) => {
      const requestName = req.url.slice(1);
      if (resumableFiles.has(requestName)) {
        const payload = resumableFiles.get(requestName);
        const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', ETag: changed ? '"sample-v2"' : etag };
        const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
        const validator = req.headers['if-range'];
        ranges.push([req.headers.range, validator]);
        // Serve ordinary inspection requests and emulate the full 200 response
        // that If-Range permits when the representation changes.
        if (!match || (validator && validator !== headers.ETag)) {
          res.writeHead(200, { ...headers, 'Content-Length': payload.length });
          return res.end(req.method === 'HEAD' ? undefined : payload);
        }
        const start = Number(match[1]);
        const end = Math.min(Number(match[2] || payload.length - 1), payload.length - 1);
        res.writeHead(206, { ...headers, 'Content-Length': end - start + 1,
          'Content-Range': 'bytes ' + start + '-' + end + '/' + payload.length });
        // Hold the first transfer open at a known point until pause or process exit.
        if (validator && start === 0 && requestName !== 'resumable-video.mp4') return res.write(payload.subarray(0, 4096));
        return res.end(payload.subarray(start, end + 1));
      }
      const name = requestName === 'late-hls.m3u8' ? (changeHlsAfterInspection ? 'rendition' : 'clear-hls.m3u8') : requestName;
      if (!/^(sample\.mp4|(?:audio|video)-only\.mp4|manifest\.mpd|(?:init|chunk)-stream[\w.-]+\.m4s|rendition|clear-hls\.m3u8|with(?:out)?-audio\.ts)$/.test(name)) { res.writeHead(404); res.end(); return; }
      if (!name.endsWith('.mp4') && (req.headers.referer !== `http://127.0.0.1:${server.address().port}/lesson` || req.headers['user-agent'] !== 'VidRush test browser' || req.headers.origin !== 'https://player.test')) { res.writeHead(403); res.end('Video request context required'); return; }
      const file = path.join(fixture, name);
      if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
      const body = fs.readFileSync(file);
      const contentType = name === 'rendition' || name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl'
        : name.endsWith('.mpd') ? 'application/dash+xml' : name.endsWith('.ts') ? 'video/mp2t' : 'video/mp4';
      res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/sample.mp4`;
    const origin = `chrome-extension://${config.extensionId}/`;
    const startHost = () => {
      child = spawn(config.nodePath, [path.join(fixture, 'host', 'index.cjs'), origin], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', data => { stderr += data.toString(); });
      child.stdout.on('data', createDecoder(message => {
        if (message.event) events.push(message);
        else {
          const request = pending.get(message.id);
          if (!request) return;
          clearTimeout(request.timer); pending.delete(message.id);
          message.ok ? request.resolve(message.data) : request.reject(new Error(request.description + ': ' + message.error));
        }
      }));
      child.on('exit', code => {
        for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error(`Host exited ${code}: ${stderr}`)); }
        pending.clear();
      });
    };
    startHost();
    let id = 0;
    const request = (action, data = {}) => new Promise((resolve, reject) => {
      const key = String(++id);
      const timer = setTimeout(() => { pending.delete(key); reject(new Error(`Timed out: ${action}`)); }, 100000);
      pending.set(key, { resolve, reject, timer, description: action + (data.url ? ' ' + new URL(data.url).pathname : '') });
      child.stdin.write(encode({ id: key, action, ...data }));
    });
    const waitForJob = async (id, accept = () => false) => {
      const deadline = Date.now() + 90000;
      while (Date.now() < deadline) {
        const event = events.find(event => event.job?.id === id && (accept(event.job) || ['completed', 'failed'].includes(event.job.status)));
        if (event) return event.job;
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      throw new Error('Timed out waiting for job ' + id);
    };
    const ping = await request('ping');
    assert.ok(ping.version);
    assert.equal(ping.downloadDir, selectedDirectory);
    const media = await request('inspect', { url });
    assert.ok(media.options.length);
    assert.equal(media.options[0].height, 360);
    for (const name of ['audio-only.mp4', 'video-only.mp4']) {
      await assert.rejects(request('inspect', { url: new URL(name, url).href }), /both a video track and an audio track/);
    }
    const job = await request('download', { token: media.token, choice: media.options[0].id });
    const complete = await waitForJob(job.id);
    assert.equal(complete.status, 'completed', complete.error);
    const files = fs.readdirSync(config.downloadDir).filter(file => file.endsWith('.mp4'));
    assert.equal(files.length, 1);
    assert.deepEqual(fs.readFileSync(path.join(config.downloadDir, files[0])), payload);
    assert.ok(events.some(event => event.job?.percent > 0));
    assert.equal(ping.capabilities.pauseResume, true);
    const resumable = await request('inspect', { url: new URL('resumable.mp4', url).href });
    const beginPartial = async () => {
      const job = await request('download', { token: resumable.token, choice: resumable.options[0].id });
      const partial = await waitForJob(job.id, value => value.canPause || value.error);
      assert.equal(partial.canPause, true, partial.error);
      assert.ok(partial.received > 0 && partial.received < payload.length);
      return partial;
    };
    const paused = await request('pause', { jobId: (await beginPartial()).id });
    assert.equal(paused.status, 'paused');
    const interrupted = await beginPartial();
    const closed = once(child, 'close');
    child.kill('SIGKILL');
    await closed;
    ranges.length = 0;
    events.length = 0;
    startHost();
    const restored = await request('status');
    assert.equal(restored.length, 2);
    assert.deepEqual(ranges, [], 'Restoring jobs must not contact their sources.');
    for (const previous of [paused, interrupted]) {
      const job = restored.find(value => value.id === previous.id);
      assert.equal(job.status, 'paused');
      assert.equal(job.received, previous.received);
      assert.equal(job.downloadDir, selectedDirectory);
      assert.equal(job.quality, previous.quality);
      const expected = ['bytes=' + job.received + '-' + (payload.length - 1), etag];
      if (previous === paused) {
        changed = true;
        await request('resume', { jobId: job.id });
        const unsafe = await waitForJob(job.id, value => value.status === 'paused');
        assert.equal(unsafe.errorCode, 'UNSAFE_RESUME');
        assert.equal(unsafe.received, job.received);
        assert.deepEqual(ranges.splice(0), [expected], 'An ignored range must not trigger a retry from zero.');
        changed = false;
      }
      await request('resume', { jobId: job.id });
      const done = await waitForJob(job.id);
      assert.equal(done.status, 'completed', done.error);
      assert.deepEqual(ranges.splice(0), [expected]);
      assert.deepEqual(fs.readFileSync(path.join(selectedDirectory, done.filename)), payload);
    }
    console.log('Paused and interrupted jobs survived forced host termination, refused a changed file and resumed at their saved offsets byte-for-byte.');
    const pair = await request('inspect', {
      url: new URL('resumable-video.mp4', url).href,
      audioUrl: new URL('resumable-audio.mp4', url).href,
    });
    const pairJob = await request('download', { token: pair.token, choice: pair.options[0].id });
    const videoBytes = resumableFiles.get('resumable-video.mp4').length;
    const audioBytes = resumableFiles.get('resumable-audio.mp4').length;
    const partialAudio = await waitForJob(pairJob.id, value => value.received > videoBytes || value.error);
    assert.equal(partialAudio.canPause, true, partialAudio.error);
    const stopped = await request('pause', { jobId: pairJob.id });
    assert.equal(stopped.status, 'paused');
    ranges.length = 0;
    await request('resume', { jobId: pairJob.id });
    const joined = await waitForJob(pairJob.id, value => value.error);
    assert.equal(joined.status, 'completed', joined.error);
    assert.deepEqual(ranges, [['bytes=' + (stopped.received - videoBytes) + '-' + (audioBytes - 1), etag]]);
    const saved = JSON.parse(execFileSync(path.join(config.ffmpegPath, 'ffprobe.exe'), [
      '-v', 'quiet', '-show_streams', '-of', 'json', path.join(selectedDirectory, joined.filename),
    ], { encoding: 'utf8', windowsHide: true }));
    assert.deepEqual(saved.streams.map(stream => stream.codec_type), ['video', 'audio']);
    console.log('Resumed only the unfinished audio track and verified the merged MP4 with FFprobe.');
    assert.equal(ping.capabilities.pageSources, true);
    const headers = { referer: new URL('lesson', url).href, userAgent: 'VidRush test browser', origin: 'https://player.test' };
    const hls = await request('inspect', { ...headers, url: new URL('clear-hls.m3u8', url).href });
    assert.equal(hls.options[0].height, 360);
    const hlsJob = await request('download', { token: hls.token, choice: hls.options[0].id });
    const hlsDone = await waitForJob(hlsJob.id);
    assert.equal(hlsDone.status, 'completed', hlsDone.error);
    await assert.rejects(request('inspect', { ...headers, url: new URL('rendition', url).href }), /both a video track and an audio track/);
    const late = await request('inspect', { ...headers, url: new URL('late-hls.m3u8', url).href });
    changeHlsAfterInspection = true;
    const lateJob = await request('download', { token: late.token, choice: late.options[0].id });
    const lateFailure = await waitForJob(lateJob.id);
    assert.equal(lateFailure.status, 'failed');
    assert.match(lateFailure.error, /no readable audio track/);
    console.log('HLS with valid AAC completed. An extensionless playlist with unreadable AAC was rejected early, and a later source change produced a specific postprocessing error.');

    const dash = await request('inspect', { ...headers, url: new URL('manifest.mpd', url).href, title: 'Authorized embedded lesson' });
    assert.equal(dash.title, 'Authorized embedded lesson');
    assert.ok(dash.options.some(option => option.height === 360));
    const lowQuality = dash.options.find(option => option.height === 180);
    assert.ok(lowQuality, 'The lower resolution must be selectable.');
    const mergedJob = await request('download', { token: dash.token, choice: lowQuality.id });
    const merged = await waitForJob(mergedJob.id);
    assert.equal(merged.status, 'completed', merged.error);
    const mergedFile = path.join(config.downloadDir, merged.filename);
    const probe = JSON.parse(execFileSync(path.join(config.ffmpegPath, 'ffprobe.exe'), ['-v', 'quiet', '-show_streams', '-of', 'json', mergedFile], { encoding: 'utf8', windowsHide: true }));
    assert.equal(probe.streams.find(stream => stream.codec_type === 'video').height, 180);
    assert.ok(probe.streams.some(stream => stream.codec_type === 'audio'));
    assert.equal(ping.capabilities.browserTransfer, true);
    assert.equal(ping.capabilities.browserQualities, true);
    assert.equal(ping.capabilities.analysisCache, true);
    const browser = await request('prepareBrowser', { metadata: { title: 'Browser-streamed original test video', variants: [
      { ext: 'webm', bytes: 16, height: 180, label: '180p' },
      { ext: 'mp4', bytes: payload.length, height: 360, label: '360p' },
    ] } });
    assert.equal(browser.options.length, 2);
    assert.deepEqual(await request('cachedMedia', { token: browser.token }), { available: true });
    assert.deepEqual(await request('cachedMedia', { token: 'expired-selection' }), { available: false });
    const browserJob = await request('download', { token: browser.token, choice: browser.options[1].id });
    assert.match(browserJob.quality, /^360p/);
    for (let offset = 0; offset < payload.length; offset += 65536) {
      const chunk = payload.subarray(offset, offset + 65536);
      const ack = await request('browserChunk', { jobId: browserJob.id, offset, data: chunk.toString('base64') });
      assert.equal(ack.received, offset + chunk.length);
    }
    await request('browserFinish', { jobId: browserJob.id });
    const completedBrowser = events.find(event => event.job?.id === browserJob.id && event.job.status === 'completed');
    assert.ok(completedBrowser);
    assert.deepEqual(fs.readFileSync(path.join(config.downloadDir, completedBrowser.job.filename)), payload);
    const audioOnly = fs.readFileSync(path.join(fixture, 'audio-only.mp4'));
    const partial = await request('prepareBrowser', { metadata: { title: 'Audio-only MP4', ext: 'mp4', bytes: audioOnly.length } });
    const partialJob = await request('download', { token: partial.token, choice: partial.options[0].id });
    await request('browserChunk', { jobId: partialJob.id, offset: 0, data: audioOnly.toString('base64') });
    await assert.rejects(request('browserFinish', { jobId: partialJob.id }), /both a video track and an audio track/);
    assert.ok(events.some(event => event.job?.id === partialJob.id && event.job.status === 'failed'));
    assert.ok(!fs.readdirSync(config.downloadDir).some(file => file.includes(partialJob.id) && file.endsWith('.mp4')));
    console.log('Audio-only and silent MP4s were rejected despite the video/mp4 response type. Browser-only audio was not published as a completed file.');
    console.log('Framed browser transport saved the second quality with its own size and container, byte-for-byte through the native companion.');
    console.log('Real DASH download required the saved referrer for manifest and segments, selected 180p, and merged separate audio successfully.');
    await assert.rejects(request('inspect', { url: 'file:///C:/private' }), /HTTP|URL/);
    console.log(`Real yt-dlp ${ping.version}: native ping, analysis, quality selection, progress, downloaded bytes, and invalid URL handling passed.`);
    // Ensure a direct invocation from a different extension origin is rejected too.
    const denied = spawn(config.nodePath, [path.join(fixture, 'host', 'index.cjs'), 'chrome-extension://untrusted/'], { windowsHide: true, stdio: 'pipe' });
    let deniedError = '';
    denied.stderr.on('data', data => { deniedError += data.toString(); });
    const deniedExit = await new Promise(resolve => denied.on('exit', resolve));
    assert.equal(deniedExit, 1);
    assert.match(deniedError, /Unauthorized/);
    console.log('Untrusted native caller was rejected.');
    console.log('A selected Unicode folder persisted across companion restart and received the actual downloads.');
  } finally {
    for (const request of pending.values()) clearTimeout(request.timer);
    if (child && child.exitCode === null) {
      child.stdin.end();
      await new Promise(resolve => { child.once('exit', resolve); setTimeout(() => { child.kill(); resolve(); }, 3000).unref(); });
    }
    if (server) await new Promise(resolve => server.close(resolve));
    const relative = path.relative(os.tmpdir(), fixture);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) fs.rmSync(fixture, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
