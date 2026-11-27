// Procedural Web Audio API sound engine with 0%-100% master volume (music, engines, effects)

class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private musicStarted = false;
  private volumePercent = 75; // Persists while game stays open (0..100)

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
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
    if (this.musicStarted) return;
    this.musicStarted = true;

    // Gentle orbital ambient synth pad (low-CPU two-oscillator chord through lowpass)
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 480;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.045;
    musicFilter.connect(this.musicGain);
    this.musicGain.connect(master);

    const padFreqs = [130.81, 196.0, 261.63]; // C3, G3, C4 calm open fifth space chord
    for (const freq of padFreqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(musicFilter);
      osc.start();
    }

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
    this.engineGain.connect(master);
    this.engineOsc.start();
  }

  public setVolume(percent: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.volumePercent = clamped;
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
    this.musicGain.gain.setTargetAtTime(isPlaying ? 0.055 : 0.025, now, 0.25);
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.14,
    delay = 0,
    slideToFreq?: number,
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
    gain.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playCameraSwitch() {
    this.playTone(520, 0.08, 'triangle', 0.1, 0, 760);
  }

  public playMenuMove() {
    this.playTone(380, 0.05, 'sine', 0.07, 0);
  }

  public playCapsulePickup() {
    this.playTone(587.33, 0.12, 'sine', 0.14, 0);
    this.playTone(880, 0.18, 'sine', 0.14, 0.07);
  }

  public playRingPass() {
    this.playTone(440, 0.1, 'triangle', 0.12, 0, 660);
    this.playTone(659.25, 0.16, 'triangle', 0.12, 0.06, 987.77);
  }

  public playSatelliteRescue() {
    this.playTone(523.25, 0.15, 'sine', 0.14, 0);
    this.playTone(659.25, 0.15, 'sine', 0.14, 0.09);
    this.playTone(783.99, 0.18, 'sine', 0.14, 0.18);
    this.playTone(1046.5, 0.28, 'sine', 0.16, 0.27);
  }

  public playShieldBump() {
    this.playTone(220, 0.18, 'triangle', 0.14, 0, 110);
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
