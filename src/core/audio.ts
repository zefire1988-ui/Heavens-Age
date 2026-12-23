// Tiny synthesized sound engine using WebAudio. No audio files.
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  volume = 0.6;
  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    } catch { this.ctx = null; }
    return this.ctx;
  }
  setVolume(v: number): void { this.volume = v; if (this.master) this.master.gain.value = v; }
  resume(): void { const c = this.ensure(); if (c && c.state === 'suspended') c.resume().catch(() => {}); }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo = 0, delay = 0): void {
    const c = this.ensure(); if (!c || !this.master || vol <= 0) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo > 0) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  private noise(dur: number, vol: number, freq: number, delay = 0): void {
    const c = this.ensure(); if (!c || !this.master || vol <= 0) return;
    const t = c.currentTime + delay;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    const g = c.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
  }

  play(name: string): void {
    if (this.volume <= 0.001) return;
    switch (name) {
      case 'ui': this.tone(620, 0.06, 'triangle', 0.05, 880); break;
      case 'hit': this.noise(0.09, 0.14, 900); this.tone(140, 0.1, 'square', 0.05, 80); break;
      case 'crit': this.noise(0.14, 0.2, 1400); this.tone(420, 0.16, 'triangle', 0.09, 900); break;
      case 'cast': this.tone(330, 0.28, 'sine', 0.08, 880); this.tone(660, 0.22, 'triangle', 0.04, 1320, 0.04); break;
      case 'fire': this.noise(0.3, 0.14, 500); this.tone(110, 0.3, 'sawtooth', 0.05, 60); break;
      case 'heal': this.tone(520, 0.35, 'sine', 0.07, 780); this.tone(780, 0.4, 'sine', 0.05, 1040, 0.1); break;
      case 'shield': this.tone(240, 0.4, 'sine', 0.07, 320); this.tone(480, 0.3, 'triangle', 0.04, 640, 0.05); break;
      case 'pickup': this.tone(880, 0.08, 'triangle', 0.06, 1320); break;
      case 'coin': this.tone(1200, 0.08, 'square', 0.035, 1600); this.tone(1600, 0.1, 'triangle', 0.045, 1900, 0.05); break;
      case 'levelup': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.08, f * 1.01, i * 0.09)); break;
      case 'hammer': this.noise(0.08, 0.24, 2600); this.tone(180, 0.16, 'square', 0.14, 70); this.tone(1320, 0.4, 'triangle', 0.06, 1760, 0.05); break;
      case 'success': [784, 988, 1318, 1568].forEach((f, i) => this.tone(f, 0.45, 'triangle', 0.08, f * 1.02, i * 0.08)); this.noise(0.4, 0.05, 5000, 0.1); break;
      case 'fail': this.tone(260, 0.35, 'sawtooth', 0.07, 110); this.noise(0.25, 0.08, 300); break;
      case 'error': this.tone(160, 0.15, 'square', 0.05, 120); break;
      case 'portal': this.tone(180, 0.6, 'sine', 0.08, 720); this.noise(0.5, 0.05, 1200); break;
      case 'mount': this.tone(200, 0.22, 'sawtooth', 0.05, 420); this.noise(0.18, 0.08, 700); break;
      case 'thunder': this.noise(0.8, 0.2, 180); this.tone(55, 0.7, 'sawtooth', 0.09, 32); break;
      default: this.tone(440, 0.08, 'triangle', 0.045, 550);
    }
  }
}
