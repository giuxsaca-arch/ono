// Tutti i suoni sono sintetizzati al volo: nessun campione, nessuna latenza di caricamento.
export class Sound {
  constructor() {
    this.volume = 0.7;
    this.loops = new Map();
  }

  unlock() {
    if (!this.context) {
      const context = new AudioContext({ latencyHint: 'interactive' });
      this.context = context;
      this.master = context.createGain();
      this.master.gain.value = this.volume;
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.002;
      this.master.connect(limiter).connect(context.destination);
      const length = context.sampleRate * 2;
      this.noiseBuffer = context.createBuffer(1, length, context.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    this.context.resume();
  }

  setVolume(value) {
    this.volume = value;
    if (this.master) this.master.gain.value = value;
  }

  envelope(peak, attack, decay, at = 0) {
    const gain = this.context.createGain();
    const start = this.context.currentTime + at;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
    gain.connect(this.master);
    return gain;
  }

  tone(from, to, duration, { type = 'sine', gain = 0.4, attack = 0.002, at = 0 } = {}) {
    if (!this.context) return;
    const oscillator = this.context.createOscillator();
    const start = this.context.currentTime + at;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + duration);
    oscillator.connect(this.envelope(gain, attack, duration, at));
    oscillator.start(start);
    oscillator.stop(start + duration + 0.05);
  }

  noise(duration, { gain = 0.4, from = 2000, to = 400, q = 0.8, type = 'bandpass', attack = 0.002, at = 0 } = {}) {
    if (!this.context) return;
    const source = this.context.createBufferSource();
    const start = this.context.currentTime + at;
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), start + duration);
    source.connect(filter).connect(this.envelope(gain, attack, duration, at));
    source.start(start, Math.random());
    source.stop(start + duration + 0.05);
  }

  play(name, k = 1) {
    if (!this.context) return;
    const sounds = {
      swing: () => this.noise(0.09, { from: 1800, to: 500, gain: 0.16 * k }),
      hit: () => {
        this.tone(190, 48, 0.13, { gain: 0.7 * k });
        this.noise(0.05, { from: 3200, to: 900, gain: 0.4 * k });
      },
      heavy: () => {
        this.tone(150, 30, 0.42, { gain: 1 * k });
        this.noise(0.28, { from: 2400, to: 120, gain: 0.7 * k });
      },
      shot: () => {
        this.noise(0.045, { from: 5200, to: 1500, gain: 0.32 * k });
        this.tone(520, 130, 0.05, { type: 'square', gain: 0.09 * k });
      },
      laser: () => this.tone(1900, 240, 0.16, { type: 'sawtooth', gain: 0.17 * k }),
      blink: () => {
        this.tone(300, 2600, 0.09, { type: 'triangle', gain: 0.3 });
        this.tone(2400, 180, 0.16, { type: 'triangle', gain: 0.2, at: 0.08 });
      },
      boom: () => {
        this.tone(110, 24, 0.7, { gain: 1 * k });
        this.noise(0.6, { from: 1600, to: 60, type: 'lowpass', gain: 0.9 * k });
      },
      jump: () => this.tone(220, 900, 0.22, { type: 'triangle', gain: 0.28 }),
      parry: () => {
        this.tone(2200, 2100, 0.28, { type: 'triangle', gain: 0.35 });
        this.tone(3310, 3300, 0.2, { gain: 0.2 });
      },
      ice: () => this.noise(0.16, { from: 7500, to: 3800, gain: 0.25, q: 4 }),
      cast: () => {
        this.tone(170, 620, 0.16, { type: 'triangle', gain: 0.24 });
        this.noise(0.18, { from: 700, to: 3400, gain: 0.16 });
      },
      discover: () => [523, 659, 784, 1175].forEach((f, i) => this.tone(f, f, 0.5, { type: 'triangle', gain: 0.22, at: i * 0.075 })),
      alert: () => [880, 1175].forEach((f, i) => this.tone(f, f, 0.12, { type: 'square', gain: 0.1, at: i * 0.1 })),
      gong: () => [110, 163, 271, 393].forEach((f, i) => this.tone(f, f * 0.985, 2.2 - i * 0.35, { gain: 0.34 / (i + 1) })),
      ui: () => this.tone(420, 300, 0.05, { type: 'square', gain: 0.06 }),
    };
    sounds[name]?.();
  }

  // Suoni sostenuti legati a un potere: loop(key, tipo) crea, level() modula, end() sfuma.
  loop(key, kind) {
    if (!this.context || this.loops.has(key)) return;
    const recipe = {
      sxiu: { oscillators: [['sawtooth', 74], ['square', 111]], noise: 900, gain: 0.3 },
      wow: { oscillators: [['sawtooth', 55], ['triangle', 82]], noise: 420, gain: 0.22 },
      brr: { oscillators: [['square', 27]], noise: 160, gain: 0.5 },
      mmm: { oscillators: [['sine', 196], ['sine', 294]], noise: 0, gain: 0.1 },
      zzz: { oscillators: [['sawtooth', 98], ['sawtooth', 103]], noise: 4200, gain: 0.16 },
      iii: { oscillators: [['triangle', 1320], ['triangle', 1337]], noise: 0, gain: 0.1 },
      fff: { oscillators: [], noise: 650, gain: 0.35 },
      wind: { oscillators: [], noise: 260, gain: 0.05 },
    }[kind];
    if (!recipe) return;
    const { context } = this;
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    const nodes = recipe.oscillators.map(([type, frequency]) => {
      const oscillator = context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      oscillator.connect(gain);
      oscillator.start();
      return oscillator;
    });
    if (recipe.noise) {
      const source = context.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = recipe.noise;
      filter.Q.value = 0.6;
      source.connect(filter).connect(gain);
      source.start();
      nodes.push(source);
    }
    this.loops.set(key, { gain, nodes, peak: recipe.gain });
    this.level(key, 0.6);
  }

  level(key, value) {
    const loop = this.loops.get(key);
    if (loop) loop.gain.gain.setTargetAtTime(loop.peak * (0.35 + value * 0.9), this.context.currentTime, 0.03);
  }

  end(key) {
    const loop = this.loops.get(key);
    if (!loop) return;
    this.loops.delete(key);
    loop.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.05);
    loop.nodes.forEach((node) => node.stop(this.context.currentTime + 0.35));
  }

  endAll() {
    for (const key of [...this.loops.keys()]) this.end(key);
  }
}
