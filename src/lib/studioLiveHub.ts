import crypto from 'node:crypto';
import type { Response } from 'express';
import type {
  DevKey,
  DevPresenceStatus,
  DirectCallInvite,
  DirectCallMode,
  FocusTimerMode,
  StudioLiveState,
} from '../types.ts';
import {
  computeFocusRemainingSec,
  createInitialStudioLiveState,
  FOCUS_MODE_PRESETS,
} from '../utils/meetingHelpers.ts';

interface Subscriber {
  res: Response;
  devKey: DevKey;
}

interface StudioRoom {
  state: StudioLiveState;
  subscribers: Set<Subscriber>;
}

const MAX_SUBSCRIBERS_PER_ROOM = 40;
const DIRECT_CALL_RING_TIMEOUT_MS = 45_000;
const DIRECT_CALL_CLEAR_DELAY_MS = 6_000;

class StudioLiveHub {
  private rooms = new Map<string, StudioRoom>();
  private callTimers = new Map<string, ReturnType<typeof setTimeout>>();

  private getOrCreateRoom(roomKey: string): StudioRoom {
    let room = this.rooms.get(roomKey);
    if (!room) {
      room = {
        state: createInitialStudioLiveState(),
        subscribers: new Set(),
      };
      this.rooms.set(roomKey, room);
    }
    return room;
  }

  getState(roomKey: string): StudioLiveState {
    const room = this.getOrCreateRoom(roomKey);
    return this.reconcileFocus(room);
  }

  private reconcileFocus(room: StudioRoom): StudioLiveState {
    const focus = room.state.focus;
    if (focus.running && focus.startedAtMs) {
      const remaining = computeFocusRemainingSec(focus, Date.now());
      if (remaining <= 0) {
        const isBreak = FOCUS_MODE_PRESETS[focus.mode].isBreak;
        room.state.focus = {
          ...focus,
          running: false,
          remainingSec: 0,
          startedAtMs: null,
          completedSessions: isBreak ? focus.completedSessions : focus.completedSessions + 1,
          updatedAt: new Date().toISOString(),
        };
      }
    }
    return room.state;
  }

  subscribe(roomKey: string, devKey: DevKey, res: Response): () => void {
    const room = this.getOrCreateRoom(roomKey);
    if (room.subscribers.size >= MAX_SUBSCRIBERS_PER_ROOM) {
      // Evict oldest closed or excess connection safely
      const first = room.subscribers.values().next().value;
      if (first) room.subscribers.delete(first);
    }

    const sub: Subscriber = { res, devKey };
    room.subscribers.add(sub);

    const now = new Date().toISOString();
    room.state.presence[devKey] = {
      ...room.state.presence[devKey],
      online: true,
      updatedAt: now,
    };

    const current = this.reconcileFocus(room);
    this.sendSse(res, 'studio_state', current);
    this.broadcast(roomKey, current, res);

    return () => {
      room.subscribers.delete(sub);
      const stillConnected = Array.from(room.subscribers).some((s) => s.devKey === devKey);
      if (!stillConnected) {
        room.state.presence[devKey] = {
          ...room.state.presence[devKey],
          online: false,
          updatedAt: new Date().toISOString(),
        };
        this.broadcast(roomKey, this.reconcileFocus(room));
      }
      if (room.subscribers.size === 0 && roomKey !== 'preview') {
        // Keep room state warm for reconnects without leaking unbounded memory
        if (this.rooms.size > 200) {
          this.rooms.delete(roomKey);
        }
      }
    };
  }

  updatePresence(
    roomKey: string,
    devKey: DevKey,
    patch: { status?: DevPresenceStatus; statusText?: string; activeZone?: string }
  ): StudioLiveState {
    const room = this.getOrCreateRoom(roomKey);
    const prev = room.state.presence[devKey];
    room.state.presence[devKey] = {
      ...prev,
      status: patch.status ?? prev.status,
      statusText:
        patch.statusText !== undefined ? patch.statusText.trim().slice(0, 80) : prev.statusText,
      activeZone:
        patch.activeZone !== undefined ? patch.activeZone.trim().slice(0, 40) : prev.activeZone,
      online: true,
      updatedAt: new Date().toISOString(),
    };
    const next = this.reconcileFocus(room);
    this.broadcast(roomKey, next);
    return next;
  }

