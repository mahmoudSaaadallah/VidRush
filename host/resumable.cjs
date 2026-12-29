'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ResumeStore } = require('./resume-store.cjs');
const { probeSource, transferRange } = require('./range-transfer.cjs');
const { openPart, removeParts, commitBlock, unsafe } = require('./resume-files.cjs');
const { baseArgs, sourceArgs, buildMedia, directPlan } = require('./media.cjs');

const errors = {
  UNSAFE_RESUME: 'The saved files or source could not be verified. No download was restarted.',
  INTERRUPTED: 'The transfer stopped. Check your connection and disk space, then try Resume.',
  PROCESSING_FAILED: 'The saved tracks could not be combined or verified. Check the files and try Resume.',
};

function progress(job, record) {
  job.received = record.streams.reduce((n, stream) => n + stream.offset, 0);
  job.total = record.streams.reduce((n, stream) => n + stream.identity.total, 0);
  job.percent = Math.min(99, Math.floor(job.received / job.total * 100));
}

function paused(job, code) {
  Object.assign(job, { status: 'paused', canPause: false });
  delete job.speed;
  delete job.eta;
  if (code) Object.assign(job, { errorCode: code, error: errors[code] });
}

// Re-extract metadata only. Never pass a partial file to yt-dlp, whose
// downloader can silently restart if a server ignores a byte range.
async function refreshLinks(host, record, signal) {
  const match = record.refresh;
  if (!match) throw unsafe();
  const args = [...baseArgs(host.config), ...sourceArgs(match.referer, match.context),
    '--skip-download', '--dump-single-json', '--', match.url];
  const info = JSON.parse(await host.run(args, { signal }));
  const media = buildMedia(info, !!host.config.ffmpegPath);
  const choice = media.options.find(option =>
    ['selector', 'audioTrackId', 'height', 'fps', 'container'].every(key => match[key] === option[key]));
  const plan = directPlan({ ...media, url: match.url, referer: match.referer, context: match.context }, choice);
  if (plan?.refresh?.videoId !== match.videoId || plan.refresh.extractor !== match.extractor ||
      plan.streams.length !== record.streams.length) throw unsafe();
  for (const [index, stream] of record.streams.entries()) {
    const before = new URL(stream.url);
    const after = new URL(plan.streams[index].url);
    if (before.origin !== after.origin || before.pathname !== after.pathname) throw unsafe();
    // Keep the saved ETag and total. The new response still has to prove both.
    Object.assign(stream, plan.streams[index]);
  }
}

class ResumableDownloads {
  constructor(host, configPath) {
    this.host = host;
    this.store = configPath ? new ResumeStore(configPath) : null;
    this.active = new Map();
    this.discards = new Set();
  }

  async restore() {
    if (!this.store) return;
    const stale = new Set([...this.host.jobs.values()].filter(job => job.status === 'paused').map(job => job.id));
    let records;
    try { records = await this.store.list(); }
    catch { return; } // An unavailable key must not disable ordinary downloads.
    for (const record of records) {
      const { id, title, quality, createdAt, downloadDir } = record;
      stale.delete(id);
      const existing = this.host.jobs.get(id);
      if (this.active.has(id) || (existing && existing.status !== 'paused')) continue;
      const job = existing || { id, title, quality, createdAt, downloadDir };
      progress(job, record);
      paused(job);
      this.host.jobs.set(id, job);
    }
    for (const id of stale) {
      if (!this.active.has(id) && this.host.jobs.get(id)?.status === 'paused') this.host.jobs.delete(id);
    }
  }

  launch(job, plan, fallback) {
    if (this.active.has(job.id)) throw new Error('This download is already active.');
    let release;
    try { release = this.store.acquire(job.id); }
    catch (error) {
      if (plan) return fallback();
      throw error;
    }
    const control = { controller: new AbortController() };
    this.active.set(job.id, control);
    Object.assign(job, { status: 'downloading', canPause: false });
    delete job.error;
    delete job.errorCode;
    control.done = this.run(job, control, plan, fallback).finally(() => {
      this.active.delete(job.id);
      release();
    });
  }

  async pause(job) {
    const control = this.active.get(job.id);
    if (!control || control.intent || !job.canPause || job.status !== 'downloading') {
      throw new Error('This transfer cannot be paused safely.');
    }
    control.intent = 'pause';
    control.controller.abort();
    await control.done;
  }

  async cancel(job, discard) {
    if (job.status === 'paused') {
      if (!discard) throw new Error('Confirm before discarding the saved download.');
      const task = this.discard(job);
      this.discards.add(task);
      try { await task; } finally { this.discards.delete(task); }
      return true;
    }
    if (discard) throw new Error('The download is no longer paused.');
    const control = this.active.get(job.id);
    if (!control) return false;
    if (control.intent) throw new Error('A download action is already in progress.');
    control.intent = 'cancel';
    control.controller.abort();
    await control.done;
    return true;
  }

  async discard(job) {
    const release = this.store.acquire(job.id);
    try {
      const record = await this.store.load(job.id);
      if (!record) throw unsafe();
      await removeParts(record);
      await this.store.remove(job.id);
      job.status = 'cancelled';
      delete job.errorCode;
      delete job.error;
      this.host.update(job);
    } finally { release(); }
  }

  close() {
    for (const control of this.active.values()) control.controller.abort();
    const running = [...this.active.values()].map(control => control.done);
    return Promise.allSettled([...running, ...this.discards]);
  }

