import type {
  AssigneeKey,
  CallAiNoteItem,
  CallAiParticipantConfig,
  CallAnnotationStroke,
  CallChatMessage,
  CallParticipant,
  CallRoomSnapshot,
  CallSharedBoardState,
  CallTranscriptEntry,
  DevKey,
} from '../types';

export const MAX_CALL_CHAT_HISTORY = 120;
export const MAX_CALL_TRANSCRIPT_HISTORY = 160;
export const MAX_CALL_AI_NOTES = 40;
export const MAX_CALL_ANNOTATIONS = 60;

export function formatPersonalAssistantDisplayName(devKey: DevKey, devName: string): string {
  const firstName = (devName.trim().split(/\s+/)[0] || (devKey === 'dev1' ? 'Erkan' : 'Yiğit')).trim();
  return `${firstName} Dijital Asistanı`;
}

export function createDefaultSharedAiConfig(): CallAiParticipantConfig {
  return {
    id: 'ai_shared',
    role: 'shared',
    name: 'Dijital Asistan · Ortak Proje Hafızası',
    ownerDevKey: null,
    included: false,
    noteTakingEnabled: false,
    privacyScope: 'room',
  };
}

export function createDefaultPersonalAiConfig(
  devKey: DevKey,
  devName: string
): CallAiParticipantConfig {
  return {
    id: `ai_personal_${devKey}`,
    role: 'personal',
    name: formatPersonalAssistantDisplayName(devKey, devName),
    ownerDevKey: devKey,
    included: false,
    noteTakingEnabled: false,
    privacyScope: 'private',
  };
}

export function createEmptySharedBoardState(): CallSharedBoardState {
  return {
    open: false,
    diagramId: null,
    title: 'Ortak Toplantı Diyagramı',
    elements: [],
    version: 0,
    updatedByPeerId: null,
    updatedByName: '',
    updatedAt: new Date().toISOString(),
  };
}

export function createEmptyCallRoomSnapshot(roomKey: string): CallRoomSnapshot {
  return {
    roomKey,
    startedAt: null,
    participants: [],
    sharedAi: createDefaultSharedAiConfig(),
    messages: [],
    transcript: [],
    aiNotes: [],
    annotations: [],
    sharedBoard: createEmptySharedBoardState(),
  };
}

/**
 * Deterministic tiebreaker for WebRTC SDP glare handling (perfect negotiation).
 * Exactly one side of any peer pair is polite.
 */
export function isPolitePeer(localPeerId: string, remotePeerId: string): boolean {
  return localPeerId.localeCompare(remotePeerId) < 0;
}

export function upsertCallParticipant(
  participants: CallParticipant[],
  incoming: CallParticipant
): CallParticipant[] {
  const index = participants.findIndex((p) => p.peerId === incoming.peerId);
  if (index === -1) {
    return [...participants, incoming];
  }
  const next = [...participants];
  next[index] = { ...next[index], ...incoming };
  return next;
}

export function removeCallParticipant(
  participants: CallParticipant[],
  peerId: string
): CallParticipant[] {
  return participants.filter((p) => p.peerId !== peerId);
}

