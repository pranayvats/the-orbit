// Procedural Web Audio API sound engine with 0%-100% master volume (music, engines, effects)

export type MusicTrack = 'trail' | 'pulse' | 'off' | 'local';

class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private effectsBus: GainNode | null = null;
  private ringBus: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private mix = { music: 60, effects: 75, ring: 85 };
  private track: MusicTrack = 'trail';
  private localPlayer: HTMLAudioElement | null = null;
  private localURL: string | null = null;
  private nextBeat = 0;
  private beat = 0;
  private volumePercent = 75; // Persists while game stays open (0..100)

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || document.hidden) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volumePercent / 100;
      this.masterGain.connect(this.ctx.destination);

      this.setupAmbientAndEngine(this.ctx, this.masterGain);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private setupAmbientAndEngine(ctx: AudioContext, master: GainNode) {
    this.musicGain = ctx.createGain();
    this.effectsBus = ctx.createGain();
    this.ringBus = ctx.createGain();
    this.engineBus = ctx.createGain();
    this.musicGain.connect(master);
    this.effectsBus.connect(master);
    this.ringBus.connect(master);
    this.engineBus.connect(this.effectsBus);
    this.applyMix();
    this.nextBeat = ctx.currentTime;
    // Smooth spacecraft thruster rumble (scales with acceleration & braking)
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 180;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 56;
    this.engineOsc.connect(engineFilter);
    engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.engineBus);
    this.engineOsc.start();
  }

  public setMix(channel: keyof SoundManager['mix'], value: number) {
    this.mix[channel] = Math.max(0, Math.min(100, value));
    this.applyMix();
  }

  private applyMix() {
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.musicGain?.gain.setTargetAtTime(this.mix.music / 100, now, 0.04);
      this.effectsBus?.gain.setTargetAtTime(this.mix.effects / 100, now, 0.04);
      this.ringBus?.gain.setTargetAtTime(this.mix.ring / 100, now, 0.04);
    }
    if (this.localPlayer) this.localPlayer.volume = this.mix.music * this.volumePercent / 10000;
  }

  public getSettings() {
    return { ...this.mix, track: this.track };
  }

  public async chooseTrack(track: MusicTrack, file?: File) {
    this.ensureContext();
    this.localPlayer?.pause();
    if (this.localURL) URL.revokeObjectURL(this.localURL);
    this.localPlayer = null;
    this.localURL = null;
    this.track = track;
    this.beat = 0;
    if (track === 'local' && file) {
      const url = URL.createObjectURL(file);
      const player = new Audio(url);
      this.localURL = url;
      this.localPlayer = player;
      player.loop = true;
      this.applyMix();
      try { await player.play(); } catch {
        if (this.localPlayer === player) {
          this.localPlayer = null;
          URL.revokeObjectURL(url);
          this.localURL = null;
          this.track = 'off';
        }
        return false;
      }
    }
    return true;
  }

  public setVolume(percent: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.volumePercent = clamped;
    this.applyMix();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(clamped / 100, this.ctx.currentTime, 0.03);
    }
  }

  public getVolume(): number {
    return this.volumePercent;
  }

  public unlockAudio() {
    this.ensureContext();
  }

  public setHidden(hidden: boolean) {
    if (hidden) {
      this.localPlayer?.pause();
      void this.ctx?.suspend().catch(() => {});
    } else {
      void this.ctx?.resume().catch(() => {});
      void this.localPlayer?.play().catch(() => {});
    }
  }

  public dispose() {
    this.localPlayer?.pause();
    if (this.localURL) URL.revokeObjectURL(this.localURL);
    this.localPlayer = this.localURL = null;
    if (this.track === 'local') this.track = 'trail';
    void this.ctx?.close().catch(() => {});
    this.ctx = this.engineOsc = this.engineGain = this.masterGain = null;
    this.musicGain = this.effectsBus = this.ringBus = this.engineBus = null;
  }

  public updateEngineAndMusic(
    thrustIntensity: number, // 0..1 combined thrust/brake intensity
    isPlaying: boolean,
  ) {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const targetEngine = isPlaying ? 0.015 + Math.min(1, thrustIntensity) * 0.07 : 0.0;
    const targetFreq = 52 + Math.min(1, thrustIntensity) * 44;
    this.engineGain.gain.setTargetAtTime(targetEngine, now, 0.06);
    this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
    if (this.ctx.state !== 'running' || now < this.nextBeat) return;
    this.nextBeat = now + (this.track === 'pulse' ? 0.28 : 0.36);
    if (this.track === 'off' || this.track === 'local' || this.mix.music === 0) return;
    const melody = this.track === 'pulse'
      ? [72, 76, 79, 83, 81, 79, 76, 74, 69, 72, 76, 79, 77, 76, 72, 71]
      : [72, 76, 79, 76, 74, 77, 81, 77, 69, 72, 76, 72, 71, 74, 79, 74];
    // Leave space at the end of a phrase and vary the next octave.
    const phrase = Math.floor(this.beat / melody.length);
    const note = melody[this.beat % melody.length] - (phrase % 2 ? 12 : 0);
    if (this.beat % 8 === 7) { this.beat++; return; }
    const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
    this.playTone(hz(note), 0.43, 'sine', isPlaying ? 0.049 : 0.032, 0, undefined, 'music');
    if (this.beat % 4 === 0) this.playTone(hz(note - 24), 0.8, 'triangle', 0.046, 0, undefined, 'music');
    this.beat++;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.14,
    delay = 0,
    slideToFreq?: number,
    channel: 'effects' | 'ring' | 'music' = 'effects',
  ) {
    if (this.volumePercent <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideToFreq) {
      osc.frequency.exponentialRampToValueAtTime(slideToFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect((channel === 'ring' ? this.ringBus : channel === 'music' ? this.musicGain : this.effectsBus) ?? this.masterGain);

    osc.onended = () => { osc.disconnect(); gain.disconnect(); };
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playCameraSwitch() {
    this.playTone(520, 0.08, 'triangle', 0.065, 0, 760);
    this.playTone(920, 0.09, 'sine', 0.035, 0.04, 620);
  }

  public playMenuMove() {
    this.playTone(380, 0.05, 'sine', 0.07, 0);
  }

  public playCapsulePickup() {
    this.playTone(587.33, 0.12, 'sine', 0.14, 0);
    this.playTone(880, 0.18, 'sine', 0.11, 0.07);
    this.playTone(1174.66, 0.25, 'triangle', 0.07, 0.13);
  }

  public playRingPass() {
    // A gentle launch-like sweep and bright confirmation, both on the ring bus.
    this.playTone(160, 0.23, 'sine', 0.065, 0, 350, 'ring');
    [659.25, 783.99, 1046.5].forEach((note, index) => {
      this.playTone(note, 0.26 + index * 0.08, 'sine', 0.095, index * 0.07, undefined, 'ring');
      this.playTone(note * 2, 0.15, 'sine', 0.025, index * 0.07, undefined, 'ring');
    });
  }

  public playSatelliteRescue() {
    this.playTone(523.25, 0.15, 'sine', 0.14, 0);
    this.playTone(659.25, 0.15, 'sine', 0.14, 0.09);
    this.playTone(783.99, 0.18, 'sine', 0.14, 0.18);
    this.playTone(1046.5, 0.28, 'sine', 0.16, 0.27);
  }

  public playShieldBump() {
    this.playTone(220, 0.18, 'triangle', 0.105, 0, 110);
    this.playTone(95, 0.22, 'sine', 0.06, 0, 48);
  }

  public playMatchStart() {
    this.playTone(440, 0.12, 'triangle', 0.12, 0);
    this.playTone(554.37, 0.12, 'triangle', 0.12, 0.12);
    this.playTone(659.25, 0.24, 'triangle', 0.14, 0.24);
  }

  public playMatchFinish() {
    this.playTone(523.25, 0.16, 'triangle', 0.14, 0);
    this.playTone(659.25, 0.16, 'triangle', 0.14, 0.14);
    this.playTone(783.99, 0.16, 'triangle', 0.14, 0.28);
    this.playTone(1046.5, 0.4, 'triangle', 0.16, 0.42);
  }
}

export const soundManager = new SoundManager();

