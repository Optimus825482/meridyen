import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendUniqueAiNote,
  appendUniqueAnnotation,
  appendUniqueMessage,
  appendUniqueTranscript,
  buildCallTranscriptText,
  buildFullMeetingWrapUpTranscript,
  createDefaultPersonalAiConfig,
  createDefaultSharedAiConfig,
  formatCallDuration,
  formatCallNoteAsMarkdown,
  isPolitePeer,
  removeCallParticipant,
  shouldAutoCaptureAiNote,
  undoLastAnnotationByAuthor,
  upsertCallParticipant,
} from './callRoomHelpers';
import type {
  CallAiNoteItem,
  CallAnnotationStroke,
  CallChatMessage,
  CallParticipant,
  CallTranscriptEntry,
} from '../types';

test('isPolitePeer breaks WebRTC negotiation glare asymmetrically', () => {
  assert.equal(isPolitePeer('peer-a', 'peer-b'), true);
  assert.equal(isPolitePeer('peer-b', 'peer-a'), false);
  assert.notEqual(isPolitePeer('p1', 'p2'), isPolitePeer('p2', 'p1'));
});

test('upsertCallParticipant and removeCallParticipant are idempotent', () => {
  const erkan: CallParticipant = {
    peerId: 'peer-1',
    devKey: 'dev1',
    displayName: 'Erkan',
    micOn: true,
    camOn: false,
    screenOn: false,
    cameraStreamId: '',
    screenStreamId: '',
    personalAiActive: false,
    personalAiTakingNotes: false,
    joinedAt: '2026-12-21T10:00:00.000Z',
  };
  let list = upsertCallParticipant([], erkan);
  list = upsertCallParticipant(list, { ...erkan, camOn: true, screenOn: true });
  assert.equal(list.length, 1);
  assert.equal(list[0].camOn, true);
  assert.equal(list[0].screenOn, true);

  list = removeCallParticipant(list, 'peer-1');
  assert.equal(list.length, 0);
});

test('appendUniqueMessage and appendUniqueTranscript deduplicate by id and enforce cap', () => {
  const msg: CallChatMessage = {
    id: 'm1',
    senderId: 'peer-1',
    senderName: 'Erkan',
    senderType: 'human',
    visibility: 'room',
    text: 'Ekranı paylaşıyorum',
    createdAt: '2026-12-21T10:01:00.000Z',
  };
  const once = appendUniqueMessage([], msg, 2);
  const twice = appendUniqueMessage(once, msg, 2);
  assert.equal(twice.length, 1);

  const third = appendUniqueMessage(
    appendUniqueMessage(twice, { ...msg, id: 'm2', text: 'Ses geliyor mu?' }, 2),
    { ...msg, id: 'm3', text: 'Net geliyor' },
    2
  );
  assert.equal(third.length, 2);
  assert.equal(third[0].id, 'm2');
  assert.equal(third[1].id, 'm3');

  const tr: CallTranscriptEntry = {
    id: 't1',
    speakerDevKey: 'dev2',
    speakerName: 'Yiğit',
    text: 'API tasarımını netleştirelim',
    createdAt: '2026-12-21T10:02:00.000Z',
  };
  assert.equal(appendUniqueTranscript(appendUniqueTranscript([], tr), tr).length, 1);
});

test('shouldAutoCaptureAiNote strictly respects opt-in inclusion and noteTakingEnabled toggle', () => {
  const sharedAi = createDefaultSharedAiConfig();
  assert.equal(shouldAutoCaptureAiNote(sharedAi, 5), false);
  assert.equal(shouldAutoCaptureAiNote({ ...sharedAi, included: true, noteTakingEnabled: false }, 5), false);
  assert.equal(shouldAutoCaptureAiNote({ ...sharedAi, included: false, noteTakingEnabled: true }, 5), false);
  assert.equal(shouldAutoCaptureAiNote({ ...sharedAi, included: true, noteTakingEnabled: true }, 2, 3), false);
  assert.equal(shouldAutoCaptureAiNote({ ...sharedAi, included: true, noteTakingEnabled: true }, 3, 3), true);

  const personal = createDefaultPersonalAiConfig('dev1', 'Erkan');
  assert.equal(personal.privacyScope, 'private');
  assert.equal(personal.ownerDevKey, 'dev1');
});

