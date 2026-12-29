'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { ResumeStore } = require('../host/resume-store.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vidrush-resume-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = path.join(root, 'مساحة التخزين', 'config.json');
  const directory = path.join(path.dirname(config), 'resume');
  return { config, directory, store: new ResumeStore(config) };
}

test('private checkpoints survive a new host and expose no plaintext URLs even during simultaneous first saves', async t => {
  const { store, config, directory } = fixture(t);
  assert.deepEqual(await store.list(), []);
  const first = { id: randomUUID(), url: 'https://example.org/video?secret=private-token', offset: 50, title: 'ملف' };
  const second = { id: randomUUID(), url: 'https://example.org/audio', offset: 30 };
  await Promise.all([store.save(first), new ResumeStore(config).save(second)]);
  for (const name of fs.readdirSync(directory)) {
    const file = path.join(directory, name);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /example\.org|private-token|ملف/);
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0);
    else if (name === 'key') assert.ok(fs.statSync(file).size > 32);
  }
  const fresh = new ResumeStore(config);
  assert.deepEqual(new Set(await fresh.list()), new Set([first, second]));
  await fresh.save({ ...first, offset: 100 });
  assert.equal((await store.load(first.id)).offset, 100);
  await fresh.remove(first.id);
  await fresh.remove(first.id);
  assert.deepEqual(await store.list(), [second]);
  assert.equal(await store.load(first.id), null);

  // A missing key must not be replaced while encrypted records still exist.
  const keyFile = path.join(directory, 'key');
  fs.unlinkSync(keyFile);
  const locked = new ResumeStore(config);
  await assert.rejects(locked.list(), /private download checkpoints/);
  await assert.rejects(locked.save(first), /private download checkpoints/);
  assert.equal(fs.existsSync(keyFile), false);
  assert.deepEqual(fs.readdirSync(directory), [second.id + '.checkpoint']);
});

test('tampered or renamed encrypted checkpoints cannot be restored, and failed updates keep the previous version', async t => {
  const { store, directory } = fixture(t);
  const record = { id: randomUUID(), offset: 100, token: 'secret' };
  await store.save(record);
  const rename = t.mock.method(fs.promises, 'rename', async () => { throw new Error('secret'); });
  await assert.rejects(store.save({ ...record, offset: 1000 }), { message: 'Could not access private download checkpoints.' });
  rename.mock.restore();
  assert.deepEqual(await store.load(record.id), record);
  assert.ok(!fs.readdirSync(directory).some(name => name.endsWith('.tmp')));
  const file = path.join(directory, record.id + '.checkpoint');
  const replacement = randomUUID();
  fs.copyFileSync(file, path.join(directory, replacement + '.checkpoint'));
  assert.equal(await store.load(replacement), null);
  const bytes = fs.readFileSync(file);
  bytes[15] ^= 1;
  fs.writeFileSync(file, bytes);
  assert.deepEqual(await store.list(), []);
  assert.ok(fs.existsSync(file));
});

test('checkpoint IDs may never address paths outside the private store', async t => {
  const { store } = fixture(t);
  for (const id of ['../config', 'C:\\Windows', randomUUID() + '/..', null, [randomUUID()]]) {
    assert.throws(() => store.acquire(id), /Invalid download ID/);
    await assert.rejects(store.load(id), /Invalid download ID/);
    await assert.rejects(store.remove(id), /Invalid download ID/);
    await assert.rejects(store.save({ id }), /Invalid download ID/);
  }
});

test('live ownership excludes another host, duplicate release is harmless and abandoned claims are recoverable', t => {
  const { config, store, directory } = fixture(t);
  const id = randomUUID();
  const other = new ResumeStore(config);
  const release = store.acquire(id);
  assert.throws(() => other.acquire(id), /in use/);
  other.acquire(randomUUID())();
  release();
  const next = other.acquire(id);
  release();
  assert.throws(() => store.acquire(id), /in use/);
  next();
  execFileSync(process.execPath, ['-e',
    'const { ResumeStore } = require(process.argv[1]); new ResumeStore(process.argv[2]).acquire(process.argv[3]);',
    require.resolve('../host/resume-store.cjs'), config, id], { windowsHide: true });
  assert.equal(fs.readdirSync(directory).length, 1);
  store.acquire(id)();
  assert.deepEqual(fs.readdirSync(directory), []);
});
