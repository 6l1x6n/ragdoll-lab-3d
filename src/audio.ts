/**
 * Tiny procedural audio kit: no samples, no network, no assets.
 * Everything is synthesized with WebAudio after the first click.
 */
export class AudioFX {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambient: GainNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  enabled = true;

  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.52 : 0;
    this.master.connect(this.ctx.destination);
    this.noiseBuffer = this.makeNoiseBuffer(1.2);
    this.startAmbient();
    void this.ctx.resume();
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(value ? 0.52 : 0, this.ctx.currentTime, 0.04);
    }
  }

  private makeNoiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private startAmbient(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;

    const bus = ctx.createGain();
    bus.gain.value = 0.16;
    bus.connect(this.master);
    this.ambient = bus;

    // Low room hum.
    const hum = ctx.createOscillator();
    const humGain = ctx.createGain();
    hum.type = 'sine';
    hum.frequency.value = 54;
    humGain.gain.value = 0.12;
    hum.connect(humGain).connect(bus);
    hum.start();

    const hum2 = ctx.createOscillator();
    const hum2Gain = ctx.createGain();
    hum2.type = 'triangle';
    hum2.frequency.value = 81.5;
    hum2Gain.gain.value = 0.035;
    hum2.connect(hum2Gain).connect(bus);
    hum2.start();

    // Filtered air / ventilation.
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    filter.Q.value = 0.7;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.055;
    noise.connect(filter).connect(noiseGain).connect(bus);
    noise.start();
    this.ambientFilter = filter;

    // Slow LFO on the air filter.
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 45;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    gain: number,
    slide = 0,
    delay = 0,
  ): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + duration);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  private noise(duration = 0.14, gain = 0.08, lowpass = 0, delay = 0): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || !this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = lowpass ? 'lowpass' : 'highpass';
    filter.frequency.value = lowpass || 900;
    filter.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  impact(force: number): void {
    if (!this.enabled) return;
    const strength = Math.min(1, Math.max(0.12, force / 9000));
    this.noise(0.09 + strength * 0.12, 0.06 + strength * 0.16, 420);
    this.tone(95 - strength * 30, 0.12 + strength * 0.16, 'sine', 0.05 + strength * 0.08, -45);
    if (strength > 0.55) this.tone(180, 0.08, 'square', 0.018, -80);
  }

  squish(): void {
    this.noise(0.12, 0.06, 260);
    this.tone(140, 0.1, 'sawtooth', 0.018, -50);
  }

  shot(): void {
    this.noise(0.12, 0.10, 0);
    this.tone(120, 0.14, 'square', 0.05, -70);
    this.tone(300, 0.05, 'sine', 0.025, 90);
  }

  grab(): void {
    this.tone(240, 0.12, 'triangle', 0.035, 160);
  }

  release(): void {
    this.tone(380, 0.1, 'sine', 0.03, -110);
  }

  whoosh(): void {
    this.noise(0.22, 0.045, 0);
    this.tone(80, 0.18, 'sine', 0.02, 40);
  }

  ui(): void {
    this.tone(720, 0.05, 'sine', 0.025, 80);
  }

  slow(on: boolean): void {
    if (!this.ctx || !this.ambientFilter) return;
    this.ambientFilter.frequency.setTargetAtTime(on ? 90 : 180, this.ctx.currentTime, 0.2);
    this.tone(on ? 220 : 440, 0.18, 'sine', 0.025, on ? -80 : 80);
  }

  drop(): void {
    this.tone(520, 0.12, 'triangle', 0.04, 200);
    this.noise(0.15, 0.04, 0);
  }
}
