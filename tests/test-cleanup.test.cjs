'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execute = promisify(execFile);
const runner = require.resolve('../scripts/run-tests.cjs');

function fixture(t) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'vr test مساحة-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const env = { ...process.env, TMPDIR: parent, TEMP: parent, TMP: parent, NODE_DISABLE_COMPILE_CACHE: '1' };
  return {
    parent,
    run: (script, ...args) => execute(process.execPath, [runner, '-e', script, '--', ...args], {
      env, windowsHide: true, timeout: 20000,
    }),
  };
}

const sample = `
  const fs = require('node:fs');
  const path = require('node:path');
  const os = require('node:os');
  const folder = os.tmpdir();
  const assert = require('node:assert/strict');
  for (const key of ['TEMP', 'TMP', 'TMPDIR']) assert.equal(process.env[key], folder);
  const { execFileSync } = require('node:child_process');
  const childTemp = execFileSync(process.execPath, ['-p', 'require("node:os").tmpdir()'],
    { windowsHide: true, encoding: 'utf8' }).trim();
  assert.equal(childTemp, folder);
  const extracted = fs.mkdtempSync(path.join(folder, '_MEI'));
  fs.writeFileSync(path.join(extracted, 'temporary.dll'), 'test');
  fs.writeFileSync(path.join(folder, 'temporary.log'), 'test');
  console.log(JSON.stringify({ folder, args: process.argv.slice(1) }));
`;

test('parallel suites isolate temporary files, forward arguments and leave existing files alone', async t => {
  const { parent, run } = fixture(t);
  for (const name of ['_MEI12345', 'vr-test-ABCDEF', 'artifacts']) {
    fs.mkdirSync(path.join(parent, name));
    fs.writeFileSync(path.join(parent, name, 'keep'), 'existing');
  }
  fs.writeFileSync(path.join(parent, 'keep.log'), 'existing');
  const args = ['--native', '--installed', 'path with spaces'];
  const results = await Promise.all([run(sample, ...args), run(sample, ...args)]);
  const jobs = results.map(({ stdout }) => JSON.parse(stdout));
  assert.notEqual(jobs[0].folder, jobs[1].folder);
  for (const job of jobs) {
    assert.deepEqual(job.args, args);
    assert.equal(path.dirname(job.folder), fs.realpathSync(parent));
    assert.equal(fs.existsSync(job.folder), false);
  }
  for (const name of ['_MEI12345/keep', 'vr-test-ABCDEF/keep', 'artifacts/keep', 'keep.log']) {
    assert.equal(fs.readFileSync(path.join(parent, name), 'utf8'), 'existing');
  }
});

test('a failed suite still cleans up and preserves the failure code and output', async t => {
  const { parent, run } = fixture(t);
  await assert.rejects(run(sample + `console.error("test failure"); process.exitCode = 7;`), error => {
    assert.equal(error.code, 7);
    assert.match(error.stderr, /test failure/);
    assert.equal(fs.existsSync(JSON.parse(error.stdout).folder), false);
    return true;
  });
  assert.deepEqual(fs.readdirSync(parent), []);
});

test('cleanup refuses a replacement at the same path', async t => {
  const { run } = fixture(t);
  await assert.rejects(run(sample + `
    fs.renameSync(folder, folder + '-moved');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'keep'), 'replacement');
  `), error => {
    assert.match(error.stderr, /Cleanup skipped/);
    const { folder } = JSON.parse(error.stdout);
    assert.equal(fs.readFileSync(path.join(folder, 'keep'), 'utf8'), 'replacement');
    return true;
  });
});

test('links inside a test run never remove files outside it', async t => {
  const { parent, run } = fixture(t);
  const external = path.join(parent, 'other-run');
  fs.mkdirSync(external);
  fs.writeFileSync(path.join(external, 'keep'), 'not ours');
  await run(sample + `
    fs.symlinkSync(process.argv[1], path.join(folder, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  `, external);
  assert.equal(fs.readFileSync(path.join(external, 'keep'), 'utf8'), 'not ours');
  assert.deepEqual(fs.readdirSync(parent), ['other-run']);
});
