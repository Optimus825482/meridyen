import crypto from 'node:crypto';
import type http from 'node:http';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import { z } from 'zod';
import type {
  CallAiNoteItem,
  CallAnnotationStroke,
  CallChatMessage,
  CallParticipant,
  CallRoomSnapshot,
  CallTranscriptEntry,
  DevKey,
} from '../types.ts';
import {
  appendUniqueAiNote,
  appendUniqueAnnotation,
  appendUniqueMessage,
  appendUniqueTranscript,
  createEmptyCallRoomSnapshot,
  createEmptySharedBoardState,
  removeCallParticipant,
  undoLastAnnotationByAuthor,
  upsertCallParticipant,
} from '../utils/callRoomHelpers.ts';

const MAX_ROOM_PARTICIPANTS = 8;
const MAX_SIGNAL_PAYLOAD_BYTES = 64 * 1024;

const joinMessageSchema = z.object({
  type: z.literal('join'),
  token: z.string().max(4096).optional().default(''),
  devKey: z.enum(['dev1', 'dev2']).default('dev1'),
  displayName: z.string().trim().min(1).max(80),
  micOn: z.boolean().default(false),
  camOn: z.boolean().default(false),
  screenOn: z.boolean().default(false),
  cameraStreamId: z.string().max(120).optional().default(''),
  screenStreamId: z.string().max(120).optional().default(''),
  personalAiActive: z.boolean().optional().default(false),
  personalAiTakingNotes: z.boolean().optional().default(false),
});

const mediaUpdateSchema = z.object({
  type: z.literal('media:update'),
  micOn: z.boolean().optional(),
  camOn: z.boolean().optional(),
  screenOn: z.boolean().optional(),
  cameraStreamId: z.string().max(120).optional(),
  screenStreamId: z.string().max(120).optional(),
  personalAiActive: z.boolean().optional(),
  personalAiTakingNotes: z.boolean().optional(),
});

const sharedAiConfigSchema = z.object({
  type: z.literal('ai:shared-config'),
  included: z.boolean(),
  noteTakingEnabled: z.boolean(),
});

const signalMessageSchema = z.object({
  type: z.literal('signal'),
  toPeerId: z.string().min(1).max(80),
  signalType: z.enum(['offer', 'answer', 'ice-candidate']),
  payload: z.unknown(),
});

const chatSendSchema = z.object({
  type: z.literal('chat:send'),
  id: z.string().min(1).max(80),
  text: z.string().trim().min(1).max(2000),
});

const transcriptAddSchema = z.object({
  type: z.literal('transcript:add'),
  id: z.string().min(1).max(80),
  text: z.string().trim().min(1).max(2000),
});

const annotationPointSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
});

const annotationAddSchema = z.object({
  type: z.literal('annotation:add'),
  id: z.string().min(1).max(80),
  tool: z.enum(['pen', 'arrow', 'box', 'highlight']),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#ff7a45'),
  strokeWidth: z.number().min(1).max(14).default(3),
  points: z.array(annotationPointSchema).min(2).max(120),
});

const annotationUndoSchema = z.object({
  type: z.literal('annotation:undo'),
});

const annotationClearSchema = z.object({
  type: z.literal('annotation:clear'),
});

const leaveSchema = z.object({
  type: z.literal('leave'),
});

const pingSchema = z.object({
  type: z.literal('ping'),
});

const canvasPointSchema = z.object({
  x: z.number().finite().min(-20000).max(20000),
  y: z.number().finite().min(-20000).max(20000),
});

const canvasElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.enum(['rect', 'ellipse', 'diamond', 'sticky', 'arrow', 'freedraw', 'text']),
  x: z.number().finite().min(-20000).max(20000),
  y: z.number().finite().min(-20000).max(20000),
  width: z.number().finite().min(-20000).max(20000),
  height: z.number().finite().min(-20000).max(20000),
  text: z.string().max(1500).optional(),
  stroke: z.string().max(32),
  fill: z.string().max(32),
  strokeWidth: z.number().finite().min(0.5).max(24),
  points: z.array(canvasPointSchema).max(400).optional(),
  endX: z.number().finite().min(-20000).max(20000).optional(),
  endY: z.number().finite().min(-20000).max(20000).optional(),
  fromId: z.string().max(80).optional(),
  toId: z.string().max(80).optional(),
  linkedStageId: z.number().int().nullable().optional(),
  roughness: z.number().finite().min(0).max(10).optional(),
});

