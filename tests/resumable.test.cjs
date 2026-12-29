'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { Companion } = require('../host/companion.cjs');
const { buildMedia, publicMedia } = require('../host/media.cjs');

async function until(check) {
  const deadline = Date.now() + 20000;
  while (!check()) {
    if (Date.now() > deadline) assert.fail('Timed out waiting for a job state.');
    await wait(10);
  }
}

async function setup(t, pair = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vidrush-jobs-'));
  const configPath = path.join(root, 'config.json');
  const config = { downloadDir: path.join(root, 'saved مجلد') };
  const payload = Buffer.alloc(64 * 1024, 'abcdefghijk');
  const requests = [], messages = [], hosts = [];
  const server = http.createServer((req, res) => {
    const route = req.url.split('?')[0];
    const [start, end] = req.headers.range.slice(6).split('-').map(Number);
    const data = payload.subarray(start, end + 1);
    const headers = { 'Content-Range': `bytes ${start}-${end}/${payload.length}`, 'Content-Length': data.length, ETag: '"original"' };
    requests.push({ route, start, end, url: req.url, ifRange: req.headers['if-range'] });
    if (server.mode === 'ignore') return res.writeHead(200).end(payload);
    if (server.mode === 'expire' && req.url.includes('private')) return res.writeHead(403).end();
    if (server.mode === 'changed') headers.ETag = '"updated"';
    if (server.mode === 'weak') headers.ETag = 'W/"weak"';
    res.writeHead(206, headers);
    if (end && server.hold === route) {
      server.pending = res;
      return res.write(data.subarray(0, 4096));
    }
    res.end(data);
  });
  server.hold = pair ? '/audio' : '/video';
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const info = { id: '123', extractor: 'Example', title: 'Example <> title', formats: [
    { format_id: 'v', protocol: 'http', ext: 'mp4', url: base + '/video?private=123', vcodec: 'h264', acodec: pair ? 'none' : 'aac', height: 720 },
    ...(pair ? [
      { format_id: 'original', protocol: 'http', ext: 'm4a', url: base + '/audio?private=123', vcodec: 'none', acodec: 'aac', language: 'en' },
      { format_id: 'other', protocol: 'http', ext: 'm4a', url: base + '/dub?private=123', vcodec: 'none', acodec: 'aac', language: 'ar' },
    ] : []),
  ] };
  const media = buildMedia(info, true);
  assert.doesNotMatch(JSON.stringify(publicMedia(media)), /private|http:/);
  const choice = media.options.find(option => !pair || option.audioTrackId === 'en').id;
  let host;
  const connect = () => {
    host = new Companion({ ...config }, event => messages.push(event), undefined, { configPath });
    hosts.push(host);
    host.startJob = () => { server.fallbacks = (server.fallbacks || 0) + 1; };
    host.rememberMedia({ ...media, url: base + '/page' });
    return host;
  };
  connect();
  t.after(async () => {
    await Promise.all(hosts.map(item => item.close()));
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const send = async (action, jobId, more) => {
    const id = String(messages.length);
    await host.handle({ id, action, jobId, ...more });
    return messages.findLast(message => message.id === id);
  };
  const request = async (...args) => {
    const result = await send(...args);
    assert.equal(result.ok, true, result.error);
    return result.data;
  };
  const start = async () => {
    const job = await request('download', null, { token: media.token, choice });
    return host.jobs.get(job.id);
  };
  const partial = (job, index = 0) => path.join(job.downloadDir, `.vidrush-${job.id}-${index}.part`);
  const pause = async () => {
    const job = await start();
    await until(() => job.canPause && job.received === (pair ? payload.length : 0) + 4096);
    const state = await request('pause', job.id);
    assert.equal(state.status, 'paused');
    assert.equal(state.received, job.received);
    return job;
  };
  return { server, requests, messages, config, host, connect, send, request, start, pause, payload, partial, info };
}

test('paused job survives host replacement, retains its folder, and continues from the exact saved byte', async t => {
  const f = await setup(t);
  const job = await f.pause();
  const calls = f.requests.length;
  await f.host.close();
  f.config.downloadDir += '-changed';
  const host = f.connect();
  const restored = await f.request('status');
  assert.equal(restored.length, 1);
  assert.equal(restored[0].status, 'paused');
  assert.equal(restored[0].downloadDir, job.downloadDir);
  assert.equal(restored[0].received, 4096);
  assert.equal(f.requests.length, calls);
  f.server.hold = false;
  await f.request('resume', job.id, { downloadDir: 'wrong', offset: 1, url: 'https://wrong.example/' });
  assert.equal((await f.send('resume', job.id)).ok, false);
  const current = host.jobs.get(job.id);
  await until(() => current.status === 'completed');
  assert.equal(f.requests.length, calls + 1);
  assert.equal(f.requests.at(-1).start, 4096);
  assert.equal(f.requests.at(-1).ifRange, '"original"');
  assert.deepEqual(fs.readFileSync(path.join(job.downloadDir, current.filename)), f.payload);
  assert.deepEqual(await host.resumable.store.list(), []);
  assert.doesNotMatch(JSON.stringify(f.messages), /private|headers|digest|etag|http:|selector/i);
  f.connect();
  assert.deepEqual(await f.request('status'), []);
});

test('changed source, ignored ranges and tampered partial never trigger a new download or append', async t => {
  const f = await setup(t);
  const job = await f.pause();
  const file = f.partial(job);
  const bytes = fs.readFileSync(file);
  for (const mode of ['changed', 'ignore']) {
    f.server.mode = mode;
    const calls = f.requests.length;
    await f.request('resume', job.id);
    await until(() => job.status === 'paused');
    assert.equal(job.errorCode, 'UNSAFE_RESUME');
    assert.equal(f.requests.length, calls + 1);
    assert.equal(f.requests.at(-1).start, bytes.length);
    assert.deepEqual(fs.readFileSync(file), bytes);
  }
  const calls = f.requests.length;
  for (const altered of [Buffer.alloc(bytes.length), bytes.subarray(1), Buffer.concat([bytes, bytes]), null]) {
    if (altered) fs.writeFileSync(file, altered);
    else fs.unlinkSync(file);
    await f.request('resume', job.id);
    await until(() => job.status === 'paused');
    assert.equal(job.errorCode, 'UNSAFE_RESUME');
    assert.equal(f.requests.length, calls);
  }
  assert.equal(f.server.fallbacks, undefined);
  assert.equal((await f.send('cancel', job.id)).ok, false);
  await f.request('cancel', job.id, { discard: true });
  assert.equal(job.status, 'cancelled');
  assert.deepEqual(await f.host.resumable.store.list(), []);
});

test('expired URL only refreshes for the original extractor, ID, path, quality and validator', async t => {
  const f = await setup(t);
  const job = await f.pause();
  f.server.hold = false;
  f.server.mode = 'expire';
  const fresh = structuredClone(f.info);
  fresh.formats[0].url = fresh.formats[0].url.replace('private', 'renewed');
  f.host.run = async args => {
    assert.ok(args.includes('--skip-download'));
    return JSON.stringify(fresh);
  };
  fresh.id = 'wrong';
  await f.request('resume', job.id);
  await until(() => job.status === 'paused');
  assert.equal(job.errorCode, 'UNSAFE_RESUME');
  assert.equal(f.requests.length, 3);
  fresh.id = f.info.id;
  await f.request('resume', job.id);
  await until(() => job.status === 'completed');
  assert.match(f.requests.at(-1).url, /renewed/);
  assert.deepEqual(f.requests.slice(2).map(r => r.start), [4096, 4096, 4096]);
  assert.equal(f.server.fallbacks, undefined);
});

test('paused jobs release slots, duplicate actions are refused and discarding deletes only owned parts', async t => {
  const f = await setup(t);
  const job = await f.pause();
  const second = await f.start(), third = await f.start();
  assert.match((await f.send('resume', job.id)).error, /Two downloads/);
  assert.equal((await f.send('pause', job.id)).ok, false);
  await f.request('cancel', second.id);
  await f.request('cancel', third.id);
  assert.equal((await f.send('cancel', job.id)).ok, false);
  assert.ok(fs.existsSync(f.partial(job)));
  await f.request('cancel', job.id, { discard: true });
  assert.ok(!fs.existsSync(f.partial(job)));
  assert.equal((await f.send('resume', job.id)).ok, false);
  assert.deepEqual(await f.host.resumable.store.list(), []);
});

test('two tracks resume only the selected audio, keep both files on failed verification, and retry without HTTP', async t => {
  const f = await setup(t, true);
  const job = await f.pause();
  assert.match(job.quality, /English/);
  assert.ok(f.requests.every(req => req.route !== '/dub'));
  assert.deepEqual(fs.readFileSync(f.partial(job)), f.payload);
  f.host.config.ffmpegPath = 'tools';
  f.host.run = async args => {
    assert.deepEqual(args.filter(file => file.endsWith('.part')), [f.partial(job), f.partial(job, 1)]);
    fs.writeFileSync(args.at(-1), 'merged');
  };
  f.host.verifySavedVideo = async () => { throw new Error('Missing audio.'); };
  f.server.hold = false;
  await f.request('resume', job.id);
  await until(() => job.status === 'paused');
  assert.equal(job.errorCode, 'PROCESSING_FAILED');
  assert.equal(f.requests.at(-1).start, 4096);
  assert.equal(f.requests.at(-1).route, '/audio');
  const count = f.requests.length;
  assert.deepEqual(fs.readFileSync(f.partial(job, 1)), f.payload);
  f.host.verifySavedVideo = async () => {};
  await f.request('resume', job.id);
  await until(() => job.status === 'completed');
  assert.equal(count, f.requests.length);
  assert.deepEqual(fs.readdirSync(job.downloadDir), [job.filename]);
});

test('interrupted connection keeps a verified checkpoint, while a weak initial validator uses the ordinary path', async t => {
  const f = await setup(t);
  const job = await f.start();
  await until(() => job.canPause);
  f.server.pending.destroy();
  await until(() => job.status === 'paused');
  assert.equal(job.errorCode, 'INTERRUPTED');
  f.server.hold = false;
  await f.request('resume', job.id);
  await until(() => job.status === 'completed');
  assert.deepEqual(fs.readFileSync(path.join(job.downloadDir, job.filename)), f.payload);
  f.server.mode = 'weak';
  const ordinary = await f.start();
  await until(() => f.server.fallbacks === 1);
  assert.equal((await f.send('pause', ordinary.id)).ok, false);
  assert.deepEqual(await f.host.resumable.store.list(), []);
});
