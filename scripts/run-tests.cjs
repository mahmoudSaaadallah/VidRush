'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

// Give the entire test process tree (including Chrome, yt-dlp and FFmpeg)
// its own temporary directory. A failed test cannot skip the parent's cleanup.
async function run(args) {
  if (!args.length) throw new Error('Expected a test script or Node test arguments.');
  const parent = fs.realpathSync(os.tmpdir());
  const directory = fs.mkdtempSync(path.join(parent, 'vr-test-'));
  const original = fs.lstatSync(directory, { bigint: true });
  const env = { ...process.env, TEMP: directory, TMP: directory, TMPDIR: directory };
  let child, interrupted;
  const forward = signal => {
    interrupted ||= signal;
    if (child?.exitCode === null && !child.killed) child.kill(signal);
  };
  try {
    child = spawn(process.execPath, args, { env, stdio: 'inherit', windowsHide: true });
    process.on('SIGINT', forward);
    process.on('SIGTERM', forward);
    const [code, signal] = await once(child, 'close');
    const stopped = interrupted || signal;
    return stopped ? 128 + os.constants.signals[stopped] : code;
  } finally {
    process.off('SIGINT', forward);
    process.off('SIGTERM', forward);
    // Only remove this run's original directory, never the caller's temp
    // folder, another run, or a replacement at the same path.
    const current = fs.lstatSync(directory, { bigint: true, throwIfNoEntry: false });
    if (current) {
      if (!current.isDirectory() || current.dev !== original.dev || current.ino !== original.ino ||
          fs.realpathSync(directory) !== directory) {
        throw new Error('Test directory changed. Cleanup skipped: ' + directory);
      }
      fs.rmSync(directory, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
    }
  }
}

run(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
