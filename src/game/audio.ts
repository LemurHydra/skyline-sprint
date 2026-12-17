export type SoundName =
  | 'jump'
  | 'roll'
  | 'land'
  | 'coin'
  | 'power'
  | 'shield'
  | 'crash'
  | 'lane'
  | 'click'
  | 'start'
  | 'gameover';

/** Tiny synthesized sound effects. No audio files are needed. */
export class AudioSys {
  muted: boolean;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private coinStep = 0;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
    }
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.42;
      this.master.connect(this.ctx.destination);

      const len = Math.floor(this.ctx.sampleRate * 0.6);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0,
    slideTo?: number,
  ): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noise(dur: number, vol: number, cutoff: number, delay = 0): void {
    const ctx = this.ctx;
    const master = this.master;
    const buffer = this.noiseBuffer;
    if (!ctx || !master || !buffer) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff * 0.3), t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.03);
  }

  play(name: SoundName): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    switch (name) {
      case 'jump':
        this.tone(300, 0.15, 'triangle', 0.2, 0, 640);
        break;
      case 'roll':
        this.noise(0.16, 0.16, 1400);
        this.tone(230, 0.14, 'triangle', 0.12, 0, 130);
        break;
      case 'land':
        this.noise(0.1, 0.18, 500);
        this.tone(130, 0.09, 'sine', 0.18, 0, 70);
        break;
      case 'lane':
        this.tone(470, 0.06, 'triangle', 0.09, 0, 560);
        break;
      case 'coin': {
        const steps = [0, 2, 4, 5, 7];
        const step = steps[this.coinStep % steps.length];
        this.coinStep++;
        const base = 880 * Math.pow(2, step / 12);
        this.tone(base, 0.055, 'sine', 0.15, 0);
        this.tone(base * 1.5, 0.09, 'sine', 0.13, 0.05);
        break;
      }
      case 'power':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.2, i * 0.065));
        break;
      case 'shield':
        this.noise(0.22, 0.2, 2400);
        this.tone(760, 0.28, 'sawtooth', 0.1, 0, 190);
        this.tone(300, 0.32, 'triangle', 0.18, 0.03, 130);
        break;
      case 'crash':
        this.noise(0.42, 0.38, 1000);
        this.tone(190, 0.34, 'sawtooth', 0.2, 0, 45);
        break;
      case 'click':
        this.tone(660, 0.045, 'triangle', 0.1, 0, 760);
        break;
      case 'start':
        [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.18, i * 0.075));
        break;
      case 'gameover':
        [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.17, i * 0.13));
        break;
    }
  }
}