  mutateFocus(
    roomKey: string,
    actorDev: DevKey,
    payload: { action: 'start' | 'pause' | 'reset' | 'switch' | 'complete'; mode?: FocusTimerMode }
  ): StudioLiveState {
    const room = this.getOrCreateRoom(roomKey);
    this.reconcileFocus(room);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const focus = room.state.focus;

    if (payload.action === 'switch' && payload.mode) {
      const preset = FOCUS_MODE_PRESETS[payload.mode];
      room.state.focus = {
        ...focus,
        mode: payload.mode,
        running: false,
        durationSec: preset.durationSec,
        remainingSec: preset.durationSec,
        startedAtMs: null,
        startedBy: actorDev,
        updatedAt: nowIso,
      };
    } else if (payload.action === 'start') {
      const preset = FOCUS_MODE_PRESETS[focus.mode];
      const baseRemaining = focus.remainingSec > 0 ? focus.remainingSec : preset.durationSec;
      room.state.focus = {
        ...focus,
        running: true,
        remainingSec: baseRemaining,
        startedAtMs: nowMs,
        startedBy: actorDev,
        updatedAt: nowIso,
      };
      // Automatically reflect focus/break status for starter
      const autoStatus: DevPresenceStatus = preset.isBreak ? 'break' : 'focus';
      room.state.presence[actorDev] = {
        ...room.state.presence[actorDev],
        status: autoStatus,
        online: true,
        updatedAt: nowIso,
      };
    } else if (payload.action === 'pause') {
      const remaining = computeFocusRemainingSec(focus, nowMs);
      room.state.focus = {
        ...focus,
        running: false,
        remainingSec: remaining,
        startedAtMs: null,
        updatedAt: nowIso,
      };
    } else if (payload.action === 'reset') {
      const preset = FOCUS_MODE_PRESETS[focus.mode];
      room.state.focus = {
        ...focus,
        running: false,
        durationSec: preset.durationSec,
        remainingSec: preset.durationSec,
        startedAtMs: null,
        updatedAt: nowIso,
      };
    } else if (payload.action === 'complete') {
      const isBreak = FOCUS_MODE_PRESETS[focus.mode].isBreak;
      const nextMode: FocusTimerMode = isBreak ? 'focus_25' : 'short_break';
      const nextPreset = FOCUS_MODE_PRESETS[nextMode];
      room.state.focus = {
        ...focus,
        mode: nextMode,
        running: false,
        durationSec: nextPreset.durationSec,
        remainingSec: nextPreset.durationSec,
        startedAtMs: null,
        completedSessions: isBreak ? focus.completedSessions : focus.completedSessions + 1,
        updatedAt: nowIso,
      };
    }

    const next = room.state;
    this.broadcast(roomKey, next);
    return next;
  }

  private clearCallTimer(roomKey: string) {
    const existing = this.callTimers.get(roomKey);
    if (existing) {
      clearTimeout(existing);
      this.callTimers.delete(roomKey);
    }
  }

  private scheduleCallClear(roomKey: string, callId: string, delayMs: number) {
    this.clearCallTimer(roomKey);
    const timer = setTimeout(() => {
      const room = this.rooms.get(roomKey);
      if (!room || room.state.activeCall?.callId !== callId) return;
      room.state.activeCall = null;
      this.broadcast(roomKey, this.reconcileFocus(room));
      this.callTimers.delete(roomKey);
    }, delayMs);
    this.callTimers.set(roomKey, timer);
  }

  inviteDirectCall(
    roomKey: string,
    params: {
      mode: DirectCallMode;
      fromDevKey: DevKey;
      fromName: string;
      toDevKey: DevKey;
      toName: string;
    }
  ): DirectCallInvite {
    const room = this.getOrCreateRoom(roomKey);
    const nowIso = new Date().toISOString();
    const call: DirectCallInvite = {
      callId: `dcall_${crypto.randomBytes(6).toString('hex')}`,
      mode: params.mode,
      fromDevKey: params.fromDevKey,
      fromName: params.fromName.trim().slice(0, 80) || (params.fromDevKey === 'dev2' ? 'Yiğit' : 'Erkan'),
      toDevKey: params.toDevKey,
      toName: params.toName.trim().slice(0, 80) || (params.toDevKey === 'dev2' ? 'Yiğit' : 'Erkan'),
      status: 'ringing',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    room.state.activeCall = call;
    this.broadcast(roomKey, this.reconcileFocus(room));

    this.clearCallTimer(roomKey);
    const ringTimer = setTimeout(() => {
      const currentRoom = this.rooms.get(roomKey);
      if (!currentRoom || currentRoom.state.activeCall?.callId !== call.callId) return;
      if (currentRoom.state.activeCall.status !== 'ringing') return;
      currentRoom.state.activeCall = {
        ...currentRoom.state.activeCall,
        status: 'missed',
        updatedAt: new Date().toISOString(),
      };
      this.broadcast(roomKey, this.reconcileFocus(currentRoom));
      this.scheduleCallClear(roomKey, call.callId, DIRECT_CALL_CLEAR_DELAY_MS);
    }, DIRECT_CALL_RING_TIMEOUT_MS);
    this.callTimers.set(roomKey, ringTimer);

    return call;
  }

  respondDirectCall(
    roomKey: string,
    params: {
      callId: string;
      actorDevKey: DevKey;
      action: 'accept' | 'reject' | 'cancel';
    }
  ): DirectCallInvite | null {
    const room = this.getOrCreateRoom(roomKey);
    const existing = room.state.activeCall;
    if (!existing || existing.callId !== params.callId) {
      return null;
    }

    const nextStatus =
      params.action === 'accept'
        ? 'accepted'
        : params.action === 'reject'
          ? 'rejected'
          : 'cancelled';

    const updated: DirectCallInvite = {
      ...existing,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    room.state.activeCall = updated;
    this.broadcast(roomKey, this.reconcileFocus(room));
    this.scheduleCallClear(roomKey, existing.callId, DIRECT_CALL_CLEAR_DELAY_MS);
    return updated;
  }

  private sendSse(res: Response, eventName: string, data: unknown) {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      // Connection closed; cleanup listener will remove it
    }
  }

  private broadcast(roomKey: string, state: StudioLiveState, skipRes?: Response) {
    const room = this.rooms.get(roomKey);
    if (!room) return;
    for (const sub of room.subscribers) {
      if (skipRes && sub.res === skipRes) continue;
      this.sendSse(sub.res, 'studio_state', state);
    }
  }
}

export const studioLiveHub = new StudioLiveHub();
