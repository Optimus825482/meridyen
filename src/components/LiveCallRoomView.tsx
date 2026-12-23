import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileText,
  FlipHorizontal2,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelTopClose,
  PanelTopOpen,
  PenTool,
  Phone,
  PhoneCall,
  PhoneOff,
  Pin,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { getFreshIdToken } from '../lib/firebase';

async function callApiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = await getFreshIdToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, { ...init, credentials: 'include', headers });
}
import type {
  AssigneeKey,
  CallAiNoteItem,
  CallAiParticipantConfig,
  CallAnnotationStroke,
  CallBoardCursor,
  CallChatMessage,
  CallParticipant,
  CallRoomSnapshot,
  CanvasElement,
  CanvasViewState,
  DevKey,
  DiagramRecord,
  DirectCallMode,
  NoteRecord,
  ProjectRecord,
  WorkspaceSettings,
} from '../types';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
} from '../types';
import {
  appendUniqueAiNote,
  appendUniqueAnnotation,
  appendUniqueMessage,
  buildCallTranscriptText,
  buildFullMeetingWrapUpTranscript,
  createDefaultPersonalAiConfig,
  createEmptyCallRoomSnapshot,
  createEmptySharedBoardState,
  drawAnnotationsOnCanvasContext,
  formatCallDuration,
  formatCallNoteAsMarkdown,
  isPolitePeer,
  shouldAutoCaptureAiNote,
  undoLastAnnotationByAuthor,
} from '../utils/callRoomHelpers';
import { getAssistantProfile } from '../utils/assistantProfileHelpers';
import { detectAssistantWakeCall } from '../utils/voiceWakeHelpers';
import { stripMarkdownForSpeech } from '../utils/voiceHelpers';
import { MeetingCollabBoard } from './MeetingCollabBoard';
import { ScreenAnnotationOverlay } from './ScreenAnnotationOverlay';

interface LiveCallRoomViewProps {
  isAuthenticated: boolean;
  currentDevSlot: DevKey;
  settings: WorkspaceSettings;
  projects: ProjectRecord[];
  personalNotes: NoteRecord[];
  sharedContextSummary?: string;
  personalAssistantEnabled: boolean;
  sidebarCollapsed?: boolean;
  headerCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onToggleHeader?: () => void;
  onToggleCleanChrome?: () => void;
  onCallActiveChange: (active: boolean) => void;
  onSaveNote: (payload: {
    projectId: number | null;
    stageId: null;
    authorDev: DevKey;
    scope: 'personal' | 'project' | 'shared';
    title: string;
    content: string;
    pinned?: boolean;
  }) => Promise<void> | void;
  onAddReminder: (payload: {
    projectId: number | null;
    stageId: null;
    assignee: AssigneeKey;
    visibility: 'shared' | 'personal';
    title: string;
    dueDate: string;
    completed?: boolean;
  }) => Promise<void> | void;
  onOpenMeetingExtraction: (
    projectId: number | null,
    prefill?: { title?: string; transcript?: string; autoRun?: boolean }
  ) => void;
  pendingDirectCall?: { callId: string; mode: DirectCallMode } | null;
  onPendingDirectCallConsumed?: () => void;
  onStartDirectCall?: (mode: DirectCallMode) => void;
  partnerOnline?: boolean;
  diagrams?: DiagramRecord[];
  onSaveDiagram?: (
    id: number,
    patch: { title?: string; elements?: CanvasElement[]; viewState?: CanvasViewState }
  ) => Promise<void> | void;
  onCreateDiagramWithElements?: (
    title: string,
    projectId: number | null,
    elements: CanvasElement[],
    viewState: CanvasViewState
  ) => Promise<number | null>;
  onToast: (message: string) => void;
}

interface RemotePeerMedia {
  streams: MediaStream[];
}

interface PeerConnectionEntry {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  iceRestartTimer: number | null;
  iceRestartAttempts: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

function VideoSurface({
  stream,
  muted,
  mirror,
  fit = 'cover',
  className = '',
  videoElRef,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirror?: boolean;
  fit?: 'cover' | 'contain';
  className?: string;
  videoElRef?: React.MutableRefObject<HTMLVideoElement | null>;
}) {
  const localRef = useRef<HTMLVideoElement | null>(null);

  const setRef = useCallback(
    (node: HTMLVideoElement | null) => {
      localRef.current = node;
      if (videoElRef) {
        videoElRef.current = node;
      }
    },
    [videoElRef]
  );

  useEffect(() => {
    const el = localRef.current;
    if (!el) return;
    el.muted = Boolean(muted);
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    const tryPlay = () => {
      el.play().catch(() => {
        // Autoplay policies may require user gesture for unmuted remote streams
      });
    };
    if (stream) {
      tryPlay();
      el.addEventListener('loadedmetadata', tryPlay);
      el.addEventListener('canplay', tryPlay);
      return () => {
        el.removeEventListener('loadedmetadata', tryPlay);
        el.removeEventListener('canplay', tryPlay);
      };
    }
    return undefined;
  }, [stream, muted]);

  return (
    <video
      ref={setRef}
      autoPlay
      playsInline
      muted={Boolean(muted)}
      className={`block w-full h-full ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${
        mirror ? 'scale-x-[-1]' : ''
      } ${className}`}
    />
  );
}

function AudioSink({ stream }: { stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.play().catch(() => {
      // Ignore autoplay blocks
    });
  }, [stream]);
  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}

