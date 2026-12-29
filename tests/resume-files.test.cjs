'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { openPart, commitBlock, removeParts } = require('../host/resume-files.cjs');

test('crash between journal and commit accepts only a complete old or new block with the expected hash', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'vidrush-part-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const record = { downloadDir: folder, id: randomUUID(), streams: [{ identity: { total: 32 } }] };
  const signal = new AbortController().signal;
  const part = await openPart(record, 0, true, signal);
  const saves = [];
  const store = { save: async value => { saves.push(structuredClone(value)); } };
  try {
    await commitBlock(store, record, 0, part, Buffer.from('start'));
    await commitBlock(store, record, 0, part, Buffer.from('next'));
  } finally {
    await part.handle.close();
  }
  const journal = saves[2];
  for (const data of ['startnext', 'start']) {
    fs.writeFileSync(part.file, data);
    const saved = structuredClone(journal);
    const recovered = await openPart(saved, 0, false, signal);
    await recovered.handle.close();
    assert.equal(saved.streams[0].offset, data.length);
    assert.equal(saved.streams[0].pending, undefined);
  }
  for (const data of ['startne', 'startedit', 'other']) {
    fs.writeFileSync(part.file, data);
    await assert.rejects(openPart(structuredClone(journal), 0, false, signal), { code: 'UNSAFE_RESUME' });
    assert.equal(fs.readFileSync(part.file, 'utf8'), data);
  }
  fs.renameSync(part.file, part.file + '.old');
  fs.writeFileSync(part.file, 'startnext');
  await assert.rejects(openPart(record, 0, false, signal), { code: 'UNSAFE_RESUME' });
  await removeParts(record);
  assert.equal(fs.readFileSync(part.file, 'utf8'), 'startnext', 'Discard must never remove a replacement file.');
});