export function appendUniqueMessage(
  messages: CallChatMessage[],
  incoming: CallChatMessage,
  cap = MAX_CALL_CHAT_HISTORY
): CallChatMessage[] {
  if (messages.some((m) => m.id === incoming.id)) return messages;
  const next = [...messages, incoming];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

export function appendUniqueTranscript(
  entries: CallTranscriptEntry[],
  incoming: CallTranscriptEntry,
  cap = MAX_CALL_TRANSCRIPT_HISTORY
): CallTranscriptEntry[] {
  if (entries.some((e) => e.id === incoming.id)) return entries;
  const next = [...entries, incoming];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

export function appendUniqueAiNote(
  notes: CallAiNoteItem[],
  incoming: CallAiNoteItem,
  cap = MAX_CALL_AI_NOTES
): CallAiNoteItem[] {
  if (notes.some((n) => n.id === incoming.id)) return notes;
  const next = [incoming, ...notes];
  return next.length > cap ? next.slice(0, cap) : next;
}

export function appendUniqueAnnotation(
  annotations: CallAnnotationStroke[],
  incoming: CallAnnotationStroke,
  cap = MAX_CALL_ANNOTATIONS
): CallAnnotationStroke[] {
  if (annotations.some((s) => s.id === incoming.id)) return annotations;
  const next = [...annotations, incoming];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

export function undoLastAnnotationByAuthor(
  annotations: CallAnnotationStroke[],
  authorDevKey: DevKey
): CallAnnotationStroke[] {
  for (let i = annotations.length - 1; i >= 0; i--) {
    if (annotations[i].authorDevKey === authorDevKey) {
      return [...annotations.slice(0, i), ...annotations.slice(i + 1)];
    }
  }
  return annotations;
}

/**
 * Renders normalized [0..1] collaborative screen annotations directly onto a 2D canvas
 * so Gemini Screen Vision sees arrows, boxes, highlights, and freehand marks over the frame.
 */
export function drawAnnotationsOnCanvasContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  annotations: CallAnnotationStroke[]
): void {
  if (!annotations.length || width <= 0 || height <= 0) return;

  for (const stroke of annotations) {
    const pts = stroke.points;
    if (!pts || pts.length < 2) continue;

    ctx.save();
    ctx.strokeStyle = stroke.color || '#ff7a45';
    ctx.fillStyle = stroke.color || '#ff7a45';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const scaleFactor = Math.max(1, width / 960);
    const lineWidth = Math.max(2, (stroke.strokeWidth || 3) * scaleFactor);

    if (stroke.tool === 'highlight') {
      ctx.globalAlpha = 0.36;
      ctx.lineWidth = lineWidth * 3.4;
      ctx.beginPath();
      ctx.moveTo(pts[0].x * width, pts[0].y * height);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * width, pts[i].y * height);
      }
      ctx.stroke();
    } else if (stroke.tool === 'box') {
      const start = pts[0];
      const end = pts[pts.length - 1];
      const x = Math.min(start.x, end.x) * width;
      const y = Math.min(start.y, end.y) * height;
      const w = Math.abs(end.x - start.x) * width;
      const h = Math.abs(end.y - start.y) * height;
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(x, y, w, h);
    } else if (stroke.tool === 'arrow') {
      const start = pts[0];
      const end = pts[pts.length - 1];
      const x1 = start.x * width;
      const y1 = start.y * height;
      const x2 = end.x * width;
      const y2 = end.y * height;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(12, lineWidth * 4);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(pts[0].x * width, pts[0].y * height);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * width, pts[i].y * height);
      }
      ctx.stroke();
    }

    ctx.restore();
  }
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function buildCallTranscriptText(
  transcript: CallTranscriptEntry[],
  messages: CallChatMessage[]
): string {
  const lines: string[] = [];
  for (const item of transcript) {
    const clean = item.text.trim();
    if (!clean) continue;
    lines.push(`[Konuşma] ${item.speakerName}: ${clean}`);
  }
  for (const msg of messages) {
    if (msg.senderType === 'system') continue;
    const clean = msg.text.trim();
    if (!clean) continue;
    lines.push(`[Sohbet] ${msg.senderName}: ${clean}`);
  }
  return lines.join('\n').trim();
}

export function buildFullMeetingWrapUpTranscript(
  transcript: CallTranscriptEntry[],
  messages: CallChatMessage[],
  aiNotes: CallAiNoteItem[]
): string {
  const sections: string[] = [];
  const base = buildCallTranscriptText(transcript, messages);
  if (base) {
    sections.push(base);
  }
  if (aiNotes.length > 0) {
    const noteLines: string[] = [];
    for (const note of aiNotes.slice(0, 6)) {
      noteLines.push(`[Asistan Notu · ${note.title}] ${note.summary}`);
      for (const dec of note.decisions) {
        noteLines.push(`- Karar: ${dec}`);
      }
      for (const act of note.actions) {
        noteLines.push(`- Aksiyon: ${act.title}${act.dueDate ? ` (${act.dueDate})` : ''}`);
      }
    }
    if (noteLines.length > 0) {
      sections.push(noteLines.join('\n'));
    }
  }
  return sections.join('\n\n').trim();
}

export function shouldAutoCaptureAiNote(
  aiConfig: CallAiParticipantConfig,
  newEntriesSinceLastNote: number,
  minBatchSize = 3
): boolean {
  return aiConfig.included && aiConfig.noteTakingEnabled && newEntriesSinceLastNote >= minBatchSize;
}

export function formatCallNoteAsMarkdown(
  note: CallAiNoteItem,
  dev1Name: string,
  dev2Name: string
): string {
  const assigneeLabel = (assignee: AssigneeKey) => {
    if (assignee === 'dev1') return dev1Name;
    if (assignee === 'dev2') return dev2Name;
    return 'Ortak';
  };

  const parts: string[] = [];
  parts.push(`## ${note.title}`);
  parts.push(
    `*Notu alan: ${note.aiName} (${note.privacyScope === 'private' ? 'Kişisel Katman' : 'Ortak Proje Hafızası'})*`
  );
  if (note.summary.trim()) {
    parts.push('', note.summary.trim());
  }
  if (note.bullets.length > 0) {
    parts.push('', '### Öne Çıkan Noktalar');
    for (const b of note.bullets) {
      parts.push(`- ${b}`);
    }
  }
  if (note.decisions.length > 0) {
    parts.push('', '### Alınan Kararlar');
    for (const d of note.decisions) {
      parts.push(`- ${d}`);
    }
  }
  if (note.actions.length > 0) {
    parts.push('', '### Aksiyon Maddeleri');
    for (const a of note.actions) {
      parts.push(`- [ ] ${a.title} (${assigneeLabel(a.assignee)}${a.dueDate ? ` · ${a.dueDate}` : ''})`);
    }
  }
  return parts.join('\n');
}
