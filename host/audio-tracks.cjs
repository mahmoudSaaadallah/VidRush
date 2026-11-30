'use strict';

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

function trackMetadata(format, info) {
  const language = typeof format.language === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(format.language) && !['und', 'unknown'].includes(format.language)
    ? format.language : null;
  const note = String(format.format_note || '');
  const youtube = /^youtube/i.test(info.extractor_key || info.extractor || '');
  // yt-dlp's YouTube extractor uses 10 for original and 5 for player default.
  // Other extractors may assign these numbers differently.
  const isDescriptive = /-desc$/i.test(language || '') || /\bdescriptive\b/i.test(note);
  const isOriginal = !isDescriptive && (/\boriginal\b/i.test(note) || (youtube && format.language_preference === 10));
  const isDefault = /\(default\)/i.test(note) || (youtube && format.language_preference === 5);
  let label = language || 'Unspecified language';
  if (language) {
    try { label = languageNames.of(language.replace(/-desc$/i, '').replaceAll('_', '-')) || language; }
    catch { /* Keep an extractor's unrecognized language code readable. */ }
  }
  if (isDescriptive) label += ' · Audio description';
  return { id: `${language || 'und'}${isDescriptive ? ':description' : ''}`, language, label, isOriginal, isDefault, isDescriptive };
}

function collectAudioTracks(formats, info) {
  const tracks = new Map();
  for (const format of formats) {
    const track = trackMetadata(format, info);
    const previous = tracks.get(track.id);
    tracks.set(track.id, { ...track, isOriginal: track.isOriginal || !!previous?.isOriginal, isDefault: track.isDefault || !!previous?.isDefault });
  }
  return [...tracks.values()].sort((a, b) => Number(b.isOriginal) - Number(a.isOriginal)
    || Number(b.isDefault) - Number(a.isDefault) || Number(a.isDescriptive) - Number(b.isDescriptive)
    || Number(!a.language) - Number(!b.language) || a.label.localeCompare(b.label));
}

function audioSelector(format) {
  // YouTube may renumber same-itag formats on a later extraction. Refuse a
  // language mismatch instead of silently downloading a different dub.
  const { language } = trackMetadata(format, {});
  return String(format.format_id) + (language ? `[language=${language}]` : '');
}

module.exports = { trackMetadata, collectAudioTracks, audioSelector };