  async run(job, control, plan, fallback) {
    const { signal } = control.controller;
    let record;
    try {
      if (plan) {
        const identities = await Promise.all(plan.streams.map(source => probeSource(source, signal)));
        signal.throwIfAborted();
        // Only a brand-new selection, before saving any bytes, may use
        // the ordinary non-pausable downloader.
        if (identities.some(identity => !identity)) return fallback();
        const keyReady = await this.store.key().then(() => true, () => false);
        signal.throwIfAborted();
        if (!keyReady) return fallback();
        const { id, title, quality, createdAt, downloadDir } = job;
        record = { id, title, quality, createdAt, downloadDir, ...plan };
        record.streams.forEach((stream, index) => { stream.identity = identities[index]; });
      } else {
        record = await this.store.load(job.id);
        if (!record) throw unsafe();
      }
      const parts = [];
      try {
        for (const index of record.streams.keys()) {
          parts.push(await openPart(record, index, !!plan, signal));
        }
        progress(job, record);
        if (!plan && !job.received) throw unsafe();
        await this.transfer(job, record, parts, signal);
      } finally {
        await Promise.all(parts.map(part => part.handle.close()));
      }
      signal.throwIfAborted();
      job.canPause = false;
      job.status = 'processing';
      this.host.update(job);
      // A completed video track may have been moved or modified while
      // waiting for a separate audio track. Verify the bytes actually on disk.
      for (const index of record.streams.keys()) {
        const checked = await openPart(record, index, false, signal);
        await checked.handle.close();
      }
      await this.publish(job, record, parts, signal);
      await this.store.remove(job.id).catch(() => { job.error = 'Download saved. Could not remove the private checkpoint.'; });
      await removeParts(record).catch(() => { job.error = 'Download saved. Could not remove temporary files.'; });
      Object.assign(job, { status: 'completed', percent: 100 });
      delete job.speed;
      delete job.eta;
    } catch (error) {
      job.canPause = false;
      if (record?.streams.some(stream => stream.offset > 0)) progress(job, record);
      if (control.intent === 'cancel' || (plan && !job.received)) {
        if (record) await removeParts(record).catch(() => {});
        await this.store.remove(job.id).catch(() => {});
        job.status = control.intent === 'cancel' ? 'cancelled' : 'failed';
        if (job.status === 'failed') job.error = errors.INTERRUPTED;
      } else {
        const invalid = ['UNSAFE_RANGE', 'SOURCE_EXPIRED', 'UNSAFE_RESUME', 'ENOENT', 'ELOOP'].includes(error.code);
        const code = invalid ? 'UNSAFE_RESUME' : job.status === 'processing' ? 'PROCESSING_FAILED' : 'INTERRUPTED';
        paused(job, control.intent === 'pause' && !invalid ? null : code);
      }
    }
    this.host.update(job);
  }

  async transfer(job, record, parts, signal) {
    let refreshed = false;
    let lastUpdate = Date.now();
    for (const [index, stream] of record.streams.entries()) {
      let chunks = [], size = 0;
      const flush = async () => {
        if (!size) return;
        const block = Buffer.concat(chunks, size);
        chunks = [];
        size = 0;
        await commitBlock(this.store, record, index, parts[index], block);
        progress(job, record);
        job.canPause = job.received < job.total;
        job.speed = Math.round(block.length * 1000 / Math.max(1, Date.now() - lastUpdate));
        job.eta = job.speed ? Math.ceil((job.total - job.received) / job.speed) : null;
        lastUpdate = Date.now();
        this.host.update(job);
      };
      const receive = async chunk => {
        chunks.push(chunk);
        size += chunk.length;
        if (!stream.offset || !job.canPause || size >= 4 * 1024 * 1024 || Date.now() - lastUpdate >= 750) await flush();
      };
      while (stream.offset < stream.identity.total) {
        try {
          await transferRange(stream, stream.identity, stream.offset, signal, receive);
        } catch (error) {
          if (refreshed || signal.aborted || error.code !== 'SOURCE_EXPIRED') throw error;
          refreshed = true;
          await refreshLinks(this.host, record, signal).catch(() => { throw unsafe(); });
        } finally {
          await flush();
        }
        signal.throwIfAborted();
      }
    }
  }

  async publish(job, record, parts, signal) {
    const title = job.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100).replace(/[ .]+$/g, '') || 'Video';
    const filename = `VidRush - ${title} [${job.id}].${record.container}`;
    const target = path.join(job.downloadDir, filename);
    let file = parts[0].file;
    try {
      if (parts.length === 2) {
        const executable = path.join(this.host.config.ffmpegPath, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
        file = path.join(job.downloadDir, `.vidrush-${randomUUID()}.${record.container}`);
        await this.host.run(['-nostdin', '-n', '-v', 'error', '-protocol_whitelist', 'file', '-i', parts[0].file,
          '-protocol_whitelist', 'file', '-i', parts[1].file, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', file],
        { executable, timeout: 0, signal });
      }
      signal.throwIfAborted();
      await this.host.verifySavedVideo(file);
      signal.throwIfAborted();
      if (fs.existsSync(target)) throw unsafe();
      fs.renameSync(file, target);
      job.filename = filename;
    } finally {
      if (parts.length === 2 && file !== parts[0].file) await fs.promises.rm(file, { force: true }).catch(() => {});
    }
  }
}

module.exports = { ResumableDownloads };