const boardOpenSchema = z.object({
  type: z.literal('board:open'),
  open: z.boolean(),
  diagramId: z.number().int().nullable().optional(),
  title: z.string().trim().max(160).optional(),
  elements: z.array(canvasElementSchema).max(200).optional(),
});

const boardSyncSchema = z.object({
  type: z.literal('board:sync'),
  diagramId: z.number().int().nullable().optional(),
  title: z.string().trim().max(160).optional(),
  elements: z.array(canvasElementSchema).max(200),
});

const boardCursorSchema = z.object({
  type: z.literal('board:cursor'),
  x: z.number().finite().min(-20000).max(20000),
  y: z.number().finite().min(-20000).max(20000),
});

interface PeerConnectionMeta {
  peerId: string;
  roomKey: string;
  devKey: DevKey;
  displayName: string;
  missedPings: number;
}

interface InternalCallRoom {
  snapshot: CallRoomSnapshot;
  sockets: Map<string, WebSocket>;
}

export type VerifyWsTokenFn = (
  token: string
) => Promise<{ ok: true; roomKey: string; devKey: DevKey } | { ok: false; error: string }>;

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore transient closed-socket write errors
  }
}

class CallRoomHub {
  private rooms = new Map<string, InternalCallRoom>();
  private wss: WebSocketServer | null = null;

  private getOrCreateRoom(roomKey: string): InternalCallRoom {
    let room = this.rooms.get(roomKey);
    if (!room) {
      room = {
        snapshot: createEmptyCallRoomSnapshot(roomKey),
        sockets: new Map(),
      };
      this.rooms.set(roomKey, room);
    }
    return room;
  }

  private broadcastRoomState(roomKey: string): void {
    const room = this.rooms.get(roomKey);
    if (!room) return;
    const message = {
      type: 'room:state',
      room: room.snapshot,
    };
    for (const sock of room.sockets.values()) {
      safeSend(sock, message);
    }
  }

  public getRoomSummary(roomKey: string) {
    const room = this.rooms.get(roomKey);
    if (!room) {
      return {
        roomKey,
        activeCount: 0,
        startedAt: null as string | null,
        sharedAiIncluded: false,
        sharedAiTakingNotes: false,
        participants: [] as Array<{
          peerId: string;
          devKey: DevKey;
          displayName: string;
          micOn: boolean;
          camOn: boolean;
          screenOn: boolean;
        }>,
      };
    }
    return {
      roomKey,
      activeCount: room.snapshot.participants.length,
      startedAt: room.snapshot.startedAt,
      sharedAiIncluded: room.snapshot.sharedAi.included,
      sharedAiTakingNotes: room.snapshot.sharedAi.included && room.snapshot.sharedAi.noteTakingEnabled,
      participants: room.snapshot.participants.map((p) => ({
        peerId: p.peerId,
        devKey: p.devKey,
        displayName: p.displayName,
        micOn: p.micOn,
        camOn: p.camOn,
        screenOn: p.screenOn,
      })),
    };
  }

  public broadcastSharedAiNote(roomKey: string, note: CallAiNoteItem): void {
    const room = this.getOrCreateRoom(roomKey);
    room.snapshot = {
      ...room.snapshot,
      aiNotes: appendUniqueAiNote(room.snapshot.aiNotes, note),
    };
    this.broadcastRoomState(roomKey);
  }

  public broadcastSharedAiMessage(roomKey: string, msg: CallChatMessage): void {
    const room = this.getOrCreateRoom(roomKey);
    room.snapshot = {
      ...room.snapshot,
      messages: appendUniqueMessage(room.snapshot.messages, msg),
    };
    this.broadcastRoomState(roomKey);
  }

