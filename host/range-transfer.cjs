'use strict';

const http = require('node:http');
const https = require('node:https');
const { validateUrl } = require('./media.cjs');

const blockBytes = 4 * 1024 * 1024;
const maxChunk = 1024 * 1024;

function unsafeRange() {
  return Object.assign(new Error('The video source could not be verified for safe resumption.'), { code: 'UNSAFE_RANGE' });
}

function validIdentity(identity) {
  return Number.isSafeInteger(identity?.total) && identity.total > 0 && identity.total <= 2 ** 41 &&
    typeof identity.etag === 'string' && /^"[\x21\x23-\x7e]+"$/.test(identity.etag);
}

function checkResponse(response, start, end, expected) {
  if ([401, 403, 410].includes(response.statusCode)) {
    throw Object.assign(new Error('The video link is no longer available.'), { code: 'SOURCE_EXPIRED' });
  }
  const headers = response.headers;
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(headers['content-range']);
  const actual = { total: Number(range?.[3]), etag: headers.etag };
  // If-Range can legally return the entire resource (200). Never append it,
  // or trust an offset alone without the same strong validator and length.
  if (response.statusCode !== 206 || !range || Number(range[1]) !== start || Number(range[2]) !== end ||
      !validIdentity(actual) || actual.total <= end || response.headersDistinct.etag.length !== 1 ||
      headers['content-length'] !== String(end - start + 1) ||
      (headers['content-encoding'] !== undefined && !/^identity$/i.test(headers['content-encoding'])) ||
      /^multipart\//i.test(headers['content-type']) ||
      (expected && (actual.total !== expected.total || actual.etag !== expected.etag))) throw unsafeRange();
  return actual;
}

async function readRange(source, expected, start, end, signal, onChunk) {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), expected ? 20000 : 5000);
  const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  let response;
  try {
    const url = new URL(validateUrl(source.url));
    const client = url.protocol === 'https:' ? https : http;
    const headers = { range: 'bytes=' + start + '-' + end, 'accept-encoding': 'identity' };
    if (expected) headers['if-range'] = expected.etag;
    for (const [name, value] of Object.entries(source.headers || {})) {
      if (/^(accept|accept-language|user-agent|referer|origin)$/i.test(name) && typeof value === 'string') headers[name.toLowerCase()] = value;
    }
    // Native HTTP does not follow redirects or silently decompress a range.
    response = await new Promise((resolve, reject) => {
      client.get(url, { headers, signal: requestSignal }, resolve).once('error', reject);
    });
    const identity = checkResponse(response, start, end, expected);
    let remaining = end - start + 1;
    for await (const chunk of response) {
      timeout.refresh();
      if (chunk.length > remaining) throw unsafeRange();
      remaining -= chunk.length;
      if (onChunk) {
        for (let i = 0; i < chunk.length; i += maxChunk) {
          requestSignal.throwIfAborted();
          await onChunk(chunk.subarray(i, i + maxChunk));
        }
      }
    }
    requestSignal.throwIfAborted();
    if (!response.complete || remaining) throw unsafeRange();
    return identity;
  } catch (error) {
    signal?.throwIfAborted();
    if (['UNSAFE_RANGE', 'SOURCE_EXPIRED', 'UNSAFE_RESUME'].includes(error?.code)) throw error;
    throw new Error('The video transfer was interrupted.');
  } finally {
    clearTimeout(timeout);
    response?.destroy();
  }
}

async function probeSource(source, signal) {
  try { return await readRange(source, null, 0, 0, signal); }
  catch { signal?.throwIfAborted(); return null; }
}

async function transferRange(source, identity, offset, signal, onChunk) {
  signal?.throwIfAborted();
  if (!validIdentity(identity) || !Number.isSafeInteger(offset) || offset < 0 || offset > identity.total ||
      typeof onChunk !== 'function') throw unsafeRange();
  for (let start = offset; start < identity.total; start += blockBytes) {
    await readRange(source, identity, start, Math.min(start + blockBytes, identity.total) - 1, signal, onChunk);
  }
}

module.exports = { probeSource, transferRange };