export function LiveCallRoomView({
  isAuthenticated,
  currentDevSlot,
  settings,
  projects,
  personalNotes,
  sharedContextSummary = '',
  personalAssistantEnabled,
  sidebarCollapsed = false,
  headerCollapsed = false,
  onToggleSidebar,
  onToggleHeader,
  onToggleCleanChrome,
  onCallActiveChange,
  onSaveNote,
  onAddReminder,
  onOpenMeetingExtraction,
  pendingDirectCall = null,
  onPendingDirectCallConsumed,
  onStartDirectCall,
  partnerOnline = false,
  diagrams = [],
  onSaveDiagram,
  onCreateDiagramWithElements,
  onToast,
}: LiveCallRoomViewProps) {
  const myDisplayName = useMemo(
    () => (currentDevSlot === 'dev2' ? settings.dev2Name : settings.dev1Name),
    [currentDevSlot, settings.dev1Name, settings.dev2Name]
  );

  // Connection & room state
  const [wsStatus, setWsStatus] = useState<'disconnected' | 'connecting' | 'reconnecting' | 'connected'>('disconnected');
  const [inCall, setInCall] = useState(false);
  const [myPeerId, setMyPeerId] = useState<string | null>(null);
  const [room, setRoom] = useState<CallRoomSnapshot>(() => createEmptyCallRoomSnapshot('preview'));
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Local media controls (independently toggleable & simultaneous!)
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [screenFit, setScreenFit] = useState<'contain' | 'cover'>('contain');
  const [mirrorCam, setMirrorCam] = useState(true);
  const [localCamStream, setLocalCamStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [localMicLevel, setLocalMicLevel] = useState(0);
  const [mediaError, setMediaError] = useState('');
  const [showDeviceMenu, setShowDeviceMenu] = useState(false);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedCamId, setSelectedCamId] = useState('');

  // Remote WebRTC media streams keyed by peerId
  const [remoteMediaMap, setRemoteMediaMap] = useState<Record<string, RemotePeerMedia>>({});

  // Personalized Assistant Identity & Soul profiles (shared Layer 1 metadata; private notes stay isolated)
  const myAssistantProfile = useMemo(
    () => getAssistantProfile(settings, currentDevSlot),
    [settings, currentDevSlot]
  );
  const partnerDevSlot: DevKey = currentDevSlot === 'dev2' ? 'dev1' : 'dev2';
  const partnerAssistantProfile = useMemo(
    () => getAssistantProfile(settings, partnerDevSlot),
    [settings, partnerDevSlot]
  );
  const partnerFullName = partnerDevSlot === 'dev2' ? settings.dev2Name : settings.dev1Name;
  const partnerFirstName = partnerFullName.split(' ')[0] || (partnerDevSlot === 'dev2' ? 'Yiğit' : 'Erkan');

  // Opt-in Personal AI Assistant (strictly private Layer-2)
  const [personalAi, setPersonalAi] = useState<CallAiParticipantConfig>(() => ({
    ...createDefaultPersonalAiConfig(currentDevSlot, myDisplayName),
    name: myAssistantProfile.name,
  }));
  const [privateAiNotes, setPrivateAiNotes] = useState<CallAiNoteItem[]>([]);
  const [privateAiMessages, setPrivateAiMessages] = useState<CallChatMessage[]>([]);
  const [generatingNoteFor, setGeneratingNoteFor] = useState<'shared' | 'personal' | null>(null);
  const [askingAi, setAskingAi] = useState(false);

  // Voice output (sequential TTS queue using each assistant's own configured voice) & composer voice input
  const [autoSpeakAi, setAutoSpeakAi] = useState(true);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [composerListening, setComposerListening] = useState(false);
  const ttsQueueRef = useRef<CallChatMessage[]>([]);
  const ttsPlayingRef = useRef(false);
  const activeTtsAudioRef = useRef<HTMLAudioElement | null>(null);
  const composerSpeechRef = useRef<SpeechRecognitionLike | null>(null);

  // Real-time AI Screen Vision & Collaborative Annotation state
  const [aiScreenVisionEnabled, setAiScreenVisionEnabled] = useState(true);
  const [aiLiveWatchEnabled, setAiLiveWatchEnabled] = useState(false);
  const [analyzingScreen, setAnalyzingScreen] = useState(false);
  const [annotateMode, setAnnotateMode] = useState(false);
  const [boardCursors, setBoardCursors] = useState<Record<string, CallBoardCursor>>({});
  const [assistantMemoryScope, setAssistantMemoryScope] = useState<'shared' | 'personal'>('shared');
  const [lastEndedMeeting, setLastEndedMeeting] = useState<{
    title: string;
    transcript: string;
    projectId: number | null;
    entryCount: number;
  } | null>(null);
  const activeScreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastVisionFingerprintRef = useRef<number[] | null>(null);
  const connectAndJoinRoomRef = useRef<(() => Promise<void>) | null>(null);
  const annotationsRef = useRef<CallAnnotationStroke[]>([]);

  useEffect(() => {
    annotationsRef.current = room.annotations ?? [];
  }, [room.annotations]);

  const ensureMeetingConnected = useCallback(() => {
    if (inCallRef.current) return;
    const readyState = wsRef.current?.readyState;
    if (readyState === WebSocket.CONNECTING || readyState === WebSocket.OPEN) return;
    void connectAndJoinRoomRef.current?.();
  }, []);

  // Capture a crisp JPEG frame + lightweight pixel fingerprint directly from the live shared screen video
  // Composites live collaborative annotations directly onto the frame so Gemini Vision sees marks!
  const captureActiveScreenFrame = useCallback((): {
    base64: string;
    mimeType: 'image/jpeg';
    fingerprint: number[];
  } | null => {
    const video = activeScreenVideoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth < 16 || video.videoHeight < 16) {
      return null;
    }
    try {
      const maxWidth = 1280;
      const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
      const targetW = Math.max(32, Math.round(video.videoWidth * scale));
      const targetH = Math.max(32, Math.round(video.videoHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      if (annotationsRef.current.length > 0) {
        drawAnnotationsOnCanvasContext(ctx, targetW, targetH, annotationsRef.current);
      }
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');

      // Tiny 24x14 grayscale fingerprint for fast visual change detection
      const fpCanvas = document.createElement('canvas');
      fpCanvas.width = 24;
      fpCanvas.height = 14;
      const fpCtx = fpCanvas.getContext('2d');
      const fingerprint: number[] = [];
      if (fpCtx) {
        fpCtx.drawImage(video, 0, 0, 24, 14);
        const pixels = fpCtx.getImageData(0, 0, 24, 14).data;
        for (let i = 0; i < pixels.length; i += 4) {
          fingerprint.push(Math.round((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3));
        }
      }
      return { base64, mimeType: 'image/jpeg', fingerprint };
    } catch {
      return null;
    }
  }, []);
  const [savedNoteIds, setSavedNoteIds] = useState<Record<string, boolean>>({});
  const [savedActionNoteIds, setSavedActionNoteIds] = useState<Record<string, boolean>>({});

  // Live Turkish speech-to-text, audio-only call mode, wake-word AI & spotlight pin
  const [callMode, setCallMode] = useState<'video' | 'audio'>('video');
  const [wakeWordEnabled, setWakeWordEnabled] = useState(true);
  const [wakeStatusLabel, setWakeStatusLabel] = useState('');
  const [liveCaptionsOn, setLiveCaptionsOn] = useState(false);
  const [interimCaption, setInterimCaption] = useState('');
  const wakeWordEnabledRef = useRef(true);
  const lastTtsEndedAtRef = useRef(0);
  const lastWakeTriggerAtRef = useRef(0);
  const handleWakeCommandRef = useRef<((text: string) => void) | null>(null);
  const [sideTab, setSideTab] = useState<'ai' | 'notes' | 'chat' | 'transcript'>('ai');
  const [spotlightPeerId, setSpotlightPeerId] = useState<'local' | string | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [chatTarget, setChatTarget] = useState<'room' | 'ai_shared' | 'ai_personal' | 'ai_partner' | 'ai_dialogue'>('room');
  const [manualTranscriptInput, setManualTranscriptInput] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Refs for WebSocket, WebRTC, media streams, speech recognition
  const wsRef = useRef<WebSocket | null>(null);
  const myPeerIdRef = useRef<string | null>(null);
  const inCallRef = useRef(false);
  const shouldStayInCallRef = useRef(false);
  const connectingRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const lastPongAtRef = useRef(Date.now());
  const pingTimerRef = useRef<number | null>(null);
  const consumedDirectCallRef = useRef<string | null>(null);
  const peerConnectionsRef = useRef<Map<string, PeerConnectionEntry>>(new Map());
  const micStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioRafRef = useRef<number | null>(null);
  const spotlightStageRef = useRef<HTMLDivElement | null>(null);
  const lastAutoSharedCountRef = useRef(0);
  const lastAutoPersonalCountRef = useRef(0);

  // Keep personal AI name synced with configured Soul profile
  useEffect(() => {
    setPersonalAi((prev) => ({
      ...prev,
      id: `ai_personal_${currentDevSlot}`,
      name: myAssistantProfile.name,
      ownerDevKey: currentDevSlot,
    }));
  }, [currentDevSlot, myAssistantProfile.name]);

  const stopTtsPlayback = useCallback(() => {
    ttsQueueRef.current = [];
    ttsPlayingRef.current = false;
    if (activeTtsAudioRef.current) {
      try {
        activeTtsAudioRef.current.pause();
      } catch {
        // ignore
      }
      activeTtsAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setSpeakingMsgId(null);
  }, []);

  const drainTtsQueue = useCallback(async () => {
    if (ttsPlayingRef.current) return;
    const next = ttsQueueRef.current.shift();
    if (!next) return;
    ttsPlayingRef.current = true;
    setSpeakingMsgId(next.id);

    const speechText = stripMarkdownForSpeech(next.text.replace(/^👁\s*(\[Canlı Ekran\]\s*)?/, ''), 900);
    const chosenVoice =
      next.voice ||
      (next.ownerDevKey === partnerDevSlot ? partnerAssistantProfile.voice : myAssistantProfile.voice);

    const finish = () => {
      activeTtsAudioRef.current = null;
      ttsPlayingRef.current = false;
      lastTtsEndedAtRef.current = Date.now();
      setSpeakingMsgId(null);
      void drainTtsQueue();
    };

    if (!speechText) {
      finish();
      return;
    }

    try {
      const resp = await callApiFetch('/api/assistant/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: speechText,
          voice: chosenVoice,
          source: next.visibility === 'private' ? 'personal' : 'shared',
          assistantEnabled: true,
        }),
      });
      const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
      if (!resp.ok || !data.audioBase64) throw new Error('TTS unavailable');
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      activeTtsAudioRef.current = audio;
      audio.onended = finish;
      audio.onerror = finish;
      await audio.play();
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          const utter = new SpeechSynthesisUtterance(speechText);
          utter.lang = 'tr-TR';
          utter.onend = finish;
          utter.onerror = finish;
          window.speechSynthesis.speak(utter);
          return;
        } catch {
          // ignore
        }
      }
      finish();
    }
  }, [myAssistantProfile.voice, partnerAssistantProfile.voice, partnerDevSlot]);

  const enqueueSpeakMessages = useCallback(
    (items: CallChatMessage[]) => {
      if (!items.length) return;
      ttsQueueRef.current.push(...items);
      void drainTtsQueue();
    },
    [drainTtsQueue]
  );

  const toggleSpeakSingleMessage = useCallback(
    (msg: CallChatMessage) => {
      if (speakingMsgId === msg.id) {
        stopTtsPlayback();
        return;
      }
      stopTtsPlayback();
      enqueueSpeakMessages([msg]);
    },
    [speakingMsgId, stopTtsPlayback, enqueueSpeakMessages]
  );

  const toggleComposerVoiceInput = useCallback(() => {
    if (composerListening) {
      try {
        composerSpeechRef.current?.stop();
      } catch {
        // ignore
      }
      composerSpeechRef.current = null;
      setComposerListening(false);
      return;
    }
    const RecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
    if (!RecCtor) {
      onToast('Tarayıcınız sesli dikteyi desteklemiyor.');
      return;
    }
    try {
      const rec = new RecCtor();
      rec.lang = 'tr-TR';
      rec.continuous = false;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        const last = ev.results[ev.results.length - 1];
        const spoken = last?.[0]?.transcript?.trim() || '';
        if (spoken) setChatInput(spoken);
      };
      rec.onerror = () => setComposerListening(false);
      rec.onend = () => {
        composerSpeechRef.current = null;
        setComposerListening(false);
      };
      composerSpeechRef.current = rec;
      setComposerListening(true);
      rec.start();
    } catch {
      setComposerListening(false);
      onToast('Mikrofon başlatılamadı.');
    }
  }, [composerListening, onToast]);

  // Keep inCallRef and notify parent for 3D Studio 'meeting' presence
  useEffect(() => {
    inCallRef.current = inCall;
    onCallActiveChange(inCall);
  }, [inCall, onCallActiveChange]);

  // Duration timer while in call
  useEffect(() => {
    if (!inCall) {
      setElapsedSec(0);
      return;
    }
    const startMs = room.startedAt ? Date.parse(room.startedAt) : Date.now();
    const updateTick = () => {
      const diff = Math.max(0, Math.floor((Date.now() - (Number.isFinite(startMs) ? startMs : Date.now())) / 1000));
      setElapsedSec(diff);
    };
    updateTick();
    const id = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(id);
  }, [inCall, room.startedAt]);

  // Enumerate hardware cameras and microphones
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
      setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
    } catch {
      // Ignore enumeration errors on restricted environments
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  // Poll passive room status when not yet joined so user sees if teammate is waiting
  useEffect(() => {
    if (inCall) return;
    let cancelled = false;
    const pollStatus = async () => {
      try {
        const res = await callApiFetch(`/api/call/status?devKey=${currentDevSlot}`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          room?: {
            roomKey: string;
            startedAt: string | null;
            sharedAiIncluded: boolean;
            sharedAiTakingNotes: boolean;
            participants: Array<{
              peerId: string;
              devKey: DevKey;
              displayName: string;
              micOn: boolean;
              camOn: boolean;
              screenOn: boolean;
            }>;
          };
        };
        if (data.room && !inCallRef.current) {
          setRoom((prev) => ({
            ...prev,
            roomKey: data.room!.roomKey,
            startedAt: data.room!.startedAt,
            sharedAi: {
              ...prev.sharedAi,
              included: data.room!.sharedAiIncluded,
              noteTakingEnabled: data.room!.sharedAiTakingNotes,
            },
            participants: data.room!.participants.map((p) => ({
              ...p,
              cameraStreamId: '',
              screenStreamId: '',
              personalAiActive: false,
              personalAiTakingNotes: false,
              joinedAt: data.room!.startedAt ?? new Date().toISOString(),
            })),
          }));
        }
      } catch {
        // Ignore transient poll failures
      }
    };
    void pollStatus();
    const id = window.setInterval(pollStatus, 8000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [inCall, currentDevSlot]);

  // Helper to send JSON over active WS
  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const broadcastLocalMediaState = useCallback(
    (overrides?: {
      micOn?: boolean;
      camOn?: boolean;
      screenOn?: boolean;
      cameraStreamId?: string;
      screenStreamId?: string;
      personalAiActive?: boolean;
      personalAiTakingNotes?: boolean;
    }) => {
      sendWs({
        type: 'media:update',
        micOn: overrides?.micOn ?? Boolean(micStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled)),
        camOn: overrides?.camOn ?? Boolean(camStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)),
        screenOn: overrides?.screenOn ?? Boolean(screenStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)),
        cameraStreamId: overrides?.cameraStreamId ?? camStreamRef.current?.id ?? '',
        screenStreamId: overrides?.screenStreamId ?? screenStreamRef.current?.id ?? '',
        personalAiActive: overrides?.personalAiActive ?? personalAi.included,
        personalAiTakingNotes: overrides?.personalAiTakingNotes ?? (personalAi.included && personalAi.noteTakingEnabled),
      });
    },
    [sendWs, personalAi.included, personalAi.noteTakingEnabled]
  );

  // Sync all active local tracks onto a specific RTCPeerConnection
  const syncTracksToPeer = useCallback((pc: RTCPeerConnection) => {
    const desiredTracks: Array<{ track: MediaStreamTrack; stream: MediaStream }> = [];
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getAudioTracks()) {
        if (track.readyState === 'live') desiredTracks.push({ track, stream: micStreamRef.current });
      }
    }
    if (camStreamRef.current) {
      for (const track of camStreamRef.current.getVideoTracks()) {
        if (track.readyState === 'live') desiredTracks.push({ track, stream: camStreamRef.current });
      }
    }
    if (screenStreamRef.current) {
      for (const track of screenStreamRef.current.getTracks()) {
        if (track.readyState === 'live') desiredTracks.push({ track, stream: screenStreamRef.current });
      }
    }

    const desiredIds = new Set(desiredTracks.map((d) => d.track.id));
    const senders = pc.getSenders();
    for (const sender of senders) {
      if (sender.track && !desiredIds.has(sender.track.id)) {
        try {
          pc.removeTrack(sender);
        } catch {
          // ignore
        }
      }
    }

    const existingIds = new Set(pc.getSenders().map((s) => s.track?.id).filter(Boolean));
    for (const item of desiredTracks) {
      if (!existingIds.has(item.track.id)) {
        try {
          pc.addTrack(item.track, item.stream);
        } catch {
          // ignore duplicate track errors
        }
      }
    }
  }, []);

  const syncTracksToAllPeers = useCallback(() => {
    for (const entry of peerConnectionsRef.current.values()) {
      syncTracksToPeer(entry.pc);
    }
  }, [syncTracksToPeer]);

  // Trigger an automatic WebRTC ICE restart offer when P2P path drops
  const triggerIceRestart = useCallback(
    async (remotePeerId: string) => {
      const entry = peerConnectionsRef.current.get(remotePeerId);
      if (!entry) return;
      const { pc } = entry;
      if (pc.connectionState === 'closed' || pc.signalingState === 'closed') return;
      if (entry.iceRestartAttempts >= 4) return;
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;

      entry.iceRestartAttempts += 1;
      try {
        entry.makingOffer = true;
        if (typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
        const offer = await pc.createOffer({ iceRestart: true });
        if ((pc.signalingState as RTCSignalingState) !== 'closed') {
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            sendWs({
              type: 'signal',
              toPeerId: remotePeerId,
              signalType: 'offer',
              payload: pc.localDescription.toJSON(),
            });
          }
        }
      } catch {
        // Retry handled by next state transition or reconnect
      } finally {
        entry.makingOffer = false;
      }
    },
    [sendWs]
  );

  // Create or get RTCPeerConnection for a remote peer (Perfect Negotiation + ICE Restart)
  const ensurePeerConnection = useCallback(
    (remotePeerId: string): PeerConnectionEntry => {
      const existing = peerConnectionsRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const entry: PeerConnectionEntry = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        pendingCandidates: [],
        iceRestartTimer: null,
        iceRestartAttempts: 0,
      };
      peerConnectionsRef.current.set(remotePeerId, entry);

      const scheduleRestart = (delayMs: number) => {
        if (entry.iceRestartTimer !== null) return;
        entry.iceRestartTimer = window.setTimeout(() => {
          entry.iceRestartTimer = null;
          if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed' || pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            void triggerIceRestart(remotePeerId);
          }
        }, delayMs);
      };

      const clearRestartTimer = () => {
        if (entry.iceRestartTimer !== null) {
          window.clearTimeout(entry.iceRestartTimer);
          entry.iceRestartTimer = null;
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWs({
            type: 'signal',
            toPeerId: remotePeerId,
            signalType: 'ice-candidate',
            payload: ev.candidate.toJSON(),
          });
        }
      };

      pc.onnegotiationneeded = async () => {
        try {
          entry.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription) {
            sendWs({
              type: 'signal',
              toPeerId: remotePeerId,
              signalType: 'offer',
              payload: pc.localDescription.toJSON(),
            });
          }
        } catch {
          // Ignore transient negotiation errors
        } finally {
          entry.makingOffer = false;
        }
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams[0] ?? new MediaStream([ev.track]);
        setRemoteMediaMap((prev) => {
          const current = prev[remotePeerId]?.streams ?? [];
          const hasStream = current.some((s) => s.id === stream.id);
          const nextStreams = hasStream ? [...current] : [...current, stream];
          return {
            ...prev,
            [remotePeerId]: { streams: nextStreams },
          };
        });

        ev.track.onended = () => {
          setRemoteMediaMap((prev) => {
            const current = prev[remotePeerId]?.streams ?? [];
            const filtered = current.filter((s) =>
              s.getTracks().some((t) => t.readyState === 'live')
            );
            return {
              ...prev,
              [remotePeerId]: { streams: filtered },
            };
          });
        };
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          clearRestartTimer();
          entry.iceRestartAttempts = 0;
        } else if (pc.iceConnectionState === 'disconnected') {
          scheduleRestart(1800);
        } else if (pc.iceConnectionState === 'failed') {
          clearRestartTimer();
          void triggerIceRestart(remotePeerId);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          clearRestartTimer();
          entry.iceRestartAttempts = 0;
        } else if (pc.connectionState === 'disconnected') {
          scheduleRestart(1800);
        } else if (pc.connectionState === 'failed') {
          clearRestartTimer();
          void triggerIceRestart(remotePeerId);
        } else if (pc.connectionState === 'closed') {
          clearRestartTimer();
          setRemoteMediaMap((prev) => {
            const next = { ...prev };
            delete next[remotePeerId];
            return next;
          });
        }
      };

      syncTracksToPeer(pc);
      return entry;
    },
    [sendWs, syncTracksToPeer, triggerIceRestart]
  );

  const closePeerConnection = useCallback((remotePeerId: string) => {
    const entry = peerConnectionsRef.current.get(remotePeerId);
    if (entry) {
      if (entry.iceRestartTimer !== null) {
        window.clearTimeout(entry.iceRestartTimer);
        entry.iceRestartTimer = null;
      }
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
      peerConnectionsRef.current.delete(remotePeerId);
    }
    setRemoteMediaMap((prev) => {
      if (!(remotePeerId in prev)) return prev;
      const next = { ...prev };
      delete next[remotePeerId];
      return next;
    });
  }, []);

  const closeAllPeerConnections = useCallback(() => {
    for (const peerId of Array.from(peerConnectionsRef.current.keys())) {
      closePeerConnection(peerId);
    }
  }, [closePeerConnection]);

  // Handle incoming WebRTC signaling packet (with ICE candidate buffering)
  const handleSignalPacket = useCallback(
    async (fromPeerId: string, signalType: 'offer' | 'answer' | 'ice-candidate', payload: unknown) => {
      const localId = myPeerIdRef.current;
      if (!localId || fromPeerId === localId) return;
      const entry = ensurePeerConnection(fromPeerId);
      const { pc } = entry;
      const polite = isPolitePeer(localId, fromPeerId);

      try {
        if (signalType === 'offer' || signalType === 'answer') {
          const desc = payload as RTCSessionDescriptionInit;
          const offerCollision =
            desc.type === 'offer' && (entry.makingOffer || pc.signalingState !== 'stable');
          entry.ignoreOffer = !polite && offerCollision;
          if (entry.ignoreOffer) return;

          await pc.setRemoteDescription(desc);

          // Flush any ICE candidates that arrived before remoteDescription was ready
          if (entry.pendingCandidates.length > 0) {
            const queued = entry.pendingCandidates.splice(0, entry.pendingCandidates.length);
            for (const cand of queued) {
              try {
                await pc.addIceCandidate(cand);
              } catch {
                // ignore stale candidate
              }
            }
          }

          if (desc.type === 'offer') {
            await pc.setLocalDescription();
            if (pc.localDescription) {
              sendWs({
                type: 'signal',
                toPeerId: fromPeerId,
                signalType: 'answer',
                payload: pc.localDescription.toJSON(),
              });
            }
          }
        } else if (signalType === 'ice-candidate') {
          const candidate = payload as RTCIceCandidateInit;
          if (!pc.remoteDescription) {
            if (entry.pendingCandidates.length < 64) {
              entry.pendingCandidates.push(candidate);
            }
            return;
          }
          try {
            await pc.addIceCandidate(candidate);
          } catch {
            if (!entry.ignoreOffer) {
              // Ignore benign late ICE candidates
            }
          }
        }
      } catch {
        // Ignore recoverable SDP race conditions
      }
    },
    [ensurePeerConnection, sendWs]
  );

  // Stop local audio meter
  const stopAudioLevelMeter = useCallback(() => {
    if (audioRafRef.current !== null) {
      cancelAnimationFrame(audioRafRef.current);
      audioRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setLocalMicLevel(0);
  }, []);

  const startAudioLevelMeter = useCallback(
    (stream: MediaStream) => {
      stopAudioLevelMeter();
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          setLocalMicLevel(Math.min(1, avg / 70));
          audioRafRef.current = requestAnimationFrame(tick);
        };
        audioRafRef.current = requestAnimationFrame(tick);
      } catch {
        // Audio metering is decorative only
      }
    },
    [stopAudioLevelMeter]
  );

  // Stop individual hardware tracks cleanly
  const stopMic = useCallback(() => {
    stopAudioLevelMeter();
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setMicOn(false);
    syncTracksToAllPeers();
    broadcastLocalMediaState({ micOn: false });
  }, [stopAudioLevelMeter, syncTracksToAllPeers, broadcastLocalMediaState]);

  const stopCam = useCallback(() => {
    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    }
    setLocalCamStream(null);
    setCamOn(false);
    syncTracksToAllPeers();
    broadcastLocalMediaState({ camOn: false, cameraStreamId: '' });
  }, [syncTracksToAllPeers, broadcastLocalMediaState]);

  const stopScreen = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setLocalScreenStream(null);
    setScreenOn(false);
    syncTracksToAllPeers();
    broadcastLocalMediaState({ screenOn: false, screenStreamId: '' });
  }, [syncTracksToAllPeers, broadcastLocalMediaState]);

  // Toggle Microphone independently
  const handleToggleMic = useCallback(async () => {
    setMediaError('');
    if (micOn) {
      stopMic();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Bu tarayıcı mikrofon erişimini desteklemiyor.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedMicId
          ? { deviceId: { exact: selectedMicId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      micStreamRef.current = stream;
      setMicOn(true);
      startAudioLevelMeter(stream);
      void refreshDevices();
      syncTracksToAllPeers();
      broadcastLocalMediaState({ micOn: true });
      ensureMeetingConnected();
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError') {
        setMediaError('Mikrofon izni reddedildi. Tarayıcı adres çubuğundan izin verebilirsiniz.');
      } else {
        setMediaError('Mikrofon bulunamadı veya başka bir uygulama tarafından kullanılıyor.');
      }
    }
  }, [micOn, stopMic, selectedMicId, startAudioLevelMeter, refreshDevices, syncTracksToAllPeers, broadcastLocalMediaState, ensureMeetingConnected]);

  // Toggle Camera independently (simultaneous with mic and screen!)
  const handleToggleCam = useCallback(async () => {
    setMediaError('');
    if (camOn) {
      stopCam();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Bu tarayıcı kamera erişimini desteklemiyor.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: selectedCamId
          ? { deviceId: { exact: selectedCamId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      camStreamRef.current = stream;
      setLocalCamStream(stream);
      setCamOn(true);
      setCallMode('video');
      void refreshDevices();
      syncTracksToAllPeers();
      broadcastLocalMediaState({ camOn: true, cameraStreamId: stream.id });
      ensureMeetingConnected();
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError') {
        setMediaError('Kamera izni reddedildi. İzin verip tekrar deneyebilirsiniz.');
      } else {
        setMediaError('Kamera bulunamadı veya şu an kullanılamıyor.');
      }
    }
  }, [camOn, stopCam, selectedCamId, refreshDevices, syncTracksToAllPeers, broadcastLocalMediaState, ensureMeetingConnected]);

  // Helper: request display stream with graceful video-only fallback when system audio isn't supported
  const acquireDisplayStream = useCallback(async (): Promise<MediaStream> => {
    try {
      return await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 24, max: 30 } },
        audio: true,
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        throw err;
      }
      // Retry without audio constraints (some browsers/OSes reject audio: true in getDisplayMedia)
      return await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    }
  }, []);

  const activateScreenStream = useCallback(
    (stream: MediaStream, toastText: string) => {
      // Clean up any previous screen stream without clearing UI first
      if (screenStreamRef.current && screenStreamRef.current !== stream) {
        screenStreamRef.current.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
      }
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          if (screenStreamRef.current === stream) {
            stopScreen();
          }
        };
      }
      screenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setCallMode('video');
      setScreenOn(true);
      setSpotlightPeerId(null);
      lastVisionFingerprintRef.current = null;
      syncTracksToAllPeers();
      broadcastLocalMediaState({ screenOn: true, screenStreamId: stream.id });
      ensureMeetingConnected();
      onToast(toastText);
    },
    [stopScreen, syncTracksToAllPeers, broadcastLocalMediaState, ensureMeetingConnected, onToast]
  );

  // Toggle Screen Share independently (simultaneous with camera and mic!)
  const handleToggleScreen = useCallback(async () => {
    setMediaError('');
    if (screenOn) {
      stopScreen();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaError('Bu tarayıcı ekran paylaşımını desteklemiyor. Chrome, Edge veya güncel Firefox kullanabilirsiniz.');
      return;
    }
    try {
      const stream = await acquireDisplayStream();
      activateScreenStream(stream, 'Ekran paylaşımı ana sahnede başlatıldı.');
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('permissions policy') || msg.includes('disallow')) {
        setMediaError(
          'Tarayıcı önizleme çerçevesi ekran yakalama iznini kısıtladı. Uygulamayı ayrı tarayıcı sekmesinde açarak ekran paylaşımını doğrudan kullanabilirsiniz.'
        );
      } else if (name !== 'NotAllowedError' && name !== 'AbortError') {
        setMediaError('Ekran paylaşımı başlatılamadı. Lütfen tarayıcı izinlerini kontrol edin.');
      }
    }
  }, [screenOn, stopScreen, acquireDisplayStream, activateScreenStream]);

  // Switch active shared window/tab directly inside the stage
  const handleReplaceScreen = useCallback(async () => {
    setMediaError('');
    if (!navigator.mediaDevices?.getDisplayMedia) return;
    try {
      const stream = await acquireDisplayStream();
      activateScreenStream(stream, 'Paylaşılan ekran güncellendi.');
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('permissions policy') || msg.includes('disallow')) {
        setMediaError(
          'Tarayıcı önizleme çerçevesi ekran yakalama iznini kısıtladı. Uygulamayı ayrı sekmede açabilirsiniz.'
        );
      } else if (name !== 'NotAllowedError' && name !== 'AbortError') {
        setMediaError('Paylaşılan ekran değiştirilemedi.');
      }
    }
  }, [acquireDisplayStream, activateScreenStream]);

  // Live Turkish SpeechRecognition -> pushes spoken sentences into shared room transcript
  const stopLiveCaptions = useCallback(() => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onend = null;
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    setLiveCaptionsOn(false);
    setInterimCaption('');
  }, []);

  const handleToggleLiveCaptions = useCallback(() => {
    if (liveCaptionsOn) {
      stopLiveCaptions();
      return;
    }
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setMediaError('Canlı ses dökümü bu tarayıcıda desteklenmiyor. Döküm sekmesinden manuel satır ekleyebilirsiniz.');
      return;
    }
    try {
      const rec = new SpeechRecCtor();
      rec.lang = 'tr-TR';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          const text = res[0]?.transcript?.trim() ?? '';
          if (!text) continue;
          if (res.isFinal) {
            const entryId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            if (wsRef.current?.readyState === WebSocket.OPEN) {
              sendWs({ type: 'transcript:add', id: entryId, text });
            } else {
              setRoom((prev) => ({
                ...prev,
                transcript: [
                  ...prev.transcript,
                  {
                    id: entryId,
                    speakerDevKey: currentDevSlot,
                    speakerName: myDisplayName,
                    text,
                    createdAt: new Date().toISOString(),
                  },
                ],
              }));
            }
            // Hands-free wake-word assistant routing (skip if TTS is speaking or just ended to avoid self-echo)
            if (
              wakeWordEnabledRef.current &&
              !ttsPlayingRef.current &&
              Date.now() - lastTtsEndedAtRef.current > 2000 &&
              Date.now() - lastWakeTriggerAtRef.current > 2500
            ) {
              handleWakeCommandRef.current?.(text);
            }
          } else {
            interim += (interim ? ' ' : '') + text;
          }
        }
        setInterimCaption(interim);
      };
      rec.onerror = () => {
        setInterimCaption('');
      };
      rec.onend = () => {
        if (speechRecRef.current === rec) {
          try {
            rec.start();
          } catch {
            setLiveCaptionsOn(false);
          }
        }
      };
      rec.start();
      speechRecRef.current = rec;
      setLiveCaptionsOn(true);
      ensureMeetingConnected();
      onToast('Canlı Türkçe dinleme ve sesli asistan hitabı açıldı.');
    } catch {
      setMediaError('Canlı konuşma dökümü başlatılamadı.');
    }
  }, [liveCaptionsOn, stopLiveCaptions, sendWs, currentDevSlot, myDisplayName, ensureMeetingConnected, onToast]);

  // Connect WebSocket & Join/Start Meeting Room (with reliable auto-reconnect)
  const connectAndJoinRoom = useCallback(async (isReconnect = false) => {
    if (
      connectingRef.current ||
      wsRef.current?.readyState === WebSocket.CONNECTING ||
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      return;
    }

    connectingRef.current = true;
    shouldStayInCallRef.current = true;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (!isReconnect) {
      setMediaError('');
      reconnectAttemptRef.current = 0;
    }
    setWsStatus(isReconnect ? 'reconnecting' : 'connecting');

    let idToken = '';
    try {
      idToken = isAuthenticated ? (await getFreshIdToken()) || '' : '';
    } catch {
      idToken = '';
    }

    if (!shouldStayInCallRef.current) {
      connectingRef.current = false;
      setWsStatus('disconnected');
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/call`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      connectingRef.current = false;
      setWsStatus('reconnecting');
      const delay = Math.min(8000, Math.round(1000 * Math.pow(1.6, reconnectAttemptRef.current)));
      reconnectAttemptRef.current += 1;
      reconnectTimerRef.current = window.setTimeout(() => {
        if (shouldStayInCallRef.current) void connectAndJoinRoom(true);
      }, delay);
      return;
    }

    wsRef.current = ws;

    const scheduleReconnect = () => {
      if (!shouldStayInCallRef.current || wsRef.current !== ws) return;
      if (reconnectTimerRef.current) return;
      setWsStatus('reconnecting');
      const delay = Math.min(8000, Math.round(1000 * Math.pow(1.6, reconnectAttemptRef.current)));
      reconnectAttemptRef.current += 1;
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        if (shouldStayInCallRef.current) {
          void connectAndJoinRoom(true);
        }
      }, delay);
    };

    ws.onopen = () => {
      connectingRef.current = false;
      lastPongAtRef.current = Date.now();
      reconnectAttemptRef.current = 0;
      setWsStatus('connected');
      ws.send(
        JSON.stringify({
          type: 'join',
          token: idToken,
          devKey: currentDevSlot,
          displayName: myDisplayName,
          micOn: Boolean(micStreamRef.current),
          camOn: Boolean(camStreamRef.current),
          screenOn: Boolean(screenStreamRef.current),
          cameraStreamId: camStreamRef.current?.id ?? '',
          screenStreamId: screenStreamRef.current?.id ?? '',
          personalAiActive: personalAi.included,
          personalAiTakingNotes: personalAi.included && personalAi.noteTakingEnabled,
        })
      );

      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          // Detect dead/half-open proxy sockets and recycle them immediately
          if (Date.now() - lastPongAtRef.current > 32000) {
            try {
              ws.close();
            } catch {
              // ignore
            }
            return;
          }
          try {
            ws.send(JSON.stringify({ type: 'ping' }));
          } catch {
            // ignore
          }
        }
      }, 12000);
    };

    ws.onmessage = (event) => {
      lastPongAtRef.current = Date.now();
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'pong') {
        return;
      }

      if (msg.type === 'joined' && typeof msg.peerId === 'string' && msg.room) {
        const wasInCall = isReconnect && inCallRef.current;
        // Fresh peerId after reconnect: rebuild WebRTC connections cleanly
        if (myPeerIdRef.current && myPeerIdRef.current !== msg.peerId) {
          closeAllPeerConnections();
        }
        myPeerIdRef.current = msg.peerId;
        setMyPeerId(msg.peerId);
        const snap = msg.room as CallRoomSnapshot;
        setRoom(snap);
        inCallRef.current = true;
        setInCall(true);
        setMediaError('');
        // Initiate WebRTC connections to existing peers in the room
        for (const p of snap.participants) {
          if (p.peerId !== msg.peerId) {
            ensurePeerConnection(p.peerId);
          }
        }
        if (wasInCall) {
          onToast('Toplantı bağlantısı yeniden kuruldu.');
        }
        return;
      }

      if (msg.type === 'room:state' && msg.room) {
        const snap = msg.room as CallRoomSnapshot;
        setRoom(snap);
        const localId = myPeerIdRef.current;
        if (localId) {
          const activePeerIds = new Set(snap.participants.map((p) => p.peerId));
          for (const p of snap.participants) {
            if (p.peerId !== localId) {
              ensurePeerConnection(p.peerId);
            }
          }
          for (const existingId of Array.from(peerConnectionsRef.current.keys())) {
            if (!activePeerIds.has(existingId)) {
              closePeerConnection(existingId);
            }
          }
        }
        return;
      }

      if (msg.type === 'peer:joined' && msg.participant) {
        const p = msg.participant as CallParticipant;
        if (p.peerId !== myPeerIdRef.current) {
          ensurePeerConnection(p.peerId);
          onToast(`${p.displayName} görüşmeye katıldı.`);
        }
        return;
      }

      if (msg.type === 'peer:left' && typeof msg.peerId === 'string') {
        const leftPeerId = msg.peerId;
        closePeerConnection(leftPeerId);
        setBoardCursors((prev) => {
          if (!(leftPeerId in prev)) return prev;
          const next = { ...prev };
          delete next[leftPeerId];
          return next;
        });
        return;
      }

      if (msg.type === 'board:update' && msg.board && typeof msg.board === 'object') {
        setRoom((prev) => ({
          ...prev,
          sharedBoard: msg.board as NonNullable<CallRoomSnapshot['sharedBoard']>,
        }));
        return;
      }

      if (
        msg.type === 'board:cursor' &&
        typeof msg.peerId === 'string' &&
        typeof msg.x === 'number' &&
        typeof msg.y === 'number'
      ) {
        const cursorPeerId = msg.peerId;
        setBoardCursors((prev) => ({
          ...prev,
          [cursorPeerId]: {
            peerId: cursorPeerId,
            devKey: msg.devKey === 'dev2' ? 'dev2' : 'dev1',
            displayName: typeof msg.displayName === 'string' ? msg.displayName : 'Katılımcı',
            x: msg.x as number,
            y: msg.y as number,
            updatedAt: typeof msg.updatedAt === 'number' ? msg.updatedAt : Date.now(),
          },
        }));
        return;
      }

      if (
        msg.type === 'signal' &&
        typeof msg.fromPeerId === 'string' &&
        (msg.signalType === 'offer' || msg.signalType === 'answer' || msg.signalType === 'ice-candidate')
      ) {
        void handleSignalPacket(msg.fromPeerId, msg.signalType, msg.payload);
        return;
      }

      if (msg.type === 'error' && typeof msg.message === 'string') {
        setMediaError(msg.message);
      }
    };

    ws.onerror = () => {
      connectingRef.current = false;
      try {
        ws.close();
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      connectingRef.current = false;
      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      if (shouldStayInCallRef.current) {
        scheduleReconnect();
      } else {
        setWsStatus('disconnected');
      }
    };
  }, [
    isAuthenticated,
    currentDevSlot,
    myDisplayName,
    personalAi.included,
    personalAi.noteTakingEnabled,
    ensurePeerConnection,
    closePeerConnection,
    closeAllPeerConnections,
    handleSignalPacket,
    onToast,
  ]);

  useEffect(() => {
    connectAndJoinRoomRef.current = () => connectAndJoinRoom(false);
  }, [connectAndJoinRoom]);

  // Keep wakeWordEnabled ref synced
  useEffect(() => {
    wakeWordEnabledRef.current = wakeWordEnabled;
  }, [wakeWordEnabled]);

  // Auto-join room with mic (and camera if video) when a direct call is accepted
  useEffect(() => {
    if (!pendingDirectCall) return;
    if (consumedDirectCallRef.current === pendingDirectCall.callId) return;
    consumedDirectCallRef.current = pendingDirectCall.callId;
    onPendingDirectCallConsumed?.();

    const startDirectMedia = async () => {
      setCallMode(pendingDirectCall.mode === 'audio' ? 'audio' : 'video');
      await connectAndJoinRoom(false);
      if (!micStreamRef.current) {
        await handleToggleMic();
      }
      if (pendingDirectCall.mode === 'video' && !camStreamRef.current) {
        await handleToggleCam();
      }
      if (pendingDirectCall.mode === 'audio' && !liveCaptionsOn) {
        handleToggleLiveCaptions();
      }
    };
    void startDirectMedia();
  }, [pendingDirectCall, onPendingDirectCallConsumed, connectAndJoinRoom, handleToggleMic, handleToggleCam, liveCaptionsOn, handleToggleLiveCaptions]);

  // Immediate reconnect when network returns or tab regains focus during an active call
  useEffect(() => {
    const tryImmediateReconnect = () => {
      if (!shouldStayInCallRef.current) return;
      const state = wsRef.current?.readyState;
      if (state !== WebSocket.OPEN && state !== WebSocket.CONNECTING) {
        reconnectAttemptRef.current = 0;
        void connectAndJoinRoom(true);
      } else if (state === WebSocket.OPEN) {
        // Also gently recover any stalled WebRTC connections
        for (const [peerId, entry] of peerConnectionsRef.current.entries()) {
          if (entry.pc.iceConnectionState === 'disconnected' || entry.pc.iceConnectionState === 'failed') {
            void triggerIceRestart(peerId);
          }
        }
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tryImmediateReconnect();
    };
    window.addEventListener('online', tryImmediateReconnect);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', tryImmediateReconnect);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [connectAndJoinRoom, triggerIceRestart]);

  const handleLeaveRoom = useCallback(() => {
    const compiledTranscript = buildFullMeetingWrapUpTranscript(
      room.transcript,
      room.messages,
      [...privateAiNotes, ...room.aiNotes]
    );
    const totalEntries =
      room.transcript.length +
      room.messages.filter((m) => m.senderType !== 'system').length +
      room.aiNotes.length +
      privateAiNotes.length;
    if (compiledTranscript.length >= 10 && totalEntries > 0) {
      const proj = projects.find((p) => p.id === selectedProjectId);
      setLastEndedMeeting({
        title: proj ? `${proj.title} · Canlı Toplantı Özeti` : 'Canlı Toplantı Özeti',
        transcript: compiledTranscript,
        projectId: selectedProjectId,
        entryCount: totalEntries,
      });
    }

    shouldStayInCallRef.current = false;
    connectingRef.current = false;
    inCallRef.current = false;
    setInCall(false);
    setAnnotateMode(false);
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'leave' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    myPeerIdRef.current = null;
    setMyPeerId(null);
    setWsStatus('disconnected');
    closeAllPeerConnections();
    stopLiveCaptions();
    stopMic();
    stopCam();
    stopScreen();
    onToast('Toplantıdan ayrıldınız.');
  }, [
    room.transcript,
    room.messages,
    room.aiNotes,
    privateAiNotes,
    projects,
    selectedProjectId,
    closeAllPeerConnections,
    stopLiveCaptions,
    stopMic,
    stopCam,
    stopScreen,
    onToast,
  ]);

  // Cleanup everything on unmount
  useEffect(() => {
    return () => {
      shouldStayInCallRef.current = false;
      connectingRef.current = false;
      inCallRef.current = false;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
      for (const entry of peerConnectionsRef.current.values()) {
        try {
          entry.pc.close();
        } catch {
          // ignore
        }
      }
      peerConnectionsRef.current.clear();
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (speechRecRef.current) {
        try {
          speechRecRef.current.onend = null;
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (audioRafRef.current !== null) cancelAnimationFrame(audioRafRef.current);
      audioCtxRef.current?.close().catch(() => {});
      stopTtsPlayback();
      try {
        composerSpeechRef.current?.stop();
      } catch {
        // ignore
      }
      onCallActiveChange(false);
    };
  }, [onCallActiveChange, stopTtsPlayback]);

  // Unified Personal Digital Assistant Controls (each dev controls ONLY their own Digital Assistant)
  const myAssistantInRoom =
    assistantMemoryScope === 'shared' ? room.sharedAi.included || personalAi.included : personalAi.included;
  const myAssistantTakingNotes =
    assistantMemoryScope === 'shared'
      ? room.sharedAi.noteTakingEnabled || personalAi.noteTakingEnabled
      : personalAi.noteTakingEnabled;

  const handleToggleMyAssistantIncluded = useCallback(
    (included: boolean) => {
      const nextNote = included ? myAssistantTakingNotes : false;
      setPersonalAi((prev) => ({ ...prev, included, noteTakingEnabled: nextNote }));
      broadcastLocalMediaState({
        personalAiActive: included,
        personalAiTakingNotes: nextNote,
      });
      if (assistantMemoryScope === 'shared') {
        setRoom((prev) => ({
          ...prev,
          sharedAi: { ...prev.sharedAi, included, noteTakingEnabled: nextNote },
        }));
        sendWs({
          type: 'ai:shared-config',
          included,
          noteTakingEnabled: nextNote,
        });
      }
    },
    [assistantMemoryScope, myAssistantTakingNotes, broadcastLocalMediaState, sendWs]
  );

  const handleToggleMyAssistantNotes = useCallback(
    (noteTakingEnabled: boolean) => {
      const nextIncluded = noteTakingEnabled ? true : myAssistantInRoom;
      setPersonalAi((prev) => ({ ...prev, included: nextIncluded, noteTakingEnabled }));
      broadcastLocalMediaState({
        personalAiActive: nextIncluded,
        personalAiTakingNotes: noteTakingEnabled,
      });
      if (assistantMemoryScope === 'shared') {
        setRoom((prev) => ({
          ...prev,
          sharedAi: { ...prev.sharedAi, included: nextIncluded, noteTakingEnabled },
        }));
        sendWs({
          type: 'ai:shared-config',
          included: nextIncluded,
          noteTakingEnabled,
        });
      }
    },
    [assistantMemoryScope, myAssistantInRoom, broadcastLocalMediaState, sendWs]
  );

  const handleChangeAssistantMemoryScope = useCallback(
    (scope: 'shared' | 'personal') => {
      setAssistantMemoryScope(scope);
      if (myAssistantInRoom) {
        const enableSharedSync = scope === 'shared';
        setRoom((prev) => ({
          ...prev,
          sharedAi: {
            ...prev.sharedAi,
            included: enableSharedSync,
            noteTakingEnabled: enableSharedSync && myAssistantTakingNotes,
          },
        }));
        sendWs({
          type: 'ai:shared-config',
          included: enableSharedSync,
          noteTakingEnabled: enableSharedSync && myAssistantTakingNotes,
        });
      }
    },
    [myAssistantInRoom, myAssistantTakingNotes, sendWs]
  );

  // Collaborative live screen annotation handlers (synced via WS)
  const handleAddAnnotation = useCallback(
    (stroke: CallAnnotationStroke) => {
      setRoom((prev) => ({
        ...prev,
        annotations: appendUniqueAnnotation(prev.annotations ?? [], stroke),
      }));
      sendWs({
        type: 'annotation:add',
        id: stroke.id,
        tool: stroke.tool,
        color: stroke.color,
        strokeWidth: stroke.strokeWidth,
        points: stroke.points,
      });
    },
    [sendWs]
  );

  const handleUndoAnnotation = useCallback(() => {
    setRoom((prev) => ({
      ...prev,
      annotations: undoLastAnnotationByAuthor(prev.annotations ?? [], currentDevSlot),
    }));
    sendWs({ type: 'annotation:undo' });
  }, [currentDevSlot, sendWs]);

  const handleClearAnnotations = useCallback(() => {
    setRoom((prev) => ({
      ...prev,
      annotations: [],
    }));
    sendWs({ type: 'annotation:clear' });
  }, [sendWs]);

  // Real-time collaborative meeting Diagram Board handlers (no screen share required!)
  const handleToggleSharedBoard = useCallback(
    (open: boolean) => {
      const nowIso = new Date().toISOString();
      setRoom((prev) => {
        const prevBoard = prev.sharedBoard ?? createEmptySharedBoardState();
        return {
          ...prev,
          sharedBoard: {
            ...prevBoard,
            open,
            version: prevBoard.version + 1,
            updatedByPeerId: myPeerId ?? 'local',
            updatedByName: myDisplayName,
            updatedAt: nowIso,
          },
        };
      });
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendWs({ type: 'board:open', open });
      }
      if (open) {
        onToast('Ortak Diyagram Tahtası açıldı — ekran paylaşımı olmadan birlikte çizebilirsiniz.');
      }
    },
    [myPeerId, myDisplayName, sendWs, onToast]
  );

  const handleSyncSharedBoard = useCallback(
    (patch: { diagramId?: number | null; title?: string; elements: CanvasElement[] }) => {
      const nowIso = new Date().toISOString();
      setRoom((prev) => {
        const prevBoard = prev.sharedBoard ?? createEmptySharedBoardState();
        return {
          ...prev,
          sharedBoard: {
            ...prevBoard,
            open: true,
            diagramId: patch.diagramId !== undefined ? patch.diagramId : prevBoard.diagramId,
            title: patch.title !== undefined && patch.title ? patch.title : prevBoard.title,
            elements: patch.elements,
            version: prevBoard.version + 1,
            updatedByPeerId: myPeerId ?? 'local',
            updatedByName: myDisplayName,
            updatedAt: nowIso,
          },
        };
      });
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendWs({
          type: 'board:sync',
          diagramId: patch.diagramId,
          title: patch.title,
          elements: patch.elements,
        });
      }
    },
    [myPeerId, myDisplayName, sendWs]
  );

  const handleSendBoardCursor = useCallback(
    (point: { x: number; y: number }) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendWs({ type: 'board:cursor', x: point.x, y: point.y });
      }
    },
    [sendWs]
  );

  const sharedBoardState = room.sharedBoard ?? createEmptySharedBoardState();
  const sharedBoardCursorList = useMemo(() => Object.values(boardCursors), [boardCursors]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const personalContextSummary = useMemo(() => {
    const mine = personalNotes
      .filter((n) => n.scope === 'personal' && n.authorDev === currentDevSlot)
      .slice(0, 4);
    if (mine.length === 0) return '';
    return mine.map((n) => `${n.title}: ${n.content.slice(0, 140)}`).join(' | ');
  }, [personalNotes, currentDevSlot]);

  // Trigger AI Note Generation (Shared or Personal — supports Audio Transcript + Live Shared Screen Vision!)
  const handleGenerateAiNote = useCallback(
    async (role: 'shared' | 'personal', silent = false) => {
      const combinedTranscript = buildCallTranscriptText(room.transcript, room.messages);
      const capturedFrame = aiScreenVisionEnabled ? captureActiveScreenFrame() : null;
      if (combinedTranscript.length < 8 && !capturedFrame) {
        if (!silent) {
          onToast('Not çıkarmak için ekran paylaşımı başlatın veya sohbet/döküme birkaç satır ekleyin.');
        }
        return;
      }

      setGeneratingNoteFor(role);
      try {
        const res = await callApiFetch('/api/call/ai-note', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            aiName: personalAi.name,
            transcript: combinedTranscript,
            screenFrameBase64: capturedFrame?.base64,
            screenFrameMimeType: capturedFrame?.mimeType,
            dev1Name: settings.dev1Name,
            dev2Name: settings.dev2Name,
            devKey: currentDevSlot,
            projectId: selectedProject?.id ?? null,
            projectTitle: selectedProject?.title,
            personalContext: role === 'personal' ? personalContextSummary : undefined,
          }),
        });
        const data = (await res.json()) as { note?: CallAiNoteItem; error?: string };
        if (!res.ok || !data.note) {
          if (!silent) onToast(data.error || 'Toplantı notu üretilemedi.');
          return;
        }
        if (role === 'personal') {
          setPrivateAiNotes((prev) => appendUniqueAiNote(prev, data.note!));
        } else {
          setRoom((prev) => ({
            ...prev,
            aiNotes: appendUniqueAiNote(prev.aiNotes, data.note!),
          }));
        }
        if (!silent) {
          setSideTab('notes');
          onToast(
            capturedFrame
              ? `${personalAi.name} ekranı görerek ${role === 'personal' ? 'kişisel katmana' : 'ortak proje hafızasına'} not çıkardı.`
              : role === 'personal'
                ? `${personalAi.name} kişisel katmanına toplantı notunu kaydetti.`
                : `${personalAi.name} ortak proje hafızasına toplantı notu ekledi.`
          );
        }
      } catch {
        if (!silent) onToast('Yapay zeka not servisine bağlanılamadı.');
      } finally {
        setGeneratingNoteFor(null);
      }
    },
    [
      room.transcript,
      room.messages,
      room.sharedAi.name,
      personalAi.name,
      aiScreenVisionEnabled,
      captureActiveScreenFrame,
      settings.dev1Name,
      settings.dev2Name,
      currentDevSlot,
      selectedProject,
      personalContextSummary,
      onToast,
    ]
  );

  // Instant or Periodic Real-Time Screen Vision Analysis by AI Assistant
  const handleAnalyzeScreenNow = useCallback(
    async (role: 'shared' | 'personal', isAutoWatch = false) => {
      const captured = captureActiveScreenFrame();
      if (!captured) {
        if (!isAutoWatch) {
          onToast('Önce ekran paylaşımını başlatın ki asistan ekranı görebilsin.');
        }
        return;
      }

      if (isAutoWatch && lastVisionFingerprintRef.current && captured.fingerprint.length > 0) {
        const prevFp = lastVisionFingerprintRef.current;
        if (prevFp.length === captured.fingerprint.length) {
          let totalDiff = 0;
          for (let i = 0; i < prevFp.length; i++) {
            totalDiff += Math.abs(prevFp[i] - captured.fingerprint[i]);
          }
          const avgDiff = totalDiff / prevFp.length;
          if (avgDiff < 7.5) {
            return; // Screen barely changed; skip redundant call
          }
        }
      }

      lastVisionFingerprintRef.current = captured.fingerprint;
      setAnalyzingScreen(true);
      try {
        const res = await callApiFetch('/api/call/ai-ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            aiName: personalAi.name,
            question: isAutoWatch
              ? 'Şu an paylaşılan ekranda değişen veya işaretlenen en önemli şeyi kısaca özetle.'
              : 'Şu an ekranda ne görüyorsun? İşaretli alanları, önemli verileri ve dikkat edilmesi gereken noktaları netçe analiz et.',
            transcript: buildCallTranscriptText(room.transcript, room.messages),
            screenFrameBase64: captured.base64,
            screenFrameMimeType: captured.mimeType,
            visionMode: isAutoWatch ? 'live_watch' : 'ask',
            dev1Name: settings.dev1Name,
            dev2Name: settings.dev2Name,
            devKey: currentDevSlot,
            projectTitle: selectedProject?.title,
            personalContext: role === 'personal' ? personalContextSummary : undefined,
          }),
        });
        const data = (await res.json()) as { message?: CallChatMessage; error?: string };
        if (!res.ok || !data.message) {
          if (!isAutoWatch) onToast(data.error || 'Ekran analizi yapılamadı.');
          return;
        }
        if (role === 'personal') {
          setPrivateAiMessages((prev) => appendUniqueMessage(prev, data.message!));
        } else {
          setRoom((prev) => ({
            ...prev,
            messages: appendUniqueMessage(prev.messages, data.message!),
          }));
        }
        if (!isAutoWatch) {
          setSideTab('chat');
        }
      } catch {
        if (!isAutoWatch) onToast('Canlı ekran analizine ulaşılamadı.');
      } finally {
        setAnalyzingScreen(false);
      }
    },
    [
      captureActiveScreenFrame,
      personalAi.name,
      room.sharedAi.name,
      room.transcript,
      room.messages,
      settings.dev1Name,
      settings.dev2Name,
      currentDevSlot,
      selectedProject,
      personalContextSummary,
      onToast,
    ]
  );

  // Automatic opt-in note capture when "Toplantı Notu Al" is checked and 3+ new entries arrive
  const totalUtteranceCount = room.transcript.length + room.messages.filter((m) => m.senderType === 'human').length;
  useEffect(() => {
    if (!inCall || generatingNoteFor) return;
    const sharedDelta = totalUtteranceCount - lastAutoSharedCountRef.current;
    if (shouldAutoCaptureAiNote(room.sharedAi, sharedDelta, 3)) {
      lastAutoSharedCountRef.current = totalUtteranceCount;
      void handleGenerateAiNote('shared', true);
      return;
    }
    const personalDelta = totalUtteranceCount - lastAutoPersonalCountRef.current;
    if (shouldAutoCaptureAiNote(personalAi, personalDelta, 3)) {
      lastAutoPersonalCountRef.current = totalUtteranceCount;
      void handleGenerateAiNote('personal', true);
    }
  }, [inCall, totalUtteranceCount, room.sharedAi, personalAi, generatingNoteFor, handleGenerateAiNote]);

  // Send room chat OR ask AI directly (automatically attaches live shared screen frame when AI Vision is on!)
  const handleSendChat = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const text = chatInput.trim();
      if (!text) return;
      setChatInput('');
      setSideTab('chat');

      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      if (chatTarget === 'room') {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          sendWs({ type: 'chat:send', id: msgId, text });
        } else {
          setRoom((prev) => ({
            ...prev,
            messages: appendUniqueMessage(prev.messages, {
              id: msgId,
              senderId: myPeerId ?? 'local',
              senderName: myDisplayName,
              senderType: 'human',
              visibility: 'room',
              text,
              createdAt: new Date().toISOString(),
            }),
          }));
        }
        return;
      }

      // Assistant-to-Assistant Dialogue (Atlas <-> Nova)
      if (chatTarget === 'ai_dialogue') {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          sendWs({
            type: 'chat:send',
            id: msgId,
            text: `[${myAssistantProfile.name} ↔ ${partnerAssistantProfile.name}] ${text}`,
          });
        } else {
          setRoom((prev) => ({
            ...prev,
            messages: appendUniqueMessage(prev.messages, {
              id: msgId,
              senderId: myPeerId ?? 'local',
              senderName: myDisplayName,
              senderType: 'human',
              visibility: 'room',
              text: `[${myAssistantProfile.name} ↔ ${partnerAssistantProfile.name}] ${text}`,
              createdAt: new Date().toISOString(),
            }),
          }));
        }

        const capturedFrame = aiScreenVisionEnabled ? captureActiveScreenFrame() : null;
        setAskingAi(true);
        try {
          const res = await callApiFetch('/api/call/ai-dialogue', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              topic: text,
              turns: 3,
              dev1Name: settings.dev1Name,
              dev2Name: settings.dev2Name,
              devKey: currentDevSlot,
              dev1Assistant: getAssistantProfile(settings, 'dev1'),
              dev2Assistant: getAssistantProfile(settings, 'dev2'),
              transcript: buildCallTranscriptText(room.transcript, room.messages),
              sharedContext: sharedContextSummary || undefined,
              screenFrameBase64: capturedFrame?.base64,
              screenFrameMimeType: capturedFrame?.mimeType,
              projectTitle: selectedProject?.title,
            }),
          });
          const data = (await res.json()) as { messages?: CallChatMessage[]; error?: string };
          if (!res.ok || !data.messages?.length) {
            onToast(data.error || 'Asistan diyaloğu oluşturulamadı.');
            return;
          }
          setRoom((prev) => ({
            ...prev,
            messages: data.messages!.reduce((acc, m) => appendUniqueMessage(acc, m), prev.messages),
          }));
          if (autoSpeakAi) {
            enqueueSpeakMessages(data.messages);
          }
        } catch {
          onToast('Asistanlar arası iletişime ulaşılamadı.');
        } finally {
          setAskingAi(false);
        }
        return;
      }

      const isPartnerTarget = chatTarget === 'ai_partner';
      const role = chatTarget === 'ai_personal' ? 'personal' : 'shared';
      const targetSlot: DevKey = isPartnerTarget ? partnerDevSlot : currentDevSlot;
      const targetProfile = isPartnerTarget ? partnerAssistantProfile : myAssistantProfile;

      if (role === 'shared') {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          sendWs({ type: 'chat:send', id: msgId, text: `@${targetProfile.name} ${text}` });
        } else {
          setRoom((prev) => ({
            ...prev,
            messages: appendUniqueMessage(prev.messages, {
              id: msgId,
              senderId: myPeerId ?? 'local',
              senderName: myDisplayName,
              senderType: 'human',
              visibility: 'room',
              text: `@${targetProfile.name} ${text}`,
              createdAt: new Date().toISOString(),
            }),
          }));
        }
      } else {
        setPrivateAiMessages((prev) =>
          appendUniqueMessage(prev, {
            id: msgId,
            senderId: myPeerId ?? 'local',
            senderName: myDisplayName,
            senderType: 'human',
            visibility: 'private',
            ownerDevKey: currentDevSlot,
            text,
            createdAt: new Date().toISOString(),
          })
        );
      }

      const capturedFrame = aiScreenVisionEnabled ? captureActiveScreenFrame() : null;
      setAskingAi(true);
      try {
        const res = await callApiFetch('/api/call/ai-ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            aiName: targetProfile.name,
            question: text,
            transcript: buildCallTranscriptText(room.transcript, room.messages),
            screenFrameBase64: capturedFrame?.base64,
            screenFrameMimeType: capturedFrame?.mimeType,
            visionMode: 'ask',
            dev1Name: settings.dev1Name,
            dev2Name: settings.dev2Name,
            devKey: currentDevSlot,
            targetAssistantSlot: targetSlot,
            speakerName: myDisplayName,
            assistantProfile: targetProfile,
            sharedContext: sharedContextSummary || undefined,
            projectTitle: selectedProject?.title,
            personalContext: role === 'personal' ? personalContextSummary : undefined,
          }),
        });
        const data = (await res.json()) as { message?: CallChatMessage; error?: string };
        if (!res.ok || !data.message) {
          onToast(data.error || 'Asistan yanıt veremedi.');
          return;
        }
        if (role === 'personal') {
          setPrivateAiMessages((prev) => appendUniqueMessage(prev, data.message!));
        } else {
          setRoom((prev) => ({
            ...prev,
            messages: appendUniqueMessage(prev.messages, data.message!),
          }));
        }
        if (autoSpeakAi) {
          enqueueSpeakMessages([data.message]);
        }
      } catch {
        onToast('Asistana ulaşırken bir hata oluştu.');
      } finally {
        setAskingAi(false);
      }
    },
    [
      chatInput,
      chatTarget,
      sendWs,
      myPeerId,
      myDisplayName,
      currentDevSlot,
      partnerDevSlot,
      myAssistantProfile,
      partnerAssistantProfile,
      settings,
      sharedContextSummary,
      room.transcript,
      room.messages,
      aiScreenVisionEnabled,
      captureActiveScreenFrame,
      selectedProject,
      personalContextSummary,
      autoSpeakAi,
      enqueueSpeakMessages,
      onToast,
    ]
  );

  // Hands-free voice wake-word handler: calling "Atlas", "Nova", or both triggers spoken AI responses
  useEffect(() => {
    handleWakeCommandRef.current = (spokenText: string) => {
      if (askingAi) return;
      const match = detectAssistantWakeCall(
        spokenText,
        myAssistantProfile.name,
        partnerAssistantProfile.name
      );
      if (!match) return;

      lastWakeTriggerAtRef.current = Date.now();
      const targetName =
        match.target === 'ai_dialogue'
          ? `${myAssistantProfile.name} ↔ ${partnerAssistantProfile.name}`
          : match.target === 'ai_partner'
            ? partnerAssistantProfile.name
            : myAssistantProfile.name;

      setWakeStatusLabel(`${targetName} yanıtlıyor...`);
      onToast(`${targetName} sesli olarak çağrıldı.`);
      setAskingAi(true);

      const capturedFrame = aiScreenVisionEnabled ? captureActiveScreenFrame() : null;

      void (async () => {
        try {
          if (match.target === 'ai_dialogue') {
            const res = await callApiFetch('/api/call/ai-dialogue', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                topic: match.query,
                turns: 2,
                dev1Name: settings.dev1Name,
                dev2Name: settings.dev2Name,
                devKey: currentDevSlot,
                dev1Assistant: getAssistantProfile(settings, 'dev1'),
                dev2Assistant: getAssistantProfile(settings, 'dev2'),
                transcript: buildCallTranscriptText(room.transcript, room.messages),
                sharedContext: sharedContextSummary || undefined,
                screenFrameBase64: capturedFrame?.base64,
                screenFrameMimeType: capturedFrame?.mimeType,
                projectTitle: selectedProject?.title,
              }),
            });
            const data = (await res.json()) as { messages?: CallChatMessage[]; error?: string };
            if (res.ok && data.messages?.length) {
              setRoom((prev) => ({
                ...prev,
                messages: data.messages!.reduce((acc, m) => appendUniqueMessage(acc, m), prev.messages),
              }));
              enqueueSpeakMessages(data.messages);
            } else if (data.error) {
              onToast(data.error);
            }
          } else {
            const isPartner = match.target === 'ai_partner';
            const targetSlot: DevKey = isPartner ? partnerDevSlot : currentDevSlot;
            const targetProfile = isPartner ? partnerAssistantProfile : myAssistantProfile;
            const res = await callApiFetch('/api/call/ai-ask', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                role: 'shared',
                aiName: targetProfile.name,
                question: match.query,
                transcript: buildCallTranscriptText(room.transcript, room.messages),
                screenFrameBase64: capturedFrame?.base64,
                screenFrameMimeType: capturedFrame?.mimeType,
                visionMode: 'ask',
                dev1Name: settings.dev1Name,
                dev2Name: settings.dev2Name,
                devKey: currentDevSlot,
                targetAssistantSlot: targetSlot,
                speakerName: myDisplayName,
                assistantProfile: targetProfile,
                sharedContext: sharedContextSummary || undefined,
                projectTitle: selectedProject?.title,
              }),
            });
            const data = (await res.json()) as { message?: CallChatMessage; error?: string };
            if (res.ok && data.message) {
              setRoom((prev) => ({
                ...prev,
                messages: appendUniqueMessage(prev.messages, data.message!),
              }));
              enqueueSpeakMessages([data.message]);
            } else if (data.error) {
              onToast(data.error);
            }
          }
        } catch {
          onToast('Sesli asistan yanıtı alınamadı.');
        } finally {
          setAskingAi(false);
          setWakeStatusLabel('');
        }
      })();
    };
  }, [
    askingAi,
    myAssistantProfile,
    partnerAssistantProfile,
    aiScreenVisionEnabled,
    captureActiveScreenFrame,
    settings,
    currentDevSlot,
    partnerDevSlot,
    myDisplayName,
    room.transcript,
    room.messages,
    sharedContextSummary,
    selectedProject,
    enqueueSpeakMessages,
    onToast,
  ]);

  // Manual transcript line entry (works even without microphone!)
  const handleAddManualTranscript = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const text = manualTranscriptInput.trim();
      if (!text) return;
      setManualTranscriptInput('');
      const entryId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendWs({ type: 'transcript:add', id: entryId, text });
      } else {
        setRoom((prev) => ({
          ...prev,
          transcript: [
            ...prev.transcript,
            {
              id: entryId,
              speakerDevKey: currentDevSlot,
              speakerName: myDisplayName,
              text,
              createdAt: new Date().toISOString(),
            },
          ],
        }));
      }
    },
    [manualTranscriptInput, sendWs, currentDevSlot, myDisplayName]
  );

  // Save AI note to Nexus workspace (Shared Desk or Personal Notes)
  const handleSaveAiNoteToWorkspace = useCallback(
    async (note: CallAiNoteItem, scope: 'shared' | 'personal') => {
      const markdown = formatCallNoteAsMarkdown(note, settings.dev1Name, settings.dev2Name);
      await onSaveNote({
        projectId: scope === 'shared' ? selectedProjectId : null,
        stageId: null,
        authorDev: currentDevSlot,
        scope: scope === 'shared' ? (selectedProjectId ? 'project' : 'shared') : 'personal',
        title: note.title,
        content: markdown,
        pinned: scope === 'shared',
      });
      setSavedNoteIds((prev) => ({ ...prev, [`${note.id}_${scope}`]: true }));
      onToast(
        scope === 'shared'
          ? 'Toplantı notu Nexus Ortak Masaya kaydedildi.'
          : 'Toplantı notu kişisel defterinize kaydedildi.'
      );
    },
    [onSaveNote, settings.dev1Name, settings.dev2Name, selectedProjectId, currentDevSlot, onToast]
  );

  const handleSaveActionsAsReminders = useCallback(
    async (note: CallAiNoteItem) => {
      for (const action of note.actions) {
        await onAddReminder({
          projectId: selectedProjectId,
          stageId: null,
          assignee: action.assignee,
          visibility: note.privacyScope === 'private' ? 'personal' : 'shared',
          title: action.title,
          dueDate: action.dueDate,
          completed: false,
        });
      }
      setSavedActionNoteIds((prev) => ({ ...prev, [note.id]: true }));
      onToast(`${note.actions.length} aksiyon hatırlatıcı olarak eklendi.`);
    },
    [onAddReminder, selectedProjectId, onToast]
  );

  // Derived visual feeds for Stage
  const remoteParticipants = useMemo(
    () => room.participants.filter((p) => p.peerId !== myPeerId),
    [room.participants, myPeerId]
  );

  const activeScreenShare = useMemo<{
    ownerName: string;
    isLocal: boolean;
    stream: MediaStream;
  } | null>(() => {
    if (screenOn && localScreenStream) {
      return { ownerName: `${myDisplayName} (Senin Ekranın)`, isLocal: true, stream: localScreenStream };
    }
    for (const p of remoteParticipants) {
      if (!p.screenOn) continue;
      const streams = remoteMediaMap[p.peerId]?.streams ?? [];
      const hasLiveVideo = (s: MediaStream) =>
        s.getVideoTracks().some((t) => t.readyState === 'live');
      const matched =
        streams.find((s) => p.screenStreamId && s.id === p.screenStreamId && hasLiveVideo(s)) ||
        streams.find((s) => s.id !== p.cameraStreamId && hasLiveVideo(s)) ||
        streams.find((s) => hasLiveVideo(s));
      if (matched) {
        return { ownerName: `${p.displayName} — Ekran Paylaşımı`, isLocal: false, stream: matched };
      }
    }
    return null;
  }, [screenOn, localScreenStream, myDisplayName, remoteParticipants, remoteMediaMap]);

  // Combined visible chat (room messages + current user's private AI Q&A)
  const visibleChatMessages = useMemo(() => {
    return [...room.messages, ...privateAiMessages].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt)
    );
  }, [room.messages, privateAiMessages]);

  // Combined visible AI notes (shared room notes + current user's private AI notes)
  const visibleAiNotes = useMemo(() => {
    return [...privateAiNotes, ...room.aiNotes].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }, [privateAiNotes, room.aiNotes]);

  const allRemoteAudioStreams = useMemo(() => {
    const list: Array<{ id: string; stream: MediaStream }> = [];
    for (const [peerId, media] of Object.entries(remoteMediaMap)) {
      for (const s of media.streams) {
        if (s.getAudioTracks().length > 0) {
          list.push({ id: `${peerId}_${s.id}`, stream: s });
        }
      }
    }
    return list;
  }, [remoteMediaMap]);

  const activeAiCount = (myAssistantInRoom ? 1 : 0) + (remoteParticipants.some((p) => p.personalAiActive) ? 1 : 0);
  const preferredAiRole: 'shared' | 'personal' = assistantMemoryScope;

  const openWrapUpWithLiveData = useCallback(
    (autoRun = false) => {
      const compiled = buildFullMeetingWrapUpTranscript(room.transcript, room.messages, visibleAiNotes);
      const proj = projects.find((p) => p.id === selectedProjectId);
      onOpenMeetingExtraction(selectedProjectId, {
        title: proj ? `${proj.title} · Canlı Toplantı Özeti` : 'Canlı Toplantı Özeti',
        transcript: compiled,
        autoRun,
      });
    },
    [room.transcript, room.messages, visibleAiNotes, projects, selectedProjectId, onOpenMeetingExtraction]
  );

  // Real-time continuous visual screen watcher (runs every 12s when enabled & screen changes)
  useEffect(() => {
    if (!aiLiveWatchEnabled || !aiScreenVisionEnabled || !activeScreenShare || activeAiCount === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      if (!askingAi && !analyzingScreen) {
        void handleAnalyzeScreenNow(preferredAiRole, true);
      }
    }, 12000);
    return () => window.clearInterval(timer);
  }, [
    aiLiveWatchEnabled,
    aiScreenVisionEnabled,
    activeScreenShare,
    activeAiCount,
    askingAi,
    analyzingScreen,
    preferredAiRole,
    handleAnalyzeScreenNow,
  ]);

  // Auto-scroll chat feed when new messages arrive while viewing chat tab
  useEffect(() => {
    if (sideTab === 'chat' && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [sideTab, visibleChatMessages.length]);

  // Primary remote peer for the right top-right camera box
  const primaryRemotePeer = remoteParticipants[0] ?? null;
  const primaryRemoteCamStream = useMemo(() => {
    if (!primaryRemotePeer) return null;
    const peerStreams = remoteMediaMap[primaryRemotePeer.peerId]?.streams ?? [];
    return (
      peerStreams.find((s) => primaryRemotePeer.cameraStreamId && s.id === primaryRemotePeer.cameraStreamId) ||
      peerStreams.find((s) => s.id !== primaryRemotePeer.screenStreamId && s.getVideoTracks().length > 0) ||
      null
    );
  }, [primaryRemotePeer, remoteMediaMap]);

  const dev1AvatarSrc = settings.dev1AvatarUrl || AVATAR_DEV1;
  const dev2AvatarSrc = settings.dev2AvatarUrl || AVATAR_DEV2;

  // Resolve pinned spotlight camera if no active screen share
  const pinnedCameraSpotlight = useMemo<{
    id: string;
    name: string;
    avatar: string;
    stream: MediaStream | null;
    camActive: boolean;
    mirror: boolean;
  } | null>(() => {
    if (!spotlightPeerId) return null;
    if (spotlightPeerId === 'local') {
      return {
        id: 'local',
        name: `${myDisplayName} (Sen)`,
        avatar: currentDevSlot === 'dev2' ? dev2AvatarSrc : dev1AvatarSrc,
        stream: localCamStream,
        camActive: camOn && Boolean(localCamStream),
        mirror: mirrorCam,
      };
    }
    const peer = remoteParticipants.find((p) => p.peerId === spotlightPeerId);
    if (!peer) return null;
    const peerStreams = remoteMediaMap[peer.peerId]?.streams ?? [];
    const camStream =
      peerStreams.find((s) => peer.cameraStreamId && s.id === peer.cameraStreamId) ||
      peerStreams.find((s) => s.id !== peer.screenStreamId && s.getVideoTracks().length > 0) ||
      null;
    return {
      id: peer.peerId,
      name: peer.displayName,
      avatar: peer.devKey === 'dev2' ? dev2AvatarSrc : dev1AvatarSrc,
      stream: camStream,
      camActive: peer.camOn && Boolean(camStream),
      mirror: false,
    };
  }, [
    spotlightPeerId,
    myDisplayName,
    currentDevSlot,
    dev1AvatarSrc,
    dev2AvatarSrc,
    localCamStream,
    camOn,
    mirrorCam,
    remoteParticipants,
    remoteMediaMap,
  ]);

  const waitingTeammateName = currentDevSlot === 'dev1' ? settings.dev2Name : settings.dev1Name;
  const waitingTeammateAvatar = currentDevSlot === 'dev1' ? dev2AvatarSrc : dev1AvatarSrc;

  return (
    <div className="space-y-3">
      {/* Hidden remote audio sinks so remote voices play cleanly regardless of video layout */}
      {allRemoteAudioStreams.map((item) => (
        <AudioSink key={item.id} stream={item.stream} />
      ))}

      {/* TOP STUDIO HEADER BAR */}
      <section className="rounded-[15px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="h-9 w-9 rounded-[11px] bg-[#141928] text-white flex items-center justify-center shrink-0 relative">
            <Video className="h-4.5 w-4.5 text-[#ff7a45]" aria-hidden="true" />
            {inCall && (
              <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--surface)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-head font-bold text-[15.5px] sm:text-[17px] text-[var(--ink)] tracking-tight leading-tight">
                Nexus Canlı Toplantı Odası
              </h1>
              <span className="text-[11.5px] font-medium text-[var(--muted)] tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className={`h-2 w-2 rounded-full ${
                    inCall ? 'bg-emerald-500' : room.participants.length > 0 ? 'bg-amber-500' : 'bg-[var(--muted)]/50'
                  }`}
                />
                {inCall
                  ? `Canlı Toplantı · ${formatCallDuration(elapsedSec)}`
                  : room.participants.length > 0
                    ? `${room.participants.length} kişi toplantıda`
                    : 'Toplantı Hazır'}
              </span>
            </div>
            <p className="text-[11.5px] text-[var(--muted)] truncate">
              Kamera, mikrofon, ekran paylaşımı · Ekranı canlı gören ve not alan yapay zeka asistanları
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto shrink-0">
          {/* App Chrome Toggles (Left Sidebar / Top Bar / Full Clean Screen) */}
          {(onToggleSidebar || onToggleHeader || onToggleCleanChrome) && (
            <div
              className="hidden sm:inline-flex items-center rounded-[10px] border border-[var(--line)] bg-[var(--bg)] p-0.5 shrink-0"
              role="group"
              aria-label="Ekran görünüm kontrolleri"
            >
              {onToggleSidebar && (
                <button
                  type="button"
                  onClick={onToggleSidebar}
                  aria-pressed={!sidebarCollapsed}
                  aria-label={sidebarCollapsed ? 'Sol menüyü göster' : 'Sol menüyü gizle'}
                  title={sidebarCollapsed ? 'Sol menüyü göster (⌘\\)' : 'Sol menüyü gizle (⌘\\)'}
                  className={`hidden lg:inline-flex items-center justify-center h-8 w-8 rounded-[8px] transition-colors ${
                    sidebarCollapsed
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {sidebarCollapsed ? (
                    <PanelLeftOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
              {onToggleHeader && (
                <button
                  type="button"
                  onClick={onToggleHeader}
                  aria-pressed={!headerCollapsed}
                  aria-label={headerCollapsed ? 'Üst çubuğu göster' : 'Üst çubuğu gizle'}
                  title={headerCollapsed ? 'Üst çubuğu göster' : 'Üst çubuğu gizle'}
                  className={`inline-flex items-center justify-center h-8 w-8 rounded-[8px] transition-colors ${
                    headerCollapsed
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {headerCollapsed ? (
                    <PanelTopOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <PanelTopClose className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
              {onToggleCleanChrome && (
                <button
                  type="button"
                  onClick={onToggleCleanChrome}
                  aria-pressed={sidebarCollapsed && headerCollapsed}
                  aria-label={
                    sidebarCollapsed && headerCollapsed
                      ? 'Menüleri geri getir'
                      : 'Geniş odak ekranı (menüleri gizle)'
                  }
                  title={
                    sidebarCollapsed && headerCollapsed
                      ? 'Menüleri geri getir (Shift+F)'
                      : 'Geniş odak ekranı (Shift+F)'
                  }
                  className={`inline-flex items-center gap-1 h-8 px-2 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    sidebarCollapsed && headerCollapsed
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {sidebarCollapsed && headerCollapsed ? (
                    <>
                      <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden xl:inline">Menüler</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden xl:inline">Geniş</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          <select
            aria-label="Bağlı proje seçimi"
            value={selectedProjectId ?? ''}
            onChange={(e) => setSelectedProjectId(e.target.value ? Number(e.target.value) : null)}
            className="h-9 min-w-0 flex-1 sm:flex-none sm:w-[164px] rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)]"
          >
            <option value="">Ortak Masa (Genel)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          {onStartDirectCall && !inCall && (
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onStartDirectCall('audio')}
                title={`Sesli Ara${partnerOnline ? ' (çevrimiçi)' : ''}`}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:border-emerald-500 hover:text-emerald-600 text-[var(--ink-2)] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Phone className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                <span className="hidden lg:inline">Sesli Ara</span>
              </button>
              <button
                type="button"
                onClick={() => onStartDirectCall('video')}
                title={`Görüntülü Ara${partnerOnline ? ' (çevrimiçi)' : ''}`}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-[var(--ink-2)] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Video className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span className="hidden lg:inline">Görüntülü Ara</span>
              </button>
            </div>
          )}

          {!inCall ? (
            <button
              type="button"
              onClick={() => void connectAndJoinRoom(false)}
              disabled={wsStatus === 'connecting'}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {wsStatus === 'connecting'
                  ? 'Başlatılıyor...'
                  : room.participants.length > 0
                    ? 'Toplantıya Katıl'
                    : 'Toplantıyı Başlat'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleLeaveRoom}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{room.participants.length > 1 ? 'Toplantıdan Ayrıl' : 'Toplantıyı Bitir'}</span>
            </button>
          )}
        </div>
      </section>

      {wsStatus === 'reconnecting' && (
        <div
          role="status"
          className="rounded-[12px] border border-amber-500/40 bg-amber-500/12 px-4 py-2 text-xs font-medium text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3"
        >
          <span className="inline-flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
            <span>Bağlantı koptu — otomatik olarak yeniden bağlanılıyor...</span>
          </span>
          <button
            type="button"
            onClick={() => {
              reconnectAttemptRef.current = 0;
              void connectAndJoinRoom(true);
            }}
            className="rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[11px] font-semibold transition-colors shrink-0"
          >
            Şimdi Bağlan
          </button>
        </div>
      )}

      {mediaError && (
        <div
          role="alert"
          className="rounded-[12px] border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3"
        >
          <span>{mediaError}</span>
          <button type="button" onClick={() => setMediaError('')} className="underline shrink-0">
            Kapat
          </button>
        </div>
      )}

      {/* UNIFIED FULL-VIEWPORT STUDIO SPLIT:
          Left = Large Screen-Share / Main Spotlight Canvas + Bottom 4-Button Media Dock
          Right = Top 2-Up Camera Boxes + Middle 4-Tab Panel + Always-Pinned Bottom Chat/AI Composer */}
      <div
        className={`rounded-[18px] border border-[var(--line)] bg-[var(--surface)] overflow-hidden flex flex-col lg:flex-row lg:min-h-[540px] ${
          headerCollapsed ? 'lg:h-[calc(100vh-88px)]' : 'lg:h-[calc(100vh-148px)]'
        }`}
      >
        {/* LEFT COLUMN: LARGE MAIN STAGE + BOTTOM CONTROL DOCK */}
        <div
          ref={spotlightStageRef}
          className="flex-1 min-w-0 flex flex-col bg-[#0f1320] text-white"
        >
          {/* Main Stage Top Micro-Bar */}
          <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 text-[11.5px] text-slate-300 shrink-0">
            <div className="flex items-center gap-2 min-w-0 truncate">
              <Monitor className="h-3.5 w-3.5 text-[#ff7a45] shrink-0" aria-hidden="true" />
              <span className="font-semibold text-white truncate">
                {sharedBoardState.open
                  ? `Ortak Diyagram Tahtası · ${sharedBoardState.title}`
                  : activeScreenShare
                    ? activeScreenShare.ownerName
                    : pinnedCameraSpotlight
                      ? `Sabitlenen Kamera · ${pinnedCameraSpotlight.name}`
                      : 'Ana Sunum & Ekran Paylaşım Sahnesi'}
              </span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="text-slate-400 tabular-nums whitespace-nowrap">
                {inCall ? room.participants.length : 1} kişi
                {activeAiCount > 0 ? ` + ${activeAiCount} AI` : ''}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {pinnedCameraSpotlight && !activeScreenShare && !sharedBoardState.open && (
                <button
                  type="button"
                  onClick={() => setSpotlightPeerId(null)}
                  className="rounded-md bg-white/10 hover:bg-white/15 px-2 py-1 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap"
                >
                  Sabitlemeyi Kaldır
                </button>
              )}
              <button
                type="button"
                onClick={() => handleToggleSharedBoard(!sharedBoardState.open)}
                aria-pressed={sharedBoardState.open}
                title="Ekran paylaşımı olmadan eş zamanlı diyagram tahtasını aç/kapat"
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  sharedBoardState.open
                    ? 'bg-[#0F62FE] text-white'
                    : 'bg-white/10 text-slate-200 hover:bg-white/15'
                }`}
              >
                <PenTool className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {sharedBoardState.open ? 'Tahtayı Kapat' : 'Diyagram Tahtası'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !wakeWordEnabled;
                  setWakeWordEnabled(next);
                  if (next && !liveCaptionsOn && micOn) {
                    handleToggleLiveCaptions();
                  }
                  onToast(
                    next
                      ? `Sesli hitap açık: "${myAssistantProfile.name}" veya "${partnerAssistantProfile.name}" diyebilirsiniz.`
                      : 'Sesli hitap (wake-word) kapatıldı.'
                  );
                }}
                title={`Adını söyleyerek asistanı çağır (${myAssistantProfile.name} / ${partnerAssistantProfile.name})`}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  wakeWordEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                    : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                <Bot className="h-3 w-3" aria-hidden="true" />
                <span className="hidden md:inline">
                  {wakeStatusLabel || (wakeWordEnabled ? `${myAssistantProfile.name} / ${partnerAssistantProfile.name}` : 'Sesli Hitap')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => openWrapUpWithLiveData(false)}
                className="inline-flex items-center gap-1 rounded-md bg-white/10 hover:bg-white/15 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap"
              >
                <Wand2 className="h-3 w-3 text-[#ff7a45]" aria-hidden="true" />
                <span className="hidden sm:inline">Akıllı Çıkarım</span>
              </button>
              {(activeScreenShare || pinnedCameraSpotlight || sharedBoardState.open) && (
                <button
                  type="button"
                  onClick={() => spotlightStageRef.current?.requestFullscreen?.().catch(() => {})}
                  className="inline-flex items-center gap-1 rounded-md bg-white/10 hover:bg-white/15 px-2 py-1 text-[11px] text-slate-200 transition-colors"
                  aria-label="Tam ekran"
                >
                  <Maximize2 className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
              <span
                className={`hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono whitespace-nowrap ${
                  wsStatus === 'connected'
                    ? 'text-emerald-400'
                    : wsStatus === 'reconnecting'
                      ? 'text-amber-300'
                      : 'text-slate-400'
                }`}
              >
                {wsStatus === 'reconnecting' && <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />}
                <span>
                  {wsStatus === 'connected'
                    ? 'P2P · Bağlı'
                    : wsStatus === 'reconnecting'
                      ? 'Yeniden bağlanıyor...'
                      : wsStatus === 'connecting'
                        ? 'Bağlanıyor...'
                        : 'Hazırlık'}
                </span>
              </span>
            </div>
          </div>

          {/* ONE-CLICK POST-MEETING WRAP-UP BANNER */}
          {!inCall && lastEndedMeeting && (
            <div className="px-4 py-2.5 bg-emerald-950/75 border-b border-emerald-400/25 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-100 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Toplantı tamamlandı ({lastEndedMeeting.entryCount} kayıt yakalandı). Tek tıkla özet, karar ve görevleri projeye aktarabilirsiniz.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const snap = lastEndedMeeting;
                    setLastEndedMeeting(null);
                    onOpenMeetingExtraction(snap.projectId, {
                      title: snap.title,
                      transcript: snap.transcript,
                      autoRun: true,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff7a45] hover:opacity-90 px-3 py-1.5 text-[11.5px] font-semibold text-white whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tek Tıkla Özet &amp; Görev Çıkar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLastEndedMeeting(null)}
                  aria-label="Kapat"
                  className="h-7 w-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* HUGE MAIN CANVAS AREA */}
          <div className="flex-1 min-h-[290px] lg:min-h-0 relative flex flex-col items-center justify-center overflow-hidden bg-[#0b0f1b]">
            {sharedBoardState.open ? (
              <MeetingCollabBoard
                board={sharedBoardState}
                cursors={sharedBoardCursorList}
                diagrams={diagrams}
                selectedProjectId={selectedProjectId}
                myPeerId={myPeerId}
                onSyncBoard={handleSyncSharedBoard}
                onCursorMove={handleSendBoardCursor}
                onSaveExisting={async (id, patch) => {
                  if (onSaveDiagram) {
                    await onSaveDiagram(id, patch);
                  }
                }}
                onSaveAsNew={async (title, projectId, elements, viewState) => {
                  if (!onCreateDiagramWithElements) return null;
                  return await onCreateDiagramWithElements(title, projectId, elements, viewState);
                }}
                onClose={() => handleToggleSharedBoard(false)}
                onToast={onToast}
              />
            ) : activeScreenShare ? (
              <div className="absolute inset-0 bg-[#05070e] flex items-center justify-center">
                <VideoSurface
                  key={activeScreenShare.stream.id}
                  stream={activeScreenShare.stream}
                  muted={activeScreenShare.isLocal}
                  fit={screenFit}
                  className="max-w-full max-h-full"
                  videoElRef={activeScreenVideoRef}
                />
                {/* Synchronized Collaborative Screen Annotation Layer (also visible to Gemini Vision!) */}
                <ScreenAnnotationOverlay
                  annotations={room.annotations ?? []}
                  active={annotateMode}
                  authorDevKey={currentDevSlot}
                  authorName={myDisplayName}
                  onToggleActive={() => setAnnotateMode((prev) => !prev)}
                  onAddStroke={handleAddAnnotation}
                  onUndo={handleUndoAnnotation}
                  onClear={handleClearAnnotations}
                />
                {/* Top-left live screen indicator */}
                <div className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-lg bg-black/75 backdrop-blur-sm border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-white">
                  <Monitor className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  <span>{activeScreenShare.ownerName}</span>
                </div>
                {/* Top-right in-stage screen controls */}
                <div className="absolute top-3 right-3 z-20 inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAnnotateMode((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-lg backdrop-blur-sm border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      annotateMode
                        ? 'bg-[#ff7a45] border-[#ff7a45] text-white'
                        : 'bg-black/75 hover:bg-black/90 border-white/15 text-slate-100'
                    }`}
                  >
                    <PenTool className="h-3 w-3" aria-hidden="true" />
                    <span>{annotateMode ? 'Çizim Açık' : 'Çiz / İşaretle'}</span>
                    {(room.annotations?.length ?? 0) > 0 && (
                      <span className="font-mono text-[10px] opacity-90">({room.annotations?.length})</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreenFit((prev) => (prev === 'contain' ? 'cover' : 'contain'))}
                    className="rounded-lg bg-black/75 hover:bg-black/90 backdrop-blur-sm border border-white/15 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors"
                  >
                    {screenFit === 'contain' ? 'Tam Doldur' : 'Ekrana Sığdır'}
                  </button>
                  {activeScreenShare.isLocal && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleReplaceScreen()}
                        className="rounded-lg bg-black/75 hover:bg-black/90 backdrop-blur-sm border border-white/15 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors"
                      >
                        Ekranı Değiştir
                      </button>
                      <button
                        type="button"
                        onClick={stopScreen}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600/90 hover:bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors"
                      >
                        <MonitorOff className="h-3 w-3" aria-hidden="true" />
                        <span>Durdur</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : pinnedCameraSpotlight ? (
              <div className="absolute inset-0 bg-[#121728]">
                {pinnedCameraSpotlight.camActive && pinnedCameraSpotlight.stream ? (
                  <VideoSurface
                    key={pinnedCameraSpotlight.stream.id}
                    stream={pinnedCameraSpotlight.stream}
                    muted
                    mirror={pinnedCameraSpotlight.mirror}
                    fit="contain"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6">
                    <img
                      src={pinnedCameraSpotlight.avatar}
                      alt={pinnedCameraSpotlight.name}
                      referrerPolicy="no-referrer"
                      className="h-24 w-24 rounded-full object-cover border-2 border-white/20 shadow-lg"
                    />
                    <div className="text-center">
                      <div className="text-base font-semibold text-white">{pinnedCameraSpotlight.name}</div>
                      <div className="text-xs text-slate-400 mt-0.5">Kamera kapalı</div>
                    </div>
                  </div>
                )}
              </div>
            ) : callMode === 'audio' && inCall ? (
              /* Focused Audio-Only Voice Call Stage */
              <div
                className="w-full h-full flex flex-col items-center justify-center p-6 text-center relative gap-6"
                style={{
                  backgroundImage:
                    'radial-gradient(rgba(16,185,129,0.12) 1px, transparent 1px)',
                  backgroundSize: '26px 26px',
                }}
              >
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sesli Görüşme</span>
                  </div>
                  <div className="font-mono text-2xl font-bold text-white tabular-nums">
                    {formatCallDuration(elapsedSec)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-8">
                  <div className="flex flex-col items-center gap-2">
                    <div
                      className={`relative rounded-full p-1 transition-all ${
                        localMicLevel > 0.14 ? 'ring-4 ring-emerald-400/50 scale-105' : 'ring-1 ring-white/15'
                      }`}
                    >
                      <img
                        src={currentDevSlot === 'dev2' ? settings.dev2AvatarUrl || AVATAR_DEV2 : settings.dev1AvatarUrl || AVATAR_DEV1}
                        alt={myDisplayName}
                        referrerPolicy="no-referrer"
                        className="h-20 w-20 sm:h-24 sm:w-24 rounded-full object-cover"
                      />
                    </div>
                    <div className="text-xs font-semibold text-white">{myDisplayName} (Sen)</div>
                    <div className="text-[11px] text-slate-400">{micOn ? 'Mikrofon açık' : 'Sessiz'}</div>
                  </div>

                  {room.participants
                    .filter((p) => p.peerId !== myPeerId)
                    .map((p) => (
                      <div key={p.peerId} className="flex flex-col items-center gap-2">
                        <div className="relative rounded-full p-1 ring-2 ring-emerald-400/40">
                          <img
                            src={p.devKey === 'dev2' ? settings.dev2AvatarUrl || AVATAR_DEV2 : settings.dev1AvatarUrl || AVATAR_DEV1}
                            alt={p.displayName}
                            referrerPolicy="no-referrer"
                            className="h-20 w-20 sm:h-24 sm:w-24 rounded-full object-cover"
                          />
                        </div>
                        <div className="text-xs font-semibold text-white">{p.displayName}</div>
                        <div className="text-[11px] text-slate-400">{p.micOn ? 'Konuşuyor / Açık' : 'Sessiz'}</div>
                      </div>
                    ))}

                  <div className="flex flex-col items-center gap-2">
                    <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-full bg-white/[0.06] border border-[#ff7a45]/40 flex items-center justify-center">
                      <Bot className="h-7 w-7 text-[#ff7a45]" aria-hidden="true" />
                    </div>
                    <div className="text-xs font-semibold text-white">
                      {myAssistantProfile.name} &amp; {partnerAssistantProfile.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {wakeWordEnabled ? 'Adını söyleyerek seslen' : 'Sesli hitap kapalı'}
                    </div>
                  </div>
                </div>

                <p className="max-w-md text-[11.5px] text-slate-300 bg-white/[0.06] border border-white/10 rounded-xl px-3.5 py-2 leading-relaxed">
                  Konuşurken <strong>“{myAssistantProfile.name}, …”</strong> veya <strong>“{partnerAssistantProfile.name}, …”</strong> diyerek asistanlardan sesli yanıt alabilirsiniz.
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleCam()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-semibold transition-colors"
                  >
                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Görüntüyü Aç</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleSharedBoard(true)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-[#0F62FE] hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                  >
                    <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Diyagram Tahtası</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleScreen()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-semibold transition-colors"
                  >
                    <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ekran Paylaş</span>
                  </button>
                  {!liveCaptionsOn && (
                    <button
                      type="button"
                      onClick={handleToggleLiveCaptions}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-emerald-600/80 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors"
                    >
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Asistan Dinlemeyi Aç</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* Clean Architectural Empty Screen-Share Stage */
              <div
                className="w-full h-full flex flex-col items-center justify-center p-6 text-center relative"
                style={{
                  backgroundImage:
                    'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)',
                  backgroundSize: '24px 24px',
                }}
              >
                <div className="max-w-md space-y-4">
                  <div className="h-14 w-14 rounded-[16px] bg-white/[0.06] border border-white/10 flex items-center justify-center mx-auto">
                    <Monitor className="h-7 w-7 text-[#ff7a45]" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="font-head font-bold text-lg sm:text-xl text-white tracking-tight">
                      Ekran Paylaşımı ve Ana Sahne
                    </h2>
                    <p className="text-xs sm:text-[13px] text-slate-400 leading-relaxed">
                      Kodunuzu, grafiğinizi veya tarayıcı pencerenizi paylaşabilir ya da doğrudan yalnızca sesli görüşme başlatabilirsiniz.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {!inCall && (
                      <button
                        type="button"
                        onClick={() => {
                          setCallMode('audio');
                          void (async () => {
                            await connectAndJoinRoom(false);
                            if (!micStreamRef.current) await handleToggleMic();
                            if (!liveCaptionsOn) handleToggleLiveCaptions();
                          })();
                        }}
                        disabled={wsStatus === 'connecting'}
                        className="inline-flex items-center gap-2 h-10 px-4 rounded-[11px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
                      >
                        <Phone className="h-4 w-4" aria-hidden="true" />
                        <span>Sesli Görüşme Başlat</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleSharedBoard(true)}
                      className="inline-flex items-center gap-2 h-10 px-4 rounded-[11px] bg-[#0F62FE] hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                    >
                      <PenTool className="h-4 w-4" aria-hidden="true" />
                      <span>Diyagram Tahtasını Aç</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleScreen()}
                      className="inline-flex items-center gap-2 h-10 px-4 rounded-[11px] bg-[#ff7a45] hover:opacity-90 text-white text-xs font-semibold transition-opacity"
                    >
                      <Monitor className="h-4 w-4" aria-hidden="true" />
                      <span>Ekran Paylaşımını Başlat</span>
                    </button>
                    {!inCall && (
                      <button
                        type="button"
                        onClick={() => {
                          setCallMode('video');
                          void connectAndJoinRoom(false);
                        }}
                        disabled={wsStatus === 'connecting'}
                        className="inline-flex items-center gap-2 h-10 px-4 rounded-[11px] bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-semibold transition-colors"
                      >
                        <PhoneCall className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                        <span>{room.participants.length > 0 ? 'Toplantıya Katıl' : 'Toplantıyı Başlat'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Compact Live AI Participant Status Bar Floating Cleanly Inside Bottom of Main Canvas (when AI included) */}
            {activeAiCount > 0 && !sharedBoardState.open && (
              <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-[#13182b]/90 backdrop-blur-md border border-white/12 px-3 py-2 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  {myAssistantInRoom && (
                    <div className="inline-flex items-center gap-1.5 text-slate-200">
                      {assistantMemoryScope === 'personal' ? (
                        <Lock className="h-3.5 w-3.5 text-indigo-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-[#ff7a45] shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-semibold text-white">{personalAi.name}</span>
                      <span className="text-slate-400">·</span>
                      <span className={myAssistantTakingNotes ? 'text-emerald-300 font-medium' : 'text-slate-400'}>
                        {generatingNoteFor !== null
                          ? 'Not çıkarıyor...'
                          : assistantMemoryScope === 'personal'
                            ? myAssistantTakingNotes
                              ? 'Kişisel katmana not alıyor'
                              : 'Kişisel dinlemede'
                            : myAssistantTakingNotes
                              ? 'Ortak proje hafızasına not alıyor'
                              : 'Ortak proje dinlemesinde'}
                      </span>
                    </div>
                  )}
                  {activeScreenShare && aiScreenVisionEnabled && (
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                      <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{analyzingScreen ? 'Ekranı inceliyor...' : aiLiveWatchEnabled ? 'Canlı izliyor' : 'Ekranı görüyor'}</span>
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  {activeScreenShare && aiScreenVisionEnabled && (
                    <>
                      <button
                        type="button"
                        disabled={analyzingScreen || askingAi}
                        onClick={() => void handleAnalyzeScreenNow(preferredAiRole, false)}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 transition-colors disabled:opacity-50"
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        <span>{analyzingScreen ? 'Bakıyor...' : 'Ekrana Bak'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiLiveWatchEnabled((prev) => !prev)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          aiLiveWatchEnabled
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white/10 hover:bg-white/15 text-slate-200'
                        }`}
                      >
                        <span>{aiLiveWatchEnabled ? 'Canlı İzleme Açık' : 'Canlı İzle'}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={generatingNoteFor !== null}
                    onClick={() => void handleGenerateAiNote(preferredAiRole)}
                    className="text-[#ffb08f] hover:text-white font-semibold underline shrink-0 disabled:opacity-50"
                  >
                    Şimdi Not Çıkar
                  </button>
                </div>
              </div>
            )}

            {/* Live Turkish Interim Caption Overlay */}
            {liveCaptionsOn && (
              <div
                className={`absolute left-3 right-3 rounded-[10px] bg-black/75 backdrop-blur-sm border border-white/15 px-3 py-2 flex items-center gap-2 text-xs text-slate-100 ${
                  activeAiCount > 0 ? 'bottom-16' : 'bottom-3'
                }`}
              >
                <Radio className="h-3.5 w-3.5 text-rose-400 animate-pulse shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {interimCaption || 'Türkçe canlı konuşma dökümü dinliyor...'}
                </span>
              </div>
            )}
          </div>

          {/* BOTTOM MEDIA CONTROL DOCK (Matches User Wireframe: 4 Large Prominent Controls + Gear) */}
          <div className="shrink-0 border-t border-white/10 bg-[#0b0e18] px-3 sm:px-5 py-3 flex items-center justify-between gap-2">
            <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => void handleToggleMic()}
                aria-pressed={micOn}
                aria-label={micOn ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
                className={`inline-flex items-center justify-center gap-2 h-11 px-3 rounded-[12px] text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  micOn
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 hover:bg-emerald-500/30'
                    : 'bg-[#1a2033] text-slate-200 border border-white/10 hover:bg-[#222940]'
                }`}
              >
                {micOn ? <Mic className="h-4 w-4 text-emerald-400 shrink-0" /> : <MicOff className="h-4 w-4 text-rose-400 shrink-0" />}
                <span>Mikrofon</span>
              </button>

              <button
                type="button"
                onClick={() => void handleToggleCam()}
                aria-pressed={camOn}
                aria-label={camOn ? 'Kamerayı kapat' : 'Kamerayı aç'}
                className={`inline-flex items-center justify-center gap-2 h-11 px-3 rounded-[12px] text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  camOn
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 hover:bg-emerald-500/30'
                    : 'bg-[#1a2033] text-slate-200 border border-white/10 hover:bg-[#222940]'
                }`}
              >
                {camOn ? <Video className="h-4 w-4 text-emerald-400 shrink-0" /> : <VideoOff className="h-4 w-4 text-rose-400 shrink-0" />}
                <span>Kamera</span>
              </button>

              <button
                type="button"
                onClick={() => void handleToggleScreen()}
                aria-pressed={screenOn}
                className={`inline-flex items-center justify-center gap-2 h-11 px-3 rounded-[12px] text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  screenOn
                    ? 'bg-[#ff7a45] text-white border border-[#ff7a45] hover:opacity-90'
                    : 'bg-[#1a2033] text-slate-200 border border-white/10 hover:bg-[#222940]'
                }`}
              >
                {screenOn ? <MonitorOff className="h-4 w-4 shrink-0" /> : <Monitor className="h-4 w-4 text-[#ff7a45] shrink-0" />}
                <span>{screenOn ? 'Durdur' : 'Ekran Paylaş'}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleLiveCaptions}
                aria-pressed={liveCaptionsOn}
                className={`inline-flex items-center justify-center gap-2 h-11 px-3 rounded-[12px] text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  liveCaptionsOn
                    ? 'bg-indigo-500/30 text-indigo-100 border border-indigo-400/50'
                    : 'bg-[#1a2033] text-slate-200 border border-white/10 hover:bg-[#222940]'
                }`}
              >
                <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{liveCaptionsOn ? 'Döküm Açık' : 'Döküm'}</span>
              </button>
            </div>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  void refreshDevices();
                  setShowDeviceMenu((v) => !v);
                }}
                aria-label="Kamera ve mikrofon cihaz ayarları"
                title="Cihaz Seçimi"
                className="inline-flex items-center justify-center h-11 w-11 rounded-[12px] bg-[#1a2033] hover:bg-[#222940] border border-white/10 text-slate-200 transition-colors"
              >
                <Settings2 className="h-4 w-4" aria-hidden="true" />
              </button>

              {showDeviceMenu && (
                <div className="absolute right-0 bottom-14 z-30 w-72 rounded-[14px] border border-white/15 bg-[#161b2e] p-3.5 shadow-2xl space-y-3 text-left">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Cihaz Seçimi</span>
                    <button
                      type="button"
                      onClick={() => setShowDeviceMenu(false)}
                      className="text-[11px] text-slate-400 hover:text-white"
                    >
                      Kapat
                    </button>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-slate-400">Mikrofon</label>
                    <select
                      value={selectedMicId}
                      onChange={(e) => setSelectedMicId(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#0f1320] px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="">Varsayılan Mikrofon</option>
                      {audioDevices.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Mikrofon ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-slate-400">Kamera</label>
                    <select
                      value={selectedCamId}
                      onChange={(e) => setSelectedCamId(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#0f1320] px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="">Varsayılan Kamera</option>
                      {videoDevices.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Kamera ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: TOP 2-UP CAMERAS + MIDDLE 4-TAB PANEL + ALWAYS-PINNED BOTTOM CHAT COMPOSER */}
        <aside className="w-full lg:w-[390px] xl:w-[420px] shrink-0 flex flex-col border-t lg:border-t-0 lg:border-l border-[var(--line)] bg-[var(--surface)] min-h-0">
          {/* TOP RIGHT: 2-UP SIDE-BY-SIDE CAMERA BOXES */}
          <div className="grid grid-cols-2 shrink-0 border-b border-[var(--line)] bg-[#131828]">
            {/* Camera Box 1: Local User */}
            <div
              className={`relative h-[142px] sm:h-[154px] overflow-hidden border-r border-white/10 group ${
                micOn && localMicLevel > 0.14 ? 'ring-2 ring-inset ring-emerald-400' : ''
              }`}
            >
              {camOn && localCamStream ? (
                <VideoSurface stream={localCamStream} muted mirror={mirrorCam} />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 bg-gradient-to-br from-[#1b2238] to-[#121626]">
                  <img
                    src={currentDevSlot === 'dev2' ? dev2AvatarSrc : dev1AvatarSrc}
                    alt={myDisplayName}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 rounded-full object-cover border border-white/20"
                  />
                  <span className="text-[11px] font-medium text-slate-300 truncate max-w-full px-1">
                    {camOn ? 'Açılıyor...' : 'Kamera kapalı'}
                  </span>
                </div>
              )}

              {/* Subtle Top Action Icons on Hover */}
              <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                {camOn && (
                  <button
                    type="button"
                    onClick={() => setMirrorCam((v) => !v)}
                    title="Kamerayı aynala"
                    aria-label="Kamerayı aynala"
                    className="h-6 w-6 rounded-md bg-black/60 hover:bg-black/80 text-white flex items-center justify-center"
                  >
                    <FlipHorizontal2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSpotlightPeerId((prev) => (prev === 'local' ? null : 'local'))}
                  title="Ana sahneye sabitle"
                  aria-label="Kendi kameranı ana sahneye sabitle"
                  className={`h-6 w-6 rounded-md flex items-center justify-center transition-colors ${
                    spotlightPeerId === 'local'
                      ? 'bg-[#ff7a45] text-white'
                      : 'bg-black/60 hover:bg-black/80 text-white'
                  }`}
                >
                  <Pin className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>

              {/* Bottom Name Scrim */}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2 py-1.5 flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-white truncate">
                  {micOn ? (
                    <Mic className="h-3 w-3 text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <MicOff className="h-3 w-3 text-rose-400 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{myDisplayName.split(' ')[0]} (Sen)</span>
                </span>
                {screenOn && (
                  <span className="text-[9.5px] font-semibold text-emerald-300 shrink-0">Ekran</span>
                )}
              </div>
            </div>

            {/* Camera Box 2: Remote Teammate (or Waiting State) */}
            <div className="relative h-[142px] sm:h-[154px] overflow-hidden">
              {primaryRemotePeer ? (
                <>
                  {primaryRemotePeer.camOn && primaryRemoteCamStream ? (
                    <VideoSurface stream={primaryRemoteCamStream} muted />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 bg-gradient-to-br from-[#1d253d] to-[#131829]">
                      <img
                        src={primaryRemotePeer.devKey === 'dev2' ? dev2AvatarSrc : dev1AvatarSrc}
                        alt={primaryRemotePeer.displayName}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-full object-cover border border-emerald-400/50"
                      />
                      <span className="text-[11px] font-medium text-slate-300 truncate max-w-full px-1">
                        {primaryRemotePeer.camOn ? 'Bağlanıyor...' : 'Kamera kapalı'}
                      </span>
                    </div>
                  )}

                  <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                    {primaryRemotePeer.personalAiActive && (
                      <span
                        title={
                          primaryRemotePeer.personalAiTakingNotes
                            ? 'Kişisel asistanı not alıyor'
                            : 'Kişisel asistanı odada'
                        }
                        className="rounded-md bg-indigo-600/85 px-1.5 py-0.5 text-[9.5px] font-semibold text-white"
                      >
                        AI
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setSpotlightPeerId((prev) =>
                          prev === primaryRemotePeer.peerId ? null : primaryRemotePeer.peerId
                        )
                      }
                      title="Ana sahneye sabitle"
                      aria-label={`${primaryRemotePeer.displayName} kamerasını ana sahneye sabitle`}
                      className={`h-6 w-6 rounded-md flex items-center justify-center transition-colors ${
                        spotlightPeerId === primaryRemotePeer.peerId
                          ? 'bg-[#ff7a45] text-white'
                          : 'bg-black/60 hover:bg-black/80 text-white'
                      }`}
                    >
                      <Pin className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2 py-1.5 flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-white truncate">
                      {primaryRemotePeer.micOn ? (
                        <Mic className="h-3 w-3 text-emerald-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <MicOff className="h-3 w-3 text-rose-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">{primaryRemotePeer.displayName.split(' ')[0]}</span>
                    </span>
                    {remoteParticipants.length > 1 && (
                      <span className="text-[10px] font-mono text-slate-300 shrink-0">
                        +{remoteParticipants.length - 1}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 bg-[#14192a] text-center">
                  <img
                    src={waitingTeammateAvatar}
                    alt={waitingTeammateName}
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 rounded-full object-cover opacity-55 border border-white/15 grayscale"
                  />
                  <div className="text-[11px] font-medium text-slate-300 truncate max-w-full px-1">
                    {waitingTeammateName.split(' ')[0]}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {inCall ? 'Katılması bekleniyor' : 'Odaya katılmadı'}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* MIDDLE TOP: 4-TAB BAR (Exact Wireframe Order: AI Katılım | Notlar | Sohbet | Döküm) */}
          <div className="grid grid-cols-4 border-b border-[var(--line)] bg-[var(--surface-2)]/70 shrink-0">
            {[
              { id: 'ai' as const, label: 'AI Katılım', icon: Bot, count: activeAiCount },
              { id: 'notes' as const, label: 'Notlar', icon: NotebookPen, count: visibleAiNotes.length },
              { id: 'chat' as const, label: 'Sohbet', icon: MessageSquare, count: visibleChatMessages.length },
              { id: 'transcript' as const, label: 'Döküm', icon: FileText, count: room.transcript.length },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = sideTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSideTab(tab.id)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 py-2.5 px-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <div className="flex items-center gap-1">
                    <Icon className={`h-3.5 w-3.5 ${active ? 'text-[var(--accent)]' : ''}`} aria-hidden="true" />
                    {tab.count > 0 && (
                      <span className="text-[10px] font-mono tabular-nums text-[var(--accent)]">
                        {tab.count}
                      </span>
                    )}
                  </div>
                  <span className="truncate">{tab.label}</span>
                  {active && (
                    <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[var(--accent)]" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          {/* MIDDLE BODY: SCROLLABLE TAB CONTENT */}
          <div
            ref={sideTab === 'chat' ? chatScrollRef : undefined}
            className="flex-1 min-h-[260px] lg:min-h-0 overflow-y-auto"
          >
            {/* TAB 1: PERSONAL DIGITAL ASSISTANT PARTICIPANT & LAYERED MEMORY SCOPE */}
            {sideTab === 'ai' && (
              <div className="p-4 space-y-3.5">
                <div>
                  <h2 className="font-head font-bold text-[13.5px] text-[var(--ink)]">
                    Dijital Asistanını Toplantıya Dahil Et
                  </h2>
                  <p className="text-[12px] text-[var(--muted)] mt-0.5 leading-relaxed">
                    Ortak bir asistan yok; herkes kendi dijital asistanını odaya alır. Çıktıların <strong>Ortak Proje Hafızası</strong>na mı yoksa <strong>Kişisel Katmanına</strong> mı yazılacağını sen seçersin.
                  </p>
                </div>

                {/* Single Unified Card: Current Developer's Own Digital Assistant */}
                <div className="rounded-[13px] border border-[var(--line)] bg-[var(--bg)] p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={currentDevSlot === 'dev2' ? dev2AvatarSrc : dev1AvatarSrc}
                        alt={personalAi.name}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 rounded-full object-cover border border-[var(--line)] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--ink)] truncate">
                          {personalAi.name}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {assistantMemoryScope === 'shared'
                            ? 'Ortak Proje Hafızası · Ekip ile senkron'
                            : 'Kişisel Katman · Sadece sana özel'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={myAssistantInRoom}
                      disabled={!personalAssistantEnabled}
                      onClick={() => handleToggleMyAssistantIncluded(!myAssistantInRoom)}
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap ${
                        myAssistantInRoom
                          ? 'bg-emerald-600 text-white'
                          : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-[var(--accent)]'
                      }`}
                    >
                      {myAssistantInRoom ? 'Odada' : 'Dahil Et'}
                    </button>
                  </div>

                  {!personalAssistantEnabled ? (
                    <p className="text-[11px] text-[var(--muted)]">
                      Dijital asistanın ayarlarda kapalı. Ayarlardan etkinleştirebilirsiniz.
                    </p>
                  ) : (
                    <>
                      {/* Layered Memory Output Scope Selector */}
                      <div className="space-y-1">
                        <div className="text-[10.5px] font-semibold text-[var(--muted)]">
                          Hafıza Katmanı (Not &amp; Yanıt Hedefi)
                        </div>
                        <div className="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)]">
                          <button
                            type="button"
                            onClick={() => handleChangeAssistantMemoryScope('shared')}
                            className={`rounded-[7px] px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              assistantMemoryScope === 'shared'
                                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                                : 'text-[var(--muted)] hover:text-[var(--ink)]'
                            }`}
                          >
                            Ortak Proje Hafızası
                          </button>
                          <button
                            type="button"
                            onClick={() => handleChangeAssistantMemoryScope('personal')}
                            className={`inline-flex items-center justify-center gap-1 rounded-[7px] px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              assistantMemoryScope === 'personal'
                                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                                : 'text-[var(--muted)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Kişisel Katmanım</span>
                          </button>
                        </div>
                      </div>

                      <label className="flex items-center justify-between gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 cursor-pointer">
                        <span className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
                          <input
                            type="checkbox"
                            checked={myAssistantTakingNotes}
                            onChange={(e) => handleToggleMyAssistantNotes(e.target.checked)}
                            className="h-4 w-4 accent-[var(--accent)] rounded"
                          />
                          <span>Otomatik Toplantı Notu Al</span>
                        </span>
                        <span className="text-[10.5px] font-semibold text-[var(--muted)]">
                          {myAssistantTakingNotes ? 'Aktif' : 'Kapalı'}
                        </span>
                      </label>

                      {myAssistantInRoom && (
                        <button
                          type="button"
                          disabled={generatingNoteFor !== null}
                          onClick={() => void handleGenerateAiNote(assistantMemoryScope)}
                          className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-[9px] bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          {assistantMemoryScope === 'personal' ? (
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {generatingNoteFor !== null
                              ? 'Not Çıkarılıyor...'
                              : assistantMemoryScope === 'personal'
                                ? 'Kişisel Katmana Şimdi Not Çıkar'
                                : 'Ortak Proje Hafızasına Not Çıkar'}
                          </span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Partner's Digital Assistant Card (Directly reachable in shared meetings) */}
                <div className="rounded-[13px] border border-[var(--line)] bg-[var(--surface-2)]/60 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="h-8 w-8 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center shrink-0">
                        <Bot className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--ink)] truncate">
                          {partnerAssistantProfile.name} ({partnerFirstName})
                        </div>
                        <div className="text-[10.5px] text-[var(--muted)] truncate">
                          {partnerAssistantProfile.role} · Ses: {partnerAssistantProfile.voice}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)] shrink-0">
                      {primaryRemotePeer?.personalAiActive
                        ? primaryRemotePeer.personalAiTakingNotes
                          ? 'Not alıyor'
                          : 'Odada'
                        : 'Hazır'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setChatTarget('ai_partner');
                        setSideTab('chat');
                      }}
                      className="h-8 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] truncate"
                    >
                      {partnerAssistantProfile.name}&apos;a Sor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setChatTarget('ai_dialogue');
                        setSideTab('chat');
                      }}
                      className="h-8 rounded-lg bg-[var(--accent)]/12 border border-[var(--accent)]/30 px-2 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/20 truncate"
                    >
                      {myAssistantProfile.name} ↔ {partnerAssistantProfile.name}
                    </button>
                  </div>
                </div>

                {/* Real-Time AI Screen Vision Card */}
                <div className="rounded-[13px] border border-emerald-500/25 bg-emerald-500/[0.04] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="h-7 w-7 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        {aiScreenVisionEnabled ? (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--ink)]">Canlı Ekran Görüşü (AI Vision)</div>
                        <div className="text-[11px] text-[var(--muted)]">
                          Asistan paylaştığın ekranı anlık görüp analiz eder
                        </div>
                      </div>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 cursor-pointer">
                    <span className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
                      <input
                        type="checkbox"
                        checked={aiScreenVisionEnabled}
                        onChange={(e) => setAiScreenVisionEnabled(e.target.checked)}
                        className="h-4 w-4 accent-emerald-600 rounded"
                      />
                      <span>Asistan ekranı görsün (soru &amp; notlarda)</span>
                    </span>
                    <span className="text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-300">
                      {aiScreenVisionEnabled ? 'Açık' : 'Kapalı'}
                    </span>
                  </label>

                  {aiScreenVisionEnabled && (
                    <label className="flex items-center justify-between gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 cursor-pointer">
                      <span className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
                        <input
                          type="checkbox"
                          checked={aiLiveWatchEnabled}
                          onChange={(e) => setAiLiveWatchEnabled(e.target.checked)}
                          className="h-4 w-4 accent-emerald-600 rounded"
                        />
                        <span>Ekran değiştikçe canlı yorumla (~12 sn)</span>
                      </span>
                      <span className="text-[10.5px] font-semibold text-[var(--muted)]">
                        {aiLiveWatchEnabled ? 'İzliyor' : 'Manuel'}
                      </span>
                    </label>
                  )}

                  {activeScreenShare && aiScreenVisionEnabled && (
                    <button
                      type="button"
                      disabled={analyzingScreen || askingAi}
                      onClick={() => void handleAnalyzeScreenNow(preferredAiRole, false)}
                      className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-[9px] bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{analyzingScreen ? 'Ekran Analiz Ediliyor...' : 'Ekrana Şimdi Bak ve Yorumla'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: AI MEETING NOTES */}
            {sideTab === 'notes' && (
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-head font-bold text-[13.5px] text-[var(--ink)]">
                    AI Toplantı Notları ({visibleAiNotes.length})
                  </h2>
                  <button
                    type="button"
                    disabled={generatingNoteFor !== null}
                    onClick={() =>
                      void handleGenerateAiNote(
                        personalAi.included && !room.sharedAi.included ? 'personal' : 'shared'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] text-white px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>{generatingNoteFor ? 'Üretiliyor...' : 'Not Çıkar'}</span>
                  </button>
                </div>

                {visibleAiNotes.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-[var(--line)] p-5 text-center space-y-2">
                    <NotebookPen className="h-6 w-6 text-[var(--muted)] mx-auto" aria-hidden="true" />
                    <div className="text-xs font-semibold text-[var(--ink)]">Henüz AI notu yok</div>
                    <p className="text-[11.5px] text-[var(--muted)] leading-relaxed">
                      <strong>AI Katılım</strong> sekmesinden <em>Toplantı Notu Al</em> seçeneğini açın veya konuşma sonrası <em>Not Çıkar</em> butonuna basın.
                    </p>
                  </div>
                ) : (
                  visibleAiNotes.map((note) => {
                    const savedShared = Boolean(savedNoteIds[`${note.id}_shared`]);
                    const savedPersonal = Boolean(savedNoteIds[`${note.id}_personal`]);
                    const savedActions = Boolean(savedActionNoteIds[note.id]);

                    return (
                      <article
                        key={note.id}
                        className="rounded-[13px] border border-[var(--line)] bg-[var(--bg)] p-3 space-y-2"
                      >
                        <div>
                          <div className="text-[10.5px] font-semibold text-[var(--muted)] flex items-center gap-1">
                            {note.privacyScope === 'private' ? (
                              <Lock className="h-3 w-3 text-indigo-500" aria-hidden="true" />
                            ) : (
                              <Sparkles className="h-3 w-3 text-[var(--accent)]" aria-hidden="true" />
                            )}
                            <span>{note.aiName}</span>
                          </div>
                          <h3 className="text-xs font-bold text-[var(--ink)] mt-0.5">{note.title}</h3>
                        </div>

                        {note.summary && (
                          <p className="text-[12px] text-[var(--ink-2)] leading-relaxed">{note.summary}</p>
                        )}

                        {note.bullets.length > 0 && (
                          <ul className="space-y-1 text-[11.5px] text-[var(--ink-2)] list-disc pl-4">
                            {note.bullets.map((b, idx) => (
                              <li key={idx}>{b}</li>
                            ))}
                          </ul>
                        )}

                        {note.decisions.length > 0 && (
                          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-2 space-y-1">
                            <div className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                              Alınan Kararlar
                            </div>
                            {note.decisions.map((d, idx) => (
                              <div key={idx} className="text-[11.5px] text-[var(--ink)]">
                                • {d}
                              </div>
                            ))}
                          </div>
                        )}

                        {note.actions.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10.5px] font-bold text-[var(--muted)]">Aksiyonlar</div>
                            {note.actions.map((a, idx) => (
                              <div
                                key={idx}
                                className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="text-[var(--ink)] font-medium">{a.title}</span>
                                <span className="text-[10px] font-mono text-[var(--muted)] shrink-0">
                                  {a.assignee === 'dev1'
                                    ? settings.dev1Name.split(' ')[0]
                                    : a.assignee === 'dev2'
                                      ? settings.dev2Name.split(' ')[0]
                                      : 'Ortak'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="pt-1 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={savedShared}
                            onClick={() => void handleSaveAiNoteToWorkspace(note, 'shared')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--accent)] px-2 py-1 text-[11px] font-semibold text-[var(--ink)] disabled:opacity-60"
                          >
                            {savedShared ? <Check className="h-3 w-3 text-emerald-500" /> : <ClipboardCheck className="h-3 w-3" />}
                            <span>{savedShared ? 'Masada' : 'Ortak Masa'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savedPersonal}
                            onClick={() => void handleSaveAiNoteToWorkspace(note, 'personal')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] hover:border-indigo-500 px-2 py-1 text-[11px] font-semibold text-[var(--ink)] disabled:opacity-60"
                          >
                            {savedPersonal ? <Check className="h-3 w-3 text-emerald-500" /> : <Lock className="h-3 w-3" />}
                            <span>{savedPersonal ? 'Kişiselde' : 'Kişisel Not'}</span>
                          </button>
                          {note.actions.length > 0 && (
                            <button
                              type="button"
                              disabled={savedActions}
                              onClick={() => void handleSaveActionsAsReminders(note)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] text-[var(--bg)] px-2 py-1 text-[11px] font-semibold hover:opacity-90 disabled:opacity-60"
                            >
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              <span>{savedActions ? 'Eklendi' : 'Hatırlatıcı Yap'}</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 3: LIVE CHAT & AI Q&A */}
            {sideTab === 'chat' && (
              <div className="p-4 space-y-2.5">
                {visibleChatMessages.length === 0 ? (
                  <div className="text-center text-xs text-[var(--muted)] py-10 space-y-1">
                    <MessageSquare className="h-5 w-5 mx-auto opacity-60" aria-hidden="true" />
                    <p>Oda sohbeti ve yapay zeka yanıtları burada görünür.</p>
                    <p className="text-[11px]">Alttaki çubuktan doğrudan yazabilir veya asistana sorabilirsiniz.</p>
                  </div>
                ) : (
                  visibleChatMessages.map((msg) => {
                    if (msg.senderType === 'system') {
                      return (
                        <div
                          key={msg.id}
                          className="text-center text-[11px] text-[var(--muted)] py-0.5"
                        >
                          {msg.text}
                        </div>
                      );
                    }
                    const isAi = msg.senderType === 'ai_shared' || msg.senderType === 'ai_personal';
                    const isPrivate = msg.visibility === 'private';
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-[12px] p-2.5 text-xs space-y-1 border ${
                          isPrivate
                            ? 'bg-indigo-500/10 border-indigo-500/25'
                            : isAi
                              ? 'bg-[var(--accent)]/10 border-[var(--accent)]/25'
                              : 'bg-[var(--bg)] border-[var(--line)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[11px] text-[var(--ink)] flex items-center gap-1 min-w-0 truncate">
                            {isPrivate && <Lock className="h-3 w-3 text-indigo-500 shrink-0" aria-hidden="true" />}
                            {isAi && !isPrivate && <Sparkles className="h-3 w-3 text-[var(--accent)] shrink-0" aria-hidden="true" />}
                            <span className="truncate">{msg.senderName}</span>
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isAi && (
                              <button
                                type="button"
                                onClick={() => toggleSpeakSingleMessage(msg)}
                                title={speakingMsgId === msg.id ? 'Seslendirmeyi durdur' : 'Sesli dinle'}
                                aria-label={speakingMsgId === msg.id ? 'Seslendirmeyi durdur' : 'Sesli dinle'}
                                className="p-0.5 rounded text-[var(--muted)] hover:text-[var(--ink)]"
                              >
                                {speakingMsgId === msg.id ? (
                                  <Square className="h-3 w-3 text-[var(--accent)]" aria-hidden="true" />
                                ) : (
                                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                                )}
                              </button>
                            )}
                            <span className="text-[10px] font-mono tabular-nums text-[var(--muted)]">
                              {new Date(msg.createdAt).toLocaleTimeString('tr-TR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        </div>
                        <p className="text-[var(--ink-2)] whitespace-pre-wrap leading-relaxed">
                          {msg.text}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 4: LIVE TRANSCRIPT */}
            {sideTab === 'transcript' && (
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--ink)]">
                    Canlı Konuşma Dökümü
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleLiveCaptions}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                      liveCaptionsOn
                        ? 'bg-rose-600 text-white'
                        : 'border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)]'
                    }`}
                  >
                    <Radio className="h-3 w-3" aria-hidden="true" />
                    <span>{liveCaptionsOn ? 'Durdur' : 'Sesli Döküm'}</span>
                  </button>
                </div>

                <form onSubmit={handleAddManualTranscript} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={manualTranscriptInput}
                    onChange={(e) => setManualTranscriptInput(e.target.value)}
                    placeholder="Döküme karar veya not satırı ekle..."
                    className="flex-1 h-8 rounded-[9px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    disabled={!manualTranscriptInput.trim()}
                    className="h-8 px-3 rounded-[9px] bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50 shrink-0"
                  >
                    Ekle
                  </button>
                </form>

                {room.transcript.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-[var(--line)] p-4 text-center text-xs text-[var(--muted)]">
                    Sesli dökümü açtığınızda veya yukarıdan satır eklediğinizde burada birikir ve AI notlarına kaynak olur.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {room.transcript.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs space-y-0.5"
                      >
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="font-bold text-[var(--ink)]">{item.speakerName}</span>
                          <span className="font-mono tabular-nums text-[var(--muted)]">
                            {new Date(item.createdAt).toLocaleTimeString('tr-TR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="text-[var(--ink-2)]">{item.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* BOTTOM RIGHT: ALWAYS-PINNED PERSISTENT CHAT / ASK-AI COMPOSER (Matches User Wireframe) */}
          <form
            onSubmit={(e) => void handleSendChat(e)}
            className="shrink-0 border-t border-[var(--line)] p-3 space-y-2 bg-[var(--surface-2)]/50"
          >
            <div className="flex items-center gap-1 text-[10.5px] overflow-x-auto pb-0.5">
              {[
                { id: 'room' as const, label: 'Oda' },
                { id: 'ai_shared' as const, label: `${myAssistantProfile.name} · Ortak` },
                { id: 'ai_personal' as const, label: `${myAssistantProfile.name} · Gizli` },
                { id: 'ai_partner' as const, label: `${partnerAssistantProfile.name} (${partnerFirstName})` },
                { id: 'ai_dialogue' as const, label: `${myAssistantProfile.name} ↔ ${partnerAssistantProfile.name}` },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChatTarget(opt.id)}
                  className={`rounded-md px-2 py-1 font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    chatTarget === opt.id
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleComposerVoiceInput}
                title={composerListening ? 'Sesli dinlemeyi durdur' : 'Sesle yaz / asistana konuş'}
                aria-label={composerListening ? 'Sesli dinlemeyi durdur' : 'Sesle yaz'}
                className={`h-9 w-9 rounded-[10px] border flex items-center justify-center shrink-0 transition-colors ${
                  composerListening
                    ? 'bg-rose-600 border-rose-600 text-white'
                    : 'bg-[var(--surface)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {composerListening ? <MicOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Mic className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !autoSpeakAi;
                  setAutoSpeakAi(next);
                  if (!next) stopTtsPlayback();
                }}
                title={autoSpeakAi ? 'Asistanları sesli okutma açık (kapat)' : 'Asistanları sesli okutma kapalı (aç)'}
                aria-label={autoSpeakAi ? 'Sesli yanıtı kapat' : 'Sesli yanıtı aç'}
                className={`h-9 w-9 rounded-[10px] border flex items-center justify-center shrink-0 transition-colors ${
                  autoSpeakAi
                    ? 'bg-[var(--accent)]/12 border-[var(--accent)]/35 text-[var(--accent)]'
                    : 'bg-[var(--surface)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {autoSpeakAi ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={
                  chatTarget === 'room'
                    ? 'Odaya mesaj yaz...'
                    : chatTarget === 'ai_dialogue'
                      ? `${myAssistantProfile.name} ve ${partnerAssistantProfile.name} hangi konuyu tartışsın?`
                      : chatTarget === 'ai_partner'
                        ? `${partnerAssistantProfile.name} (${partnerFirstName} asistanı) için soru yaz veya konuş...`
                        : chatTarget === 'ai_shared'
                          ? `${myAssistantProfile.name}'a sor (ortak hafıza)...`
                          : `${myAssistantProfile.name}'a gizli sor (kişisel)...`
                }
                className="flex-1 min-w-0 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={askingAi || !chatInput.trim()}
                aria-label="Mesaj gönder"
                className="h-9 w-9 rounded-[10px] bg-[var(--accent)] text-white flex items-center justify-center hover:opacity-90 disabled:opacity-50 shrink-0"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </form>
        </aside>
      </div>
    </div>
  );
}

