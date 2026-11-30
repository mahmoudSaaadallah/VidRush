'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildMedia, publicMedia, downloadArgs } = require('../host/media.cjs');

const video = { format_id: '137', url: 'https://cdn.test/video', height: 1080, fps: 30, ext: 'mp4', vcodec: 'h264', acodec: 'none', filesize: 1000 };
const audio = (id, language, extra = {}) => ({ format_id: id, url: 'https://cdn.test/audio', ext: 'm4a', vcodec: 'none', acodec: 'aac', abr: 128, language, ...extra });
const multilingual = () => ({ extractor_key: 'Youtube', formats: [video,
  audio('140-0', 'ar', { filesize: 200, abr: 160 }),
  audio('140-1', 'hi', { filesize: 300, abr: 192, format_note: 'Hindi (default)', language_preference: 5 }),
  audio('140-2', 'en-US', { filesize: 100, format_note: 'English (US) original (default), medium', language_preference: 10 }),
  audio('251', 'en-US', { ext: 'webm', abr: 200 }),
] });

test('every language is selectable and original audio wins over a higher bitrate dub', () => {
  const media = buildMedia(multilingual(), true);
  assert.equal(media.audioTracks.length, 3);
  const original = media.audioTracks.find(track => track.isOriginal);
  assert.equal(original.language, 'en-US');
  assert.equal(media.defaultAudioTrackId, original.id);
  assert.equal(media.options[0].audioTrackId, original.id);
  assert.equal(media.options[0].selector, '137+140-2[language=en-US]');
  assert.equal(media.options[0].bytes, 1100);
  for (const track of media.audioTracks) {
    const choice = media.options.find(option => option.audioTrackId === track.id);
    assert.ok(choice.selector.endsWith(`[language=${track.language}]`));
    assert.ok(!publicMedia(media).options.find(option => option.id === choice.id).selector);
    const args = downloadArgs({ downloadDir: 'output' }, 'https://www.youtube.com/watch?v=example', choice);
    assert.equal(args[args.indexOf('--format') + 1], choice.selector);
  }
});

test('qualities are deduplicated within each audio track, with compatible audio chosen per track', () => {
  const info = multilingual();
  info.formats.push({ ...video, format_id: 'better', tbr: 4000 });
  const media = buildMedia(info, true);
  assert.equal(media.options.length, 3);
  assert.ok(media.options.every(choice => choice.selector.startsWith('better+140-')));
});

test('muxed formats are offered only under their own language, without claiming unknown audio is original', () => {
  const info = multilingual();
  info.formats.push({ ...video, format_id: '22', height: 720, acodec: 'aac', language: 'ar' });
  info.formats.push({ ...video, format_id: 'unknown', height: 360, acodec: 'aac' });
  const media = buildMedia(info, false);
  assert.equal(media.audioTracks.length, 2);
  assert.equal(media.audioTracks.some(track => track.isOriginal), false);
  assert.equal(media.options.length, 2);
  const arabic = media.audioTracks.find(track => track.language === 'ar');
  assert.equal(media.options.find(choice => choice.audioTrackId === arabic.id).selector, '22[language=ar]');
  assert.equal(media.audioTracks.find(track => !track.language).label, 'Unspecified language');
});

test('original language need not be English and descriptive audio stays separate', () => {
  const info = { extractor_key: 'Youtube', formats: [video,
    audio('fr', 'fr', { language_preference: 10 }),
    audio('en', 'en', { language_preference: 5 }),
    audio('desc', 'fr-desc', { language_preference: -10, format_note: 'French descriptive' }),
  ] };
  const media = buildMedia(info, true);
  assert.equal(media.audioTracks[0].language, 'fr');
  assert.equal(media.audioTracks[0].isOriginal, true);
  assert.equal(media.audioTracks.find(track => track.language === 'fr-desc').isDescriptive, true);
});

test('missing metadata preserves single-track and browser-compatible behavior', () => {
  const media = buildMedia({ formats: [video, audio('140', undefined)] }, true);
  assert.equal(media.audioTracks.length, 1);
  assert.equal(media.audioTracks[0].isOriginal, false);
  assert.equal(media.options[0].selector, '137+140');
});
