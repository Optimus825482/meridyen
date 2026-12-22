import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultVoiceNoteTitle,
  formatRecordingClock,
  isValidAudioDataUrl,
  normalizeAudioMimeType,
  parseAudioDataUrl,
  stripMarkdownForSpeech,
  VOICE_OPTIONS,
} from './voiceHelpers.ts';

test('normalizeAudioMimeType maps codec strings and Safari formats cleanly', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/mp4;codecs=mp4a.40.2'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/ogg;codecs=opus'), 'audio/ogg');
  assert.equal(normalizeAudioMimeType('audio/wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType(''), 'audio/webm');
});

test('stripMarkdownForSpeech removes markdown syntax and preserves Turkish sentences', () => {
  const raw = '## Öncelikler\n- **API izleme** aşamasını bitir\n- `Plan B` taslağını [incele](https://example.com)';
  const speech = stripMarkdownForSpeech(raw);
  assert.equal(speech, 'Öncelikler API izleme aşamasını bitir Plan B taslağını incele');
  assert.ok(VOICE_OPTIONS.some((v) => v.id === 'Kore'));
});

test('formatRecordingClock pads minutes and seconds deterministically', () => {
  assert.equal(formatRecordingClock(0), '00:00');
  assert.equal(formatRecordingClock(7), '00:07');
  assert.equal(formatRecordingClock(75), '01:15');
});

test('isValidAudioDataUrl and parseAudioDataUrl extract mimeType and base64 safely', () => {
  const valid = 'data:audio/webm;codecs=opus;base64,GkXfo59ChoEBQveBAULygQ==';
  assert.equal(isValidAudioDataUrl(valid), true);
  assert.equal(isValidAudioDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isValidAudioDataUrl('https://example.com/a.mp3'), false);

  const parsed = parseAudioDataUrl(valid);
  assert.deepEqual(parsed, {
    base64: 'GkXfo59ChoEBQveBAULygQ==',
    mimeType: 'audio/webm',
  });
  assert.equal(parseAudioDataUrl('invalid'), null);
});

test('buildDefaultVoiceNoteTitle returns Turkish formatted voice note title', () => {
  const title = buildDefaultVoiceNoteTitle(new Date('2026-12-20T14:30:00Z'));
  assert.ok(title.startsWith('Sesli Not · '));
  assert.ok(title.length > 14);
});

