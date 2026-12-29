'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { probeSource, transferRange } = require('../host/range-transfer.cjs');

async function fixture(t, data = Buffer.from('0123456789')) {
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push(request.headers);
    const [start, end] = request.headers.range.slice(6).split('-').map(Number);
    const body = data.subarray(start, end + 1);
    const headers = {
      'Content-Length': body.length,
      'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length,
      ETag: '"v1"',
    };
    if (server.reply) return server.reply(response, headers, body);
    response.writeHead(206, headers).end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return { source: { url: 'http://127.0.0.1:' + server.address().port + '/file?private=secret' }, requests, server };
}

test('range transfer resumes from the exact offset, pins each block and awaits writes in order', async t => {
  const data = Buffer.alloc(4 * 1024 * 1024 + 79, 'abcde');
  const { source, requests } = await fixture(t, data);
  source.headers = { 'User-Agent': 'test', Referer: 'https://site.example/', Cookie: 'secret', Range: 'bytes=0-', 'IF-RANGE': '"wrong"', 'Accept-Encoding': 'gzip' };
  const identity = await probeSource(source);
  assert.deepEqual(identity, { etag: '"v1"', total: data.length });
  const chunks = [];
  let writing = false;
  let concurrent = false;
  await transferRange(source, identity, 37, undefined, async chunk => {
    if (writing) concurrent = true;
    writing = true;
    await new Promise(resolve => setImmediate(resolve));
    chunks.push(chunk);
    writing = false;
  });
  assert.equal(concurrent, false);
  assert.equal(writing, false);
  assert.ok(chunks.every(chunk => Buffer.isBuffer(chunk) && chunk.length <= 1024 * 1024));
  assert.deepEqual(Buffer.concat(chunks), data.subarray(37));
  assert.deepEqual(requests.map(req => req.range), ['bytes=0-0', 'bytes=37-4194340', 'bytes=4194341-4194382']);
  assert.deepEqual(requests.map(req => req['if-range']), [undefined, '"v1"', '"v1"']);
  for (const req of requests) {
    assert.equal(req['accept-encoding'], 'identity');
    assert.equal(req['user-agent'], 'test');
    assert.equal(req.referer, 'https://site.example/');
    assert.equal(req.cookie, undefined);
  }
});

test('pausing a live response stops writes and permits an exact continuation', async t => {
  const { source, requests, server } = await fixture(t);
  const identity = await probeSource(source);
  const controller = new AbortController();
  server.reply = (res, headers, body) => res.writeHead(206, headers).write(body.subarray(0, 2));
  let saved = '';
  await assert.rejects(transferRange(source, identity, 0, controller.signal, async chunk => {
    saved += chunk.toString();
    controller.abort();
  }), { name: 'AbortError' });
  assert.equal(saved, '01');
  server.reply = null;
  await transferRange(source, identity, saved.length, undefined, async chunk => { saved += chunk.toString(); });
  assert.equal(saved, '0123456789');
  assert.deepEqual(requests.map(req => req.range), ['bytes=0-0', 'bytes=0-9', 'bytes=2-9']);
  await assert.rejects(probeSource(source, controller.signal), { name: 'AbortError' });
  assert.equal(requests.length, 3);
});

test('unsupported probes and unsafe responses never supply a replacement download', async t => {
  const { source, requests, server } = await fixture(t);
  const identity = await probeSource(source);
  let writes = 0;
  const write = async () => writes++;
  server.reply = (res, headers, body) => {
    delete headers.ETag;
    res.writeHead(206, { ...headers, 'Last-Modified': new Date().toUTCString() }).end(body);
  };
  assert.equal(await probeSource(source), null);
  await assert.rejects(transferRange(source, identity, 2, undefined, write), { code: 'UNSAFE_RANGE' });
  const cases = [
    [200, {}], [302, { Location: source.url }], [416, {}],
    [206, { ETag: 'W/"v1"' }], [206, { ETag: 'v1' }], [206, { ETag: ['"v1"', '"v2"'] }],
    [206, { 'Content-Range': 'bytes 0-1/10' }], [206, { 'Content-Range': 'bytes 0-0/*' }],
    [206, { 'Content-Length': 12 }], [206, { 'Content-Encoding': 'gzip' }],
    [206, { 'Content-Type': 'multipart/byteranges' }],
  ];
  for (const [status, extra] of cases) {
    server.reply = (res, headers, body) => res.writeHead(status, { ...headers, ...extra }).end(body);
    assert.equal(await probeSource(source), null);
    await assert.rejects(transferRange(source, identity, 2, undefined, write), { code: 'UNSAFE_RANGE' });
  }
  for (const extra of [{ ETag: '"v2"' }, { 'Content-Range': 'bytes 2-9/11' }, { 'Content-Range': 'bytes 2-8/10' }]) {
    server.reply = (res, headers, body) => res.writeHead(206, { ...headers, ...extra }).end(body);
    await assert.rejects(transferRange(source, identity, 2, undefined, write), { code: 'UNSAFE_RANGE' });
  }
  const previousCount = requests.length;
  for (const offset of [-1, 0.5, 11, NaN]) {
    await assert.rejects(transferRange(source, identity, offset, undefined, write), { code: 'UNSAFE_RANGE' });
  }
  await assert.rejects(transferRange(source, { ...identity, etag: null }, 2, undefined, write), { code: 'UNSAFE_RANGE' });
  assert.equal(requests.length, previousCount);
  assert.equal(writes, 0);
});

test('a failed checkpoint stops the stream and preserves the unsafe-resume result', async t => {
  const { source, requests } = await fixture(t);
  const identity = await probeSource(source);
  await assert.rejects(transferRange(source, identity, 6, undefined, async () => {
    throw Object.assign(new Error('Cannot verify this download.'), { code: 'UNSAFE_RESUME' });
  }), { code: 'UNSAFE_RESUME' });
  assert.deepEqual(requests.map(req => req.range), ['bytes=0-0', 'bytes=6-9']);
});

test('only expired links signal refresh, and interrupted bodies cannot pass as completed', async t => {
  const { source, requests, server } = await fixture(t);
  const identity = await probeSource(source);
  let writes = 0;
  const write = async () => writes++;
  for (const status of [401, 403, 410]) {
    server.reply = res => res.writeHead(status).end('private=secret');
    await assert.rejects(transferRange(source, identity, 5, undefined, write), {
      code: 'SOURCE_EXPIRED', message: 'The video link is no longer available.',
    });
  }
  assert.equal(writes, 0);
  server.reply = (res, headers, body) => res.writeHead(206, { ...headers, Connection: 'close' }).end(body.subarray(0, 1));
  await assert.rejects(transferRange(source, identity, 5, undefined, write), /transfer was interrupted/);
  assert.deepEqual(requests.slice(1).map(req => req.range), Array(4).fill('bytes=5-9'));
});
