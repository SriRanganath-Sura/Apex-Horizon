/**
 * Zero-dependency Web Audio API racing sound synthesizer.
 * Features dynamic engine RPM pitch-shifting, turbo blow-off valve hiss,
 * tire screech filtered noise, nitro afterburner roar, collision thuds,
 * countdown/checkpoint tones, rain ambiance, and distant thunder.
 */
export class RacingAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private masterVol = 0.7;
  private sfxVol = 0.85;
  private initialized = false;
  private thunderTimer = 6;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVol;
      this.masterGain.connect(this.ctx.destination);

      // Shared white-noise buffer (2 seconds looped)
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Engine harmonic pair (sawtooth + sub triangle)
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 320;
      this.engineFilter.Q.value = 2.2;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 65;

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 32.5;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Tire screech bandpass noise loop
      const screechSrc = this.ctx.createBufferSource();
      screechSrc.buffer = this.noiseBuffer;
      screechSrc.loop = true;
      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1850;
      this.screechFilter.Q.value = 6.5;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      screechSrc.start();

      // Nitro whoosh noise loop
      const nitroSrc = this.ctx.createBufferSource();
      nitroSrc.buffer = this.noiseBuffer;
      nitroSrc.loop = true;
      const nitroFilter = this.ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 460;
      nitroFilter.Q.value = 1.1;
      this.nitroGain = this.ctx.createGain();
      this.nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.masterGain);
      nitroSrc.start();

      // Rain ambient noise loop
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.noiseBuffer;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'highpass';
      rainFilter.frequency.value = 950;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      this.initialized = true;
    } catch {
      // Audio unavailable (headless / restricted context)
    }
  }

  public setVolumes(master: number, sfx: number): void {
    this.masterVol = Math.max(0, Math.min(1, master));
    this.sfxVol = Math.max(0, Math.min(1, sfx));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.masterVol,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.masterVol,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public silenceLoops(): void {
    if (!this.ctx || !this.engineGain || !this.screechGain || !this.nitroGain || !this.rainGain) {
      return;
    }
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.08);
    this.screechGain.gain.setTargetAtTime(0, t, 0.06);
    this.nitroGain.gain.setTargetAtTime(0, t, 0.06);
    this.rainGain.gain.setTargetAtTime(0, t, 0.15);
  }

  public update(params: {
    active: boolean;
    rpm: number;
    speedKmh: number;
    driftSlip: number;
    isNitro: boolean;
    rainIntensity: number;
    dt: number;
  }): void {
    if (!this.initialized || !this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.screechGain || !this.screechFilter || !this.nitroGain || !this.rainGain) {
      return;
    }
    if (!params.active) {
      this.silenceLoops();
      return;
    }

    const t = this.ctx.currentTime;
    const baseFreq = 58 + params.rpm * 195 + Math.min(params.speedKmh * 0.25, 45);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(
      260 + params.rpm * 1450 + (params.isNitro ? 650 : 0),
      t,
      0.06
    );
    this.engineGain.gain.setTargetAtTime(
      (0.09 + params.rpm * 0.08) * this.sfxVol,
      t,
      0.06
    );

    const screechAmt = Math.max(0, Math.min(1, (params.driftSlip - 0.18) * 1.35));
    this.screechGain.gain.setTargetAtTime(screechAmt * 0.11 * this.sfxVol, t, 0.04);
    this.screechFilter.frequency.setTargetAtTime(1600 + screechAmt * 650, t, 0.05);

    this.nitroGain.gain.setTargetAtTime(
      params.isNitro ? 0.18 * this.sfxVol : 0,
      t,
      0.05
    );

    this.rainGain.gain.setTargetAtTime(
      params.rainIntensity * 0.06 * this.sfxVol,
      t,
      0.25
    );

    if (params.rainIntensity > 0.5) {
      this.thunderTimer -= params.dt;
      if (this.thunderTimer <= 0) {
        this.thunderTimer = 11 + Math.random() * 14;
        this.playThunder();
      }
    }
  }

  public playTurboBlowOff(): void {
    if (!this.initialized || !this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(3200, t);
    filter.frequency.exponentialRampToValueAtTime(1200, t + 0.22);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.08 * this.sfxVol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.25);
  }

  public playCollision(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const amt = Math.max(0.1, Math.min(1, intensity));
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(135, t);
    osc.frequency.exponentialRampToValueAtTime(36, t + 0.16);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(amt * 0.28 * this.sfxVol, t);
    oGain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(oGain);
    oGain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.2);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 950;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(amt * 0.16 * this.sfxVol, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.16);
  }

  public playBeep(freq: number, duration = 0.12, gainAmt = 0.12): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainAmt * this.sfxVol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  public playCheckpoint(): void {
    this.playBeep(660, 0.09, 0.08);
    setTimeout(() => this.playBeep(880, 0.11, 0.09), 65);
  }

  public playLapComplete(): void {
    this.playBeep(523.25, 0.12, 0.1);
    setTimeout(() => this.playBeep(659.25, 0.12, 0.1), 85);
    setTimeout(() => this.playBeep(783.99, 0.2, 0.12), 170);
  }

  public playFinishFanfare(won: boolean): void {
    const notes = won ? [523.25, 659.25, 783.99, 1046.5] : [440, 392, 349.23];
    notes.forEach((n, i) => {
      setTimeout(() => this.playBeep(n, 0.26, 0.12), i * 130);
    });
  }

  private playThunder(): void {
    if (!this.initialized || !this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, t);
    filter.frequency.exponentialRampToValueAtTime(48, t + 1.8);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11 * this.sfxVol, t + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 2.4);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
