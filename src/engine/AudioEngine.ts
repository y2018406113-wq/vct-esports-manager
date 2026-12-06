import { Howl, Howler } from 'howler';

export type SfxKey =
  | 'vandal'
  | 'phantom'
  | 'operator'
  | 'smg'
  | 'sidearm'
  | 'headshot'
  | 'spike_plant'
  | 'spike_beep'
  | 'defuse_tap'
  | 'barriers_drop'
  | 'heartbeat'
  | 'cheer'
  | 'round_win';

/**
 * Optional map of real audio files under /public/assets/sfx/.
 * Kept empty by default unless user provides external files so we never trigger 404 network errors.
 */
export interface AudioEngineOptions {
  externalAssetUrls?: Partial<Record<SfxKey, string>>;
  initialVolume?: number;
  initialMuted?: boolean;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private howls: Partial<Record<SfxKey, Howl>> = {};
  private muted = false;
  private volume = 0.55;
  private unlocked = false;

  private lastShotSoundAtMs = 0;
  private spikeBeepCooldownSec = 0;
  private heartbeatCooldownSec = 0;

  constructor(options: AudioEngineOptions = {}) {
    if (typeof options.initialVolume === 'number') {
      this.volume = Math.max(0, Math.min(1, options.initialVolume));
    }
    if (typeof options.initialMuted === 'boolean') {
      this.muted = options.initialMuted;
    }

    Howler.volume(this.volume);
    Howler.mute(this.muted);

    if (options.externalAssetUrls && typeof window !== 'undefined') {
      for (const [key, url] of Object.entries(options.externalAssetUrls)) {
        if (!url) continue;
        this.howls[key as SfxKey] = new Howl({
          src: [url],
          volume: this.volume,
          preload: false,
        });
      }
    }
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    Howler.mute(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    Howler.volume(this.volume);
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(
        this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  /**
   * Must be called inside a user gesture handler (click/keydown) to unlock Web Audio cleanly
   * without triggering browser autoplay warnings.
   */
  public unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
    } catch {
      // Ignore in headless / restricted environments
    }
  }

  public dispose(): void {
    for (const h of Object.values(this.howls)) {
      h?.unload();
    }
    this.howls = {};
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
    }
    this.unlocked = false;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.45) * 0.65));
    }
    return buffer;
  }

  private canPlaySynth(): boolean {
    return (
      !this.muted &&
      this.unlocked &&
      this.ctx !== null &&
      this.masterGain !== null &&
      this.ctx.state === 'running'
    );
  }

  private tryPlayExternal(key: SfxKey): boolean {
    const howl = this.howls[key];
    if (!howl || this.muted) return false;
    try {
      howl.play();
      return true;
    } catch {
      return false;
    }
  }

  public playShot(weaponId: string): void {
    const nowMs = Date.now();
    if (nowMs - this.lastShotSoundAtMs < 55) return;
    this.lastShotSoundAtMs = nowMs;

    const sfxKey: SfxKey =
      weaponId === 'operator' || weaponId === 'marshal'
        ? 'operator'
        : weaponId === 'phantom'
          ? 'phantom'
          : weaponId === 'vandal' || weaponId === 'guardian' || weaponId === 'bulldog' || weaponId === 'odin'
            ? 'vandal'
            : weaponId === 'spectre' || weaponId === 'stinger'
              ? 'smg'
              : 'sidearm';

    if (this.tryPlayExternal(sfxKey)) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain || !this.noiseBuffer) {
      return;
    }

    const ctx = this.ctx;
    const t = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (sfxKey === 'operator') {
      // Heavy boom + echoing crack
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, t);
      filter.frequency.exponentialRampToValueAtTime(180, t + 0.36);
      gain.gain.setValueAtTime(0.45, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      noise.connect(filter).connect(gain).connect(this.masterGain);
      noise.start(t);
      noise.stop(t + 0.44);

      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(135, t);
      sub.frequency.exponentialRampToValueAtTime(38, t + 0.25);
      subGain.gain.setValueAtTime(0.45, t);
      subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      sub.connect(subGain).connect(this.masterGain);
      sub.start(t);
      sub.stop(t + 0.3);
      return;
    }

    if (sfxKey === 'phantom') {
      // Suppressed tight crisp thwip
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1350, t);
      filter.Q.value = 1.4;
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      noise.connect(filter).connect(gain).connect(this.masterGain);
      noise.start(t);
      noise.stop(t + 0.09);
      return;
    }

    if (sfxKey === 'vandal') {
      // Punchy heavy rifle bark
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, t);
      filter.frequency.exponentialRampToValueAtTime(320, t + 0.13);
      gain.gain.setValueAtTime(0.28, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      noise.connect(filter).connect(gain).connect(this.masterGain);
      noise.start(t);
      noise.stop(t + 0.15);

      const punch = ctx.createOscillator();
      const pGain = ctx.createGain();
      punch.type = 'sawtooth';
      punch.frequency.setValueAtTime(175, t);
      punch.frequency.exponentialRampToValueAtTime(55, t + 0.08);
      pGain.gain.setValueAtTime(0.16, t);
      pGain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      punch.connect(pGain).connect(this.masterGain);
      punch.start(t);
      punch.stop(t + 0.1);
      return;
    }

    // SMG / Sidearm
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(sfxKey === 'smg' ? 1900 : 1550, t);
    filter.Q.value = 0.9;
    gain.gain.setValueAtTime(sfxKey === 'smg' ? 0.15 : 0.21, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    noise.connect(filter).connect(gain).connect(this.masterGain);
    noise.start(t);
    noise.stop(t + 0.09);
  }

  public playHeadshot(): void {
    if (this.tryPlayExternal('headshot')) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const t = ctx.currentTime;

    // Signature crisp metallic headshot dink + bell chime
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(1480, t);
    osc1.frequency.exponentialRampToValueAtTime(980, t + 0.12);
    osc2.frequency.setValueAtTime(2960, t);
    osc2.frequency.exponentialRampToValueAtTime(2100, t + 0.09);

    gain.gain.setValueAtTime(0.24, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.masterGain);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.17);
    osc2.stop(t + 0.17);
  }

  public playSpikePlant(): void {
    if (this.tryPlayExternal('spike_plant')) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + 0.28);
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    osc.connect(gain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.35);
  }

  public playSpikeBeep(spikeTimerSec: number): void {
    if (this.tryPlayExternal('spike_beep')) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const t = ctx.currentTime;
    const urgent = spikeTimerSec <= 10;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 1240 : 940, t);
    gain.gain.setValueAtTime(urgent ? 0.16 : 0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + (urgent ? 0.07 : 0.1));
    osc.connect(gain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  public playFakeDefuseTap(): void {
    if (this.tryPlayExternal('defuse_tap')) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(720, t);
    osc.frequency.setValueAtTime(1120, t + 0.04);
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(gain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  public playBarriersDrop(): void {
    if (this.tryPlayExternal('barriers_drop')) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const t = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(660, t);
    osc1.frequency.exponentialRampToValueAtTime(220, t + 0.24);
    osc2.frequency.setValueAtTime(1320, t);
    osc2.frequency.exponentialRampToValueAtTime(440, t + 0.18);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.18, t + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.masterGain);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.3);
    osc2.stop(t + 0.3);
  }

  public playClutchHeartbeat(): void {
    if (this.tryPlayExternal('heartbeat')) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const t = ctx.currentTime;

    const beat = (offset: number, peakGain: number, freq: number) => {
      if (!this.masterGain) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + offset);
      osc.frequency.exponentialRampToValueAtTime(32, t + offset + 0.16);
      g.gain.setValueAtTime(0.001, t + offset);
      g.gain.linearRampToValueAtTime(peakGain, t + offset + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.18);
      osc.connect(g).connect(this.masterGain);
      osc.start(t + offset);
      osc.stop(t + offset + 0.2);
    };

    beat(0, 0.34, 64);
    beat(0.22, 0.24, 54);
  }

  public playCrowdCheer(intensity: 'normal' | 'huge' = 'normal'): void {
    if (this.tryPlayExternal('cheer')) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain || !this.noiseBuffer) {
      return;
    }

    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dur = intensity === 'huge' ? 1.4 : 0.9;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(750, t);
    filter.frequency.linearRampToValueAtTime(1150, t + dur * 0.35);
    filter.frequency.linearRampToValueAtTime(620, t + dur);
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    const peak = intensity === 'huge' ? 0.24 : 0.15;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  public playRoundWin(positive = true): void {
    if (this.tryPlayExternal('round_win')) return;
    if (!this.canPlaySynth() || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const t = ctx.currentTime;
    const freqs = positive ? [392, 493.88, 587.33] : [349.23, 311.13, 261.63];

    freqs.forEach((f, idx) => {
      if (!this.masterGain) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t + idx * 0.08);
      g.gain.setValueAtTime(0.11, t + idx * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.08 + 0.32);
      osc.connect(g).connect(this.masterGain);
      osc.start(t + idx * 0.08);
      osc.stop(t + idx * 0.08 + 0.35);
    });
  }

  public tickAmbient(
    realDtSec: number,
    state: {
      active: boolean;
      spikePlanted: boolean;
      spikeTimerSec: number;
      clutchActive: boolean;
    },
  ): void {
    if (!state.active) {
      this.spikeBeepCooldownSec = 0;
      this.heartbeatCooldownSec = 0;
      return;
    }

    if (state.spikePlanted && state.spikeTimerSec > 0) {
      this.spikeBeepCooldownSec -= realDtSec;
      if (this.spikeBeepCooldownSec <= 0) {
        this.playSpikeBeep(state.spikeTimerSec);
        this.spikeBeepCooldownSec =
          state.spikeTimerSec > 20
            ? 1.0
            : state.spikeTimerSec > 10
              ? 0.5
              : state.spikeTimerSec > 5
                ? 0.25
                : 0.14;
      }
    }

    if (state.clutchActive) {
      this.heartbeatCooldownSec -= realDtSec;
      if (this.heartbeatCooldownSec <= 0) {
        this.playClutchHeartbeat();
        this.heartbeatCooldownSec = 1.15;
      }
    }
  }
}

export const sharedAudioEngine = new AudioEngine();
