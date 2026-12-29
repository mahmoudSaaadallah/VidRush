'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { createCipheriv, createDecipheriv, randomBytes, randomUUID } = require('node:crypto');

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const maxCheckpointBytes = 1024 * 1024;
const storageError = () => new Error('Could not access private download checkpoints.');

function checkId(id) {
  if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Invalid download ID.');
}

// Run Windows DPAPI only when creating or loading the local encryption key.
// The key goes through a private pipe, never the command line or environment.
function protectKey(bytes, encrypt) {
  if (process.platform !== 'win32') return bytes; // Owner-only files on Unix.
  const shell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Security
    $key = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
    $result = [Security.Cryptography.ProtectedData]::${encrypt ? 'Protect' : 'Unprotect'}($key, $null, $scope)
    [Console]::Write([Convert]::ToBase64String($result))
  `;
  return new Promise((resolve, reject) => {
    const child = execFile(shell, ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 15000, maxBuffer: 65536 }, (error, stdout) => {
        if (error || !stdout.trim()) return reject(storageError());
        resolve(Buffer.from(stdout.trim(), 'base64'));
      });
    child.stdin.on('error', () => reject(storageError()));
    child.stdin.end(bytes.toString('base64'));
  });
}

async function privateWrite(file, bytes, exclusive = false) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.promises.writeFile(temp, bytes, { flag: 'wx', mode: 0o600, flush: true });
    if (exclusive) await fs.promises.link(temp, file); // Never replace a competing host's key.
    else await fs.promises.rename(temp, file);
  } finally {
    await fs.promises.rm(temp, { force: true });
  }
}

class ResumeStore {
  constructor(configPath) {
    this.directory = path.join(path.dirname(configPath), 'resume');
  }

  ensureDirectory() {
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(this.directory).isDirectory()) throw storageError();
  }

  async openKey() {
    const file = path.join(this.directory, 'key');
    if (!fs.existsSync(file)) {
      if (fs.readdirSync(this.directory).some(name => name.endsWith('.checkpoint'))) throw storageError();
      const key = randomBytes(32);
      try {
        await privateWrite(file, await protectKey(key, true), true);
        return key;
      } catch (error) { if (error.code !== 'EEXIST') throw storageError(); }
    }
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 65536 || (process.platform !== 'win32' && (stat.mode & 0o077))) throw storageError();
    const key = await protectKey(await fs.promises.readFile(file), false);
    if (key.length !== 32) throw storageError();
    return key;
  }

  key() {
    this.keyPromise ||= this.openKey().catch(() => { this.keyPromise = null; throw storageError(); });
    return this.keyPromise;
  }

  async save(record) {
    const id = record?.id;
    checkId(id);
    try {
      this.ensureDirectory();
      const data = JSON.stringify(record);
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', await this.key(), nonce);
      cipher.setAAD(Buffer.from('VidRush-v1-' + id));
      const payload = Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
      if (payload.length > maxCheckpointBytes) throw storageError();
      await privateWrite(path.join(this.directory, id + '.checkpoint'), payload);
    } catch { throw storageError(); }
  }

  async load(id) {
    checkId(id);
    const file = path.join(this.directory, id + '.checkpoint');
    let data;
    try {
      this.ensureDirectory();
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!stat?.isFile() || stat.size > maxCheckpointBytes || stat.size < 28) return null;
      data = await fs.promises.readFile(file);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw storageError();
    }
    const key = await this.key();
    try {
      const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      cipher.setAAD(Buffer.from('VidRush-v1-' + id));
      cipher.setAuthTag(data.subarray(-16));
      const record = JSON.parse(Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]).toString('utf8'));
      return record.id === id ? record : null;
    } catch { return null; } // Never act on damaged or unauthenticated state.
  }

  async list() {
    try {
      this.ensureDirectory();
      const records = [];
      for (const name of fs.readdirSync(this.directory)) {
        const id = path.basename(name, '.checkpoint');
        if (!uuid.test(id) || name !== id + '.checkpoint') continue;
        const record = await this.load(id);
        if (record) records.push(record);
      }
      return records;
    } catch { throw storageError(); }
  }

  async remove(id) {
    checkId(id);
    try {
      this.ensureDirectory();
      await fs.promises.rm(path.join(this.directory, id + '.checkpoint'), { force: true });
    } catch { throw storageError(); }
  }

  // Publish a uniquely named claim before checking for other live owners.
  // Two contenders may both back off. Neither can remove a successor's lock
  // when cleaning up the claim of a previously crashed native host.
  acquire(id) {
    checkId(id);
    const claim = `${id}.${process.pid}.${randomUUID()}.lock`;
    const file = path.join(this.directory, claim);
    const release = () => { try { fs.rmSync(file, { force: true }); } catch {} };
    try {
      this.ensureDirectory();
      fs.writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
      for (const name of fs.readdirSync(this.directory)) {
        if (name === claim || !name.startsWith(id + '.') || !name.endsWith('.lock')) continue;
        const pid = Number(name.split('.')[1]);
        if (!Number.isSafeInteger(pid) || pid < 1) throw storageError();
        try { process.kill(pid, 0); }
        catch (error) {
          if (error.code !== 'ESRCH') throw error;
          fs.rmSync(path.join(this.directory, name), { force: true });
          continue;
        }
        throw new Error('Download is already in use.');
      }
      return release;
    } catch {
      release();
      throw new Error('Download is in use or could not be locked.');
    }
  }
}

module.exports = { ResumeStore };