test('formatCallDuration and formatCallNoteAsMarkdown produce clean readable output', () => {
  assert.equal(formatCallDuration(0), '00:00');
  assert.equal(formatCallDuration(125), '02:05');
  assert.equal(formatCallDuration(3661), '01:01:01');

  const note: CallAiNoteItem = {
    id: 'note-1',
    aiId: 'ai_shared',
    aiName: 'Erkan Dijital Asistanı',
    aiRole: 'shared',
    ownerDevKey: null,
    privacyScope: 'room',
    title: 'WebRTC & Ekran Paylaşımı Toplantısı',
    summary: 'Kamera, mikrofon ve ekran paylaşımı eş zamanlı çalışacak.',
    bullets: ['P2P bağlantı STUN ile kuruluyor'],
    decisions: ['Kişisel asistan notları gizli kalacak'],
    actions: [{ title: 'Cihaz seçiciyi test et', assignee: 'dev2', dueDate: '2026-12-23' }],
    createdAt: '2026-12-21T10:15:00.000Z',
  };
  const deduped = appendUniqueAiNote(appendUniqueAiNote([], note), note);
  assert.equal(deduped.length, 1);

  const md = formatCallNoteAsMarkdown(note, 'Erkan', 'Yiğit');
  assert.match(md, /## WebRTC & Ekran Paylaşımı Toplantısı/);
  assert.match(md, /Cihaz seçiciyi test et \(Yiğit · 2026-12-23\)/);

  const combined = buildCallTranscriptText(
    [{ id: 't1', speakerDevKey: 'dev1', speakerName: 'Erkan', text: 'Başlayalım', createdAt: '' }],
    [
      {
        id: 'm1',
        senderId: 'sys',
        senderName: 'Sistem',
        senderType: 'system',
        visibility: 'room',
        text: 'Odaya katıldı',
        createdAt: '',
      },
      {
        id: 'm2',
        senderId: 'p2',
        senderName: 'Yiğit',
        senderType: 'human',
        visibility: 'room',
        text: 'Hazırım',
        createdAt: '',
      },
    ]
  );
  assert.match(combined, /\[Konuşma\] Erkan: Başlayalım/);
  assert.match(combined, /\[Sohbet\] Yiğit: Hazırım/);
  assert.doesNotMatch(combined, /Odaya katıldı/);
});

test('screen annotation helpers deduplicate strokes and undo only the requested author', () => {
  const s1: CallAnnotationStroke = {
    id: 'st-1',
    authorDevKey: 'dev1',
    authorName: 'Erkan',
    tool: 'arrow',
    color: '#ef4444',
    strokeWidth: 3,
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.5, y: 0.6 },
    ],
    createdAt: '2026-12-21T10:20:00.000Z',
  };
  const s2: CallAnnotationStroke = {
    ...s1,
    id: 'st-2',
    authorDevKey: 'dev2',
    authorName: 'Yiğit',
    tool: 'box',
    color: '#3b82f6',
  };
  let strokes = appendUniqueAnnotation([], s1);
  strokes = appendUniqueAnnotation(strokes, s1);
  assert.equal(strokes.length, 1);
  strokes = appendUniqueAnnotation(strokes, s2);
  assert.equal(strokes.length, 2);

  const afterUndo = undoLastAnnotationByAuthor(strokes, 'dev1');
  assert.equal(afterUndo.length, 1);
  assert.equal(afterUndo[0].id, 'st-2');

  const wrapUp = buildFullMeetingWrapUpTranscript(
    [{ id: 't1', speakerDevKey: 'dev1', speakerName: 'Erkan', text: 'Giriş ekranını yenileyelim', createdAt: '' }],
    [],
    [
      {
        id: 'n1',
        aiId: 'ai_dev1',
        aiName: 'Erkan Dijital Asistanı',
        aiRole: 'personal',
        ownerDevKey: 'dev1',
        privacyScope: 'private',
        title: 'Özet Not',
        summary: 'Giriş ekranı sadeleşecek.',
        bullets: ['Tek sütun form'],
        decisions: ['Karanlık tema desteği'],
        actions: [],
        createdAt: '',
      },
    ]
  );
  assert.match(wrapUp, /Giriş ekranını yenileyelim/);
  assert.match(wrapUp, /Özet Not/);
  assert.match(wrapUp, /Karanlık tema desteği/);
});

