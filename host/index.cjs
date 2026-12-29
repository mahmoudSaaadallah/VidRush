'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { encode, createDecoder } = require('./protocol.cjs');
const { Companion } = require('./companion.cjs');

try {
  const root = path.resolve(__dirname, '..');
  const configPath = path.join(root, 'config.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const origin = process.argv[2];
  if (origin !== `chrome-extension://${config.extensionId}/`) throw new Error('Unauthorized extension origin.');
  const companion = new Companion(config, message => process.stdout.write(encode(message)), undefined, { configPath });
  let closing = false;
  function shutdown(code) {
    if (closing) return;
    closing = true;
    const deadline = setTimeout(() => process.exit(code), 3000);
    deadline.unref();
    companion.close().finally(() => process.exit(code));
  }
  const decode = createDecoder(message => { void companion.handle(message); });
  process.stdin.on('data', chunk => {
    if (closing) return;
    try { decode(chunk); } catch (error) { process.stderr.write(`${error.message}\n`); shutdown(1); }
  });
  process.stdin.on('end', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  process.stdout.on('error', () => shutdown(1));
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
