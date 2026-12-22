/**
 * Lightweight procedural Web Audio studio soundscape synthesizer.
 * Muted by default — creates calming focus textures with zero external MP3/WAV fetches.
 */

export type AmbientSoundscapeId = 'rain' | 'cafe' | 'lofi_hum' | 'breeze';

export interface AmbientSoundscapeMeta {
  id: AmbientSoundscapeId;
  label: string;
  description: string;
}

export const AMBIENT_SOUNDSCAPES: AmbientSoundscapeMeta[] = [
  {
    id: 'rain',
    label: 'Yağmur',
    description: 'Pencereye vuran yumuşak stüdyo yağmuru',
  },
  {
    id: 'cafe',
    label: 'Sıcak Oda',
    description: 'Düşük frekanslı derin kafe uğultusu',
  },
  {
    id: 'lofi_hum',
    label: 'Lo-Fi Armoni',
    description: 'Sakin analog beşli akor ve hafif plak tınısı',
  },
  {
    id: 'breeze',
    label: 'Esinti',
    description: 'Yavaş dalgalanan nefes alan rüzgâr sesi',
  },
];

function createNoiseBuffer(ctx: AudioContext, type: 'pink' | 'brown'): AudioBuffer {
  const length = ctx.sampleRate * 4;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  if (type === 'brown') {
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 3.1;
    }
  } else {
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
      b6 = white * 0.115926;
    }
  }
  return buffer;
}

class StudioAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activeSources: Array<{ stop: () => void }> = [];
  private currentPreset: AmbientSoundscapeId | null = null;
  private volume = 0.28;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private clearActiveGraph() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    for (const node of this.activeNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    this.activeSources = [];
    this.activeNodes = [];
  }

  start(preset: AmbientSoundscapeId, volume = this.volume) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    this.volume = Math.max(0, Math.min(1, volume));
    if (this.currentPreset === preset && this.activeSources.length > 0) {
      this.setVolume(this.volume);
      return;
    }

    this.clearActiveGraph();
    this.currentPreset = preset;

    if (preset === 'rain') {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 'pink');
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 980;
      filter.Q.value = 0.55;

      const sub = ctx.createBiquadFilter();
      sub.type = 'lowpass';
      sub.frequency.value = 2600;

      noise.connect(filter);
      filter.connect(sub);
      sub.connect(this.masterGain);
      noise.start();

      this.activeSources.push(noise);
      this.activeNodes.push(noise, filter, sub);
    } else if (preset === 'cafe') {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 'brown');
      noise.loop = true;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 420;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 95;
      lfo.connect(lfoGain);
      lfoGain.connect(lowpass.frequency);

      noise.connect(lowpass);
      lowpass.connect(this.masterGain);
      noise.start();
      lfo.start();

      this.activeSources.push(noise, lfo);
      this.activeNodes.push(noise, lowpass, lfo, lfoGain);
    } else if (preset === 'lofi_hum') {
      // Warm analog Cmaj9 pad hum + whisper vinyl pink noise
      const freqs = [130.81, 196.0, 246.94, 293.66];
      const padBus = ctx.createGain();
      padBus.gain.value = 0.14;
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 540;
      padBus.connect(padFilter);
      padFilter.connect(this.masterGain);
      this.activeNodes.push(padBus, padFilter);

      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = 0.25;
        osc.connect(g);
        g.connect(padBus);
        osc.start();
        this.activeSources.push(osc);
        this.activeNodes.push(osc, g);
      }

      const vinyl = ctx.createBufferSource();
      vinyl.buffer = createNoiseBuffer(ctx, 'pink');
      vinyl.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const vinylGain = ctx.createGain();
      vinylGain.gain.value = 0.08;
      vinyl.connect(hp);
      hp.connect(vinylGain);
      vinylGain.connect(this.masterGain);
      vinyl.start();
      this.activeSources.push(vinyl);
      this.activeNodes.push(vinyl, hp, vinylGain);
    } else {
      // Gentle studio breeze
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 'pink');
      noise.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 460;
      bp.Q.value = 1.6;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.09;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 210;
      lfo.connect(lfoGain);
      lfoGain.connect(bp.frequency);

      noise.connect(bp);
      bp.connect(this.masterGain);
      noise.start();
      lfo.start();

      this.activeSources.push(noise, lfo);
      this.activeNodes.push(noise, bp, lfo, lfoGain);
    }

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(this.volume * 0.45, now + 0.55);
  }

  setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(1, volume));
    if (!this.ctx || !this.masterGain || !this.currentPreset) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.volume * 0.45, now, 0.08);
  }

  stop() {
    this.currentPreset = null;
    if (!this.ctx || !this.masterGain) {
      this.clearActiveGraph();
      return;
    }
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(0, now + 0.25);
    window.setTimeout(() => {
      if (!this.currentPreset) {
        this.clearActiveGraph();
      }
    }, 280);
  }

  playBellChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t0 = now + idx * 0.14;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.11, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.95);
    });
  }
}

export const studioAmbientAudio = new StudioAmbientEngine();