  private removePeer(meta: PeerConnectionMeta | null): void {
    if (!meta) return;
    const room = this.rooms.get(meta.roomKey);
    if (!room) return;
    room.sockets.delete(meta.peerId);
    const nextParticipants = removeCallParticipant(room.snapshot.participants, meta.peerId);
    const leaveMsg: CallChatMessage = {
      id: `sys_leave_${meta.peerId}_${Date.now()}`,
      senderId: 'system',
      senderName: 'Nexus Oda',
      senderType: 'system',
      visibility: 'room',
      text: `${meta.displayName} görüşmeden ayrıldı.`,
      createdAt: new Date().toISOString(),
    };
    room.snapshot = {
      ...room.snapshot,
      participants: nextParticipants,
      startedAt: nextParticipants.length === 0 ? null : room.snapshot.startedAt,
      messages:
        nextParticipants.length > 0
          ? appendUniqueMessage(room.snapshot.messages, leaveMsg)
          : room.snapshot.messages,
    };

    for (const sock of room.sockets.values()) {
      safeSend(sock, { type: 'peer:left', peerId: meta.peerId });
    }
    this.broadcastRoomState(meta.roomKey);
  }

  public attachWebSocketServer(httpServer: http.Server, verifyToken: VerifyWsTokenFn): void {
    if (this.wss) return;
    const wss = new WebSocketServer({
      server: httpServer,
      path: '/ws/call',
      maxPayload: 512 * 1024,
    });
    this.wss = wss;

    const peerMetaBySocket = new WeakMap<WebSocket, PeerConnectionMeta>();

    const heartbeat = setInterval(() => {
      for (const client of wss.clients) {
        const meta = peerMetaBySocket.get(client);
        if (meta && meta.missedPings >= 3) {
          this.removePeer(meta);
          peerMetaBySocket.delete(client);
          client.terminate();
          continue;
        }
        if (meta) {
          meta.missedPings += 1;
        }
        try {
          client.ping();
        } catch {
          // ignore
        }
      }
    }, 20000);

    wss.on('close', () => {
      clearInterval(heartbeat);
    });

    wss.on('connection', (ws: WebSocket) => {
      ws.on('pong', () => {
        const meta = peerMetaBySocket.get(ws);
        if (meta) meta.missedPings = 0;
      });

      ws.on('close', () => {
        const meta = peerMetaBySocket.get(ws) ?? null;
        if (meta) {
          this.removePeer(meta);
          peerMetaBySocket.delete(ws);
        }
      });

      ws.on('error', () => {
        const meta = peerMetaBySocket.get(ws) ?? null;
        if (meta) {
          this.removePeer(meta);
          peerMetaBySocket.delete(ws);
        }
      });

      ws.on('message', async (raw: RawData) => {
        let data: unknown;
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf8');
          data = JSON.parse(text);
        } catch {
          safeSend(ws, { type: 'error', message: 'Geçersiz mesaj biçimi.' });
          return;
        }

        if (!data || typeof data !== 'object' || !('type' in data)) {
          safeSend(ws, { type: 'error', message: 'Eksik mesaj türü.' });
          return;
        }

        const msgType = String((data as { type: unknown }).type);

        if (msgType === 'ping') {
          if (pingSchema.safeParse(data).success) {
            const meta = peerMetaBySocket.get(ws);
            if (meta) meta.missedPings = 0;
            safeSend(ws, { type: 'pong', ts: Date.now() });
          }
          return;
        }

        if (msgType === 'join') {
          const parsed = joinMessageSchema.safeParse(data);
          if (!parsed.success) {
            safeSend(ws, { type: 'error', message: 'Odaya katılım verileri geçersiz.' });
            return;
          }

          // Clean up prior membership if re-joining on the same socket
          const priorMeta = peerMetaBySocket.get(ws) ?? null;
          if (priorMeta) {
            this.removePeer(priorMeta);
            peerMetaBySocket.delete(ws);
          }

          let roomKey = 'preview';
          let resolvedDevKey: DevKey = parsed.data.devKey;
          if (parsed.data.token) {
            const verified = await verifyToken(parsed.data.token);
            if (!verified.ok) {
              safeSend(ws, { type: 'error', message: verified.error });
              return;
            }
            roomKey = verified.roomKey;
            resolvedDevKey = verified.devKey;
          }

          const room = this.getOrCreateRoom(roomKey);
          if (room.snapshot.participants.length >= MAX_ROOM_PARTICIPANTS) {
            safeSend(ws, { type: 'error', message: 'Oda şu an dolu.' });
            return;
          }

          const peerId = `peer_${crypto.randomBytes(6).toString('hex')}`;
          const nowIso = new Date().toISOString();
          const participant: CallParticipant = {
            peerId,
            devKey: resolvedDevKey,
            displayName: parsed.data.displayName,
            micOn: parsed.data.micOn,
            camOn: parsed.data.camOn,
            screenOn: parsed.data.screenOn,
            cameraStreamId: parsed.data.cameraStreamId,
            screenStreamId: parsed.data.screenStreamId,
            personalAiActive: parsed.data.personalAiActive,
            personalAiTakingNotes: parsed.data.personalAiActive && parsed.data.personalAiTakingNotes,
            joinedAt: nowIso,
          };

          const meta: PeerConnectionMeta = {
            peerId,
            roomKey,
            devKey: resolvedDevKey,
            displayName: parsed.data.displayName,
            missedPings: 0,
          };
          peerMetaBySocket.set(ws, meta);
          room.sockets.set(peerId, ws);

          const joinSysMsg: CallChatMessage = {
            id: `sys_join_${peerId}`,
            senderId: 'system',
            senderName: 'Nexus Oda',
            senderType: 'system',
            visibility: 'room',
            text: `${parsed.data.displayName} görüşmeye katıldı.`,
            createdAt: nowIso,
          };

          room.snapshot = {
            ...room.snapshot,
            startedAt: room.snapshot.startedAt ?? nowIso,
            participants: upsertCallParticipant(room.snapshot.participants, participant),
            messages: appendUniqueMessage(room.snapshot.messages, joinSysMsg),
          };

          safeSend(ws, {
            type: 'joined',
            peerId,
            room: room.snapshot,
          });

          for (const [otherPeerId, otherSock] of room.sockets.entries()) {
            if (otherPeerId !== peerId) {
              safeSend(otherSock, { type: 'peer:joined', participant });
            }
          }
          this.broadcastRoomState(roomKey);
          return;
        }

        const meta = peerMetaBySocket.get(ws);
        if (!meta) {
          safeSend(ws, { type: 'error', message: 'Önce odaya katılmalısınız.' });
          return;
        }
        meta.missedPings = 0;
        const room = this.rooms.get(meta.roomKey);
        if (!room) return;

        if (msgType === 'leave') {
          if (leaveSchema.safeParse(data).success) {
            this.removePeer(meta);
            peerMetaBySocket.delete(ws);
          }
          return;
        }

        if (msgType === 'media:update') {
          const parsed = mediaUpdateSchema.safeParse(data);
          if (!parsed.success) return;
          const existing = room.snapshot.participants.find((p) => p.peerId === meta.peerId);
          if (!existing) return;
          const updated: CallParticipant = {
            ...existing,
            micOn: parsed.data.micOn ?? existing.micOn,
            camOn: parsed.data.camOn ?? existing.camOn,
            screenOn: parsed.data.screenOn ?? existing.screenOn,
            cameraStreamId: parsed.data.cameraStreamId ?? existing.cameraStreamId,
            screenStreamId: parsed.data.screenStreamId ?? existing.screenStreamId,
            personalAiActive: parsed.data.personalAiActive ?? existing.personalAiActive,
            personalAiTakingNotes:
              parsed.data.personalAiActive === false
                ? false
                : parsed.data.personalAiTakingNotes ?? existing.personalAiTakingNotes,
          };
          room.snapshot = {
            ...room.snapshot,
            participants: upsertCallParticipant(room.snapshot.participants, updated),
          };
          this.broadcastRoomState(meta.roomKey);
          return;
        }

        if (msgType === 'ai:shared-config') {
          const parsed = sharedAiConfigSchema.safeParse(data);
          if (!parsed.success) return;
          const prev = room.snapshot.sharedAi;
          const nextIncluded = parsed.data.included;
          const nextNoteTaking = nextIncluded && parsed.data.noteTakingEnabled;
          const statusNote =
            nextIncluded !== prev.included
              ? nextIncluded
                ? `${meta.displayName}, dijital asistanının ortak proje hafızasıyla odaya katılmasını açtı.`
                : `${meta.displayName}, dijital asistanının ortak proje hafızası akışını kapattı.`
              : nextNoteTaking !== prev.noteTakingEnabled
                ? nextNoteTaking
                  ? `${meta.displayName}, ortak proje hafızasına otomatik toplantı notu almayı açtı.`
                  : `${meta.displayName}, ortak proje hafızasına otomatik toplantı notu almayı durdurdu.`
                : '';

          const nextMessages = statusNote
            ? appendUniqueMessage(room.snapshot.messages, {
                id: `sys_ai_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
                senderId: 'system',
                senderName: 'Nexus Oda',
                senderType: 'system',
                visibility: 'room',
                text: statusNote,
                createdAt: new Date().toISOString(),
              })
            : room.snapshot.messages;

          room.snapshot = {
            ...room.snapshot,
            sharedAi: {
              ...prev,
              included: nextIncluded,
              noteTakingEnabled: nextNoteTaking,
            },
            messages: nextMessages,
          };
          this.broadcastRoomState(meta.roomKey);
          return;
        }

        if (msgType === 'signal') {
          const parsed = signalMessageSchema.safeParse(data);
          if (!parsed.success) return;
          const serializedSize = JSON.stringify(parsed.data.payload ?? null).length;
          if (serializedSize > MAX_SIGNAL_PAYLOAD_BYTES) {
            safeSend(ws, { type: 'error', message: 'Sinyal paketi boyut sınırını aştı.' });
            return;
          }
          const targetSock = room.sockets.get(parsed.data.toPeerId);
          if (!targetSock) return;
          safeSend(targetSock, {
            type: 'signal',
            fromPeerId: meta.peerId,
            signalType: parsed.data.signalType,
            payload: parsed.data.payload,
          });
          return;
        }

        if (msgType === 'chat:send') {
          const parsed = chatSendSchema.safeParse(data);
          if (!parsed.success) return;
          const msg: CallChatMessage = {
            id: parsed.data.id,
            senderId: meta.peerId,
            senderName: meta.displayName,
            senderType: 'human',
            visibility: 'room',
            text: parsed.data.text,
            createdAt: new Date().toISOString(),
          };
          room.snapshot = {
            ...room.snapshot,
            messages: appendUniqueMessage(room.snapshot.messages, msg),
          };
          this.broadcastRoomState(meta.roomKey);
          return;
        }

        if (msgType === 'transcript:add') {
          const parsed = transcriptAddSchema.safeParse(data);
          if (!parsed.success) return;
          const entry: CallTranscriptEntry = {
            id: parsed.data.id,
            speakerDevKey: meta.devKey,
            speakerName: meta.displayName,
            text: parsed.data.text,
            createdAt: new Date().toISOString(),
          };
          room.snapshot = {
            ...room.snapshot,
            transcript: appendUniqueTranscript(room.snapshot.transcript, entry),
          };
          this.broadcastRoomState(meta.roomKey);
          return;
        }

        if (msgType === 'annotation:add') {
          const parsed = annotationAddSchema.safeParse(data);
          if (!parsed.success) return;
          const stroke: CallAnnotationStroke = {
            id: parsed.data.id,
            authorDevKey: meta.devKey,
            authorName: meta.displayName,
            tool: parsed.data.tool,
            color: parsed.data.color,
            strokeWidth: parsed.data.strokeWidth,
            points: parsed.data.points.map((p) => ({
              x: Math.max(0, Math.min(1, Number(p.x.toFixed(4)))),
              y: Math.max(0, Math.min(1, Number(p.y.toFixed(4)))),
            })),
            createdAt: new Date().toISOString(),
          };
          room.snapshot = {
            ...room.snapshot,
            annotations: appendUniqueAnnotation(room.snapshot.annotations ?? [], stroke),
          };
          this.broadcastRoomState(meta.roomKey);
          return;
        }

        if (msgType === 'annotation:undo') {
          const parsed = annotationUndoSchema.safeParse(data);
          if (!parsed.success) return;
          room.snapshot = {
            ...room.snapshot,
            annotations: undoLastAnnotationByAuthor(room.snapshot.annotations ?? [], meta.devKey),
          };
          this.broadcastRoomState(meta.roomKey);
          return;
        }

        if (msgType === 'annotation:clear') {
          const parsed = annotationClearSchema.safeParse(data);
          if (!parsed.success) return;
          room.snapshot = {
            ...room.snapshot,
            annotations: [],
          };
          this.broadcastRoomState(meta.roomKey);
          return;
        }

        if (msgType === 'board:open') {
          const parsed = boardOpenSchema.safeParse(data);
          if (!parsed.success) return;
          const prev = room.snapshot.sharedBoard ?? createEmptySharedBoardState();
          const nowIso = new Date().toISOString();
          const nextBoard = {
            open: parsed.data.open,
            diagramId: parsed.data.diagramId !== undefined ? parsed.data.diagramId : prev.diagramId,
            title: parsed.data.title !== undefined && parsed.data.title ? parsed.data.title : prev.title,
            elements: parsed.data.elements !== undefined ? parsed.data.elements : prev.elements,
            version: prev.version + 1,
            updatedByPeerId: meta.peerId,
            updatedByName: meta.displayName,
            updatedAt: nowIso,
          };
          room.snapshot = {
            ...room.snapshot,
            sharedBoard: nextBoard,
          };
          this.broadcastRoomState(meta.roomKey);
          return;
        }

        if (msgType === 'board:sync') {
          const parsed = boardSyncSchema.safeParse(data);
          if (!parsed.success) return;
          const prev = room.snapshot.sharedBoard ?? createEmptySharedBoardState();
          const nowIso = new Date().toISOString();
          const nextBoard = {
            ...prev,
            open: true,
            diagramId: parsed.data.diagramId !== undefined ? parsed.data.diagramId : prev.diagramId,
            title: parsed.data.title !== undefined && parsed.data.title ? parsed.data.title : prev.title,
            elements: parsed.data.elements,
            version: prev.version + 1,
            updatedByPeerId: meta.peerId,
            updatedByName: meta.displayName,
            updatedAt: nowIso,
          };
          room.snapshot = {
            ...room.snapshot,
            sharedBoard: nextBoard,
          };
          for (const [otherPeerId, otherSock] of room.sockets.entries()) {
            if (otherPeerId !== meta.peerId) {
              safeSend(otherSock, { type: 'board:update', board: nextBoard });
            }
          }
          return;
        }

        if (msgType === 'board:cursor') {
          const parsed = boardCursorSchema.safeParse(data);
          if (!parsed.success) return;
          const payload = {
            type: 'board:cursor',
            peerId: meta.peerId,
            devKey: meta.devKey,
            displayName: meta.displayName,
            x: Math.round(parsed.data.x),
            y: Math.round(parsed.data.y),
            updatedAt: Date.now(),
          };
          for (const [otherPeerId, otherSock] of room.sockets.entries()) {
            if (otherPeerId !== meta.peerId) {
              safeSend(otherSock, payload);
            }
          }
        }
      });
    });
  }
}

export const callRoomHub = new CallRoomHub();
