'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

function unsafe() {
  return Object.assign(new Error('Cannot verify this download.'), { code: 'UNSAFE_RESUME' });
}

function partialPath(record, index) {
  return path.join(record.downloadDir, `.vidrush-${record.id}-${index}.part`);
}

function fileId(stat) {
  if (!stat.isFile() || stat.nlink !== 1n) throw unsafe();
  return `${stat.dev}:${stat.ino}`;
}

async function removeParts(record) {
  for (const [index, stream] of record.streams.entries()) {
    if (!stream.fileId) continue;
    const file = partialPath(record, index);
    try {
      const stat = await fs.lstat(file, { bigint: true });
      if (fileId(stat) === stream.fileId) await fs.unlink(file);
    } catch (error) {
      if (!['ENOENT', 'UNSAFE_RESUME'].includes(error.code)) throw error;
    }
  }
}

// Hash the saved prefix through the same handle used for writing. No network
// request is allowed until *all* existing tracks have passed this check.
async function openPart(record, index, fresh, signal) {
  const file = partialPath(record, index);
  const stream = record.streams[index];
  if (!fresh && fileId(await fs.lstat(file, { bigint: true })) !== stream.fileId) throw unsafe();
  const handle = await fs.open(file, fresh ? 'wx+' : 'r+', 0o600);
  try {
    const stat = await handle.stat({ bigint: true });
    const hash = createHash('sha256');
    if (fresh) {
      Object.assign(stream, { fileId: fileId(stat), offset: 0, digest: hash.copy().digest('hex') });
    } else {
      if (fileId(stat) !== stream.fileId) throw unsafe();
      // A sudden shutdown can land between journaling a block and writing
      // it. Accept exactly one of the two authenticated lengths and digests.
      if (stream.pending && stat.size === BigInt(stream.pending.offset)) {
        Object.assign(stream, stream.pending);
      }
      delete stream.pending;
      if (stat.size !== BigInt(stream.offset) || stream.offset > stream.identity.total) throw unsafe();
      const buffer = Buffer.allocUnsafe(1024 * 1024);
      for (let position = 0; position < stream.offset;) {
        signal.throwIfAborted();
        const { bytesRead } = await handle.read(buffer, 0, Math.min(stream.offset - position, buffer.length), position);
        if (!bytesRead) throw unsafe();
        hash.update(buffer.subarray(0, bytesRead));
        position += bytesRead;
      }
      if (hash.copy().digest('hex') !== stream.digest) throw unsafe();
    }
    return { file, handle, hash };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

// Journal before writing. This also covers Chrome killing the native host
// without giving it an opportunity to run its shutdown handler.
async function commitBlock(store, record, index, part, block) {
  const stream = record.streams[index];
  const offset = stream.offset + block.length;
  if (offset > stream.identity.total || (await part.handle.stat()).size !== stream.offset) throw unsafe();
  part.hash.update(block);
  stream.pending = { offset, digest: part.hash.copy().digest('hex') };
  await store.save(record);
  for (let written = 0; written < block.length;) {
    const { bytesWritten } = await part.handle.write(block, written, block.length - written, stream.offset + written);
    if (!bytesWritten) throw new Error('Incomplete file write.');
    written += bytesWritten;
  }
  await part.handle.sync();
  Object.assign(stream, stream.pending);
  delete stream.pending;
  await store.save(record);
}

module.exports = { openPart, removeParts, commitBlock, unsafe };
