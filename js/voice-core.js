// Riconoscitore di versi in tempo reale. Nessuna rete neurale, nessun cloud: analizza
// un frame ogni 256 campioni (~5 ms) e decide appena il suono è inequivocabile.
// Gira identico nell'AudioWorklet del gioco e nei test Node.
//
// emit() riceve:
//   {type:'verso', id, latency, loud, f0, sig?}   colpo istantaneo
//   {type:'start'|'hold'|'stop', id, loud, f0}    potere sostenuto finché dura il suono
//   {type:'charge', ms}                           sibilante lunga: energia che si accumula
//   {type:'frame', ...}                           telemetria per l'HUD

const FFT_SIZE = 512;
const HOP = 256;
const DECIMATION = 4;
const PITCH_WINDOW = 360;
const MAX_LAG = 170;
const MIN_LAG = 11;
const BAND_EDGES = [90, 350, 800, 1500, 2700, 4200, 7000, 12000];
const db = (x) => 10 * Math.log10(x + 1e-14);

class RealSpectrum {
  constructor(size) {
    this.size = size;
    this.re = new Float32Array(size);
    this.im = new Float32Array(size);
    this.power = new Float32Array(size / 2);
    this.window = new Float32Array(size);
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    this.reverse = new Uint16Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) {
      this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.reverse[i] = r;
    }
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
  }

  run(ring, end) {
    const { size, re, im } = this;
    const mask = ring.length - 1;
    for (let i = 0; i < size; i++) {
      re[this.reverse[i]] = ring[(end - size + i) & mask] * this.window[i];
      im[i] = 0;
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (half * 2);
      for (let start = 0; start < size; start += half * 2) {
        for (let k = 0; k < half; k++) {
          const c = this.cos[k * step];
          const s = this.sin[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    for (let i = 0; i < size / 2; i++) {
      this.power[i] = (re[i] * re[i] + im[i] * im[i]) / (size * size);
    }
    return this.power;
  }
}

// Conta le oscillazioni di un segnale (in dB) con isteresi e controlla che il loro ritmo
// stia in una finestra: ~3-9 Hz per "wowowo", ~16-45 Hz per "brrrr".
class Oscillation {
  constructor(depth, minHalf, maxHalf) {
    Object.assign(this, { depth, minHalf, maxHalf });
    this.reset();
  }

  reset() {
    this.direction = 0;
    this.extreme = null;
    this.extremeAt = 0;
    this.lastTurn = -1e9;
    this.count = 0;
  }

  push(value, now) {
    if (this.extreme === null) {
      this.extreme = value;
      this.extremeAt = now;
      return;
    }
    const delta = value - this.extreme;
    if (this.direction === 0) {
      if (Math.abs(delta) > this.depth) {
        this.direction = Math.sign(delta);
        this.extreme = value;
        this.extremeAt = now;
      }
      return;
    }
    if (delta * this.direction > 0) {
      this.extreme = value;
      this.extremeAt = now;
    } else if (Math.abs(delta) > this.depth) {
      const half = this.extremeAt - this.lastTurn;
      const inRange = half >= this.minHalf && half <= this.maxHalf;
      this.count = inRange ? this.count + 1 : 1;
      this.lastTurn = this.extremeAt;
      this.direction = -this.direction;
      this.extreme = value;
      this.extremeAt = now;
    }
    if (now - this.lastTurn > this.maxHalf * 1.7) this.count = 0;
  }
}

export class VoiceCore {
  constructor(sampleRate, emit) {
    this.sampleRate = sampleRate;
    this.emit = emit;
    this.hopMs = (HOP / sampleRate) * 1000;
    this.ring = new Float32Array(4096);
    this.slow = new Float32Array(1024);
    this.written = 0;
    this.slowWritten = 0;
    this.accumulator = 0;
    this.pending = 0;
    this.spectrum = new RealSpectrum(FFT_SIZE);
    const binHz = sampleRate / FFT_SIZE;
    this.binHz = binHz;
    this.bandBins = BAND_EDGES.map((hz) => Math.max(1, Math.min(255, Math.round(hz / binHz))));
    this.bands = new Float32Array(7);
    this.noise = new Float32Array(7).fill(1e-9);
    this.noiseDb = -70;
    this.frames = 0;
    this.sensitivity = 12;
    this.voicePeak = -28;
    this.now = 0;
    this.envHistory = [-90, -90, -90, -90, -90, -90];
    this.shapeMid = 0;
    this.centre = 300;
    this.shapeTop = 0;
    this.shapeSh = 0;
    this.syllable = null;
    this.silence = 99;
    this.lastOnset = -1e9;
    this.quickOnsets = 0;
    this.wow = new Oscillation(3.2, 45, 260);
    this.wowTone = new Oscillation(3.4, 45, 260);
    this.trill = new Oscillation(3.0, 10, 33);
    this.smoothEnv = -90;
    this.smoothTone = 0;
    this.f0 = 0;
    this.voicing = 0;
  }

  setSensitivity(value) {
    this.sensitivity = value;
  }

  process(samples) {
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      this.ring[this.written & 4095] = x;
      this.written++;
      this.accumulator += x;
      if (this.written % DECIMATION === 0) {
        this.slow[this.slowWritten & 1023] = this.accumulator / DECIMATION;
        this.slowWritten++;
        this.accumulator = 0;
      }
      if (++this.pending === HOP) {
        this.pending = 0;
        this.analyse();
      }
    }
  }

  measurePitch() {
    const { slow, slowWritten } = this;
    const at = (i) => slow[(slowWritten - PITCH_WINDOW + i) & 1023];
    const scratch = this.pitchScratch || (this.pitchScratch = new Float32Array(PITCH_WINDOW));
    let mean = 0;
    for (let i = 0; i < PITCH_WINDOW; i++) {
      scratch[i] = at(i);
      mean += scratch[i];
    }
    mean /= PITCH_WINDOW;
    for (let i = 0; i < PITCH_WINDOW; i++) scratch[i] -= mean;
    const correlation = this.correlation || (this.correlation = new Float32Array(MAX_LAG + 2));
    let best = 0;
    for (let lag = MIN_LAG - 1; lag <= MAX_LAG + 1; lag++) {
      let cross = 0;
      let e1 = 1e-12;
      let e2 = 1e-12;
      for (let i = 0; i < PITCH_WINDOW - lag; i++) {
        const a = scratch[i];
        const b = scratch[i + lag];
        cross += a * b;
        e1 += a * a;
        e2 += b * b;
      }
      correlation[lag] = cross / Math.sqrt(e1 * e2);
    }
    let chosen = 0;
    for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
      const c = correlation[lag];
      if (c > correlation[lag - 1] && c >= correlation[lag + 1] && c > best) best = c;
    }
    for (let lag = MIN_LAG; lag <= MAX_LAG && best > 0; lag++) {
      const c = correlation[lag];
      if (c > correlation[lag - 1] && c >= correlation[lag + 1] && c > best * 0.9) {
        const l = correlation[lag - 1];
        const r = correlation[lag + 1];
        chosen = lag + (0.5 * (l - r)) / (l - 2 * c + r || 1);
        break;
      }
    }
    this.voicing = best;
    this.f0 = chosen ? this.sampleRate / DECIMATION / chosen : 0;
  }

  analyse() {
    const { bands, noise, bandBins } = this;
    this.now += this.hopMs;
    this.frames++;
    const power = this.spectrum.run(this.ring, this.written);
    for (let b = 0; b < 7; b++) {
      let sum = 0;
      for (let k = bandBins[b]; k < bandBins[b + 1]; k++) sum += power[k];
      // Media breve: toglie il battito tra finestra e periodo delle voci gravi.
      const fresh = !this.syllable || this.syllable.frames < 2;
      bands[b] = fresh ? sum : bands[b] * 0.5 + sum * 0.5;
    }

    // Inviluppo veloce sugli ultimi 256 campioni, senza offset continuo.
    let mean = 0;
    let energy = 0;
    for (let i = 1; i <= HOP; i++) mean += this.ring[(this.written - i) & 4095];
    mean /= HOP;
    for (let i = 1; i <= HOP; i++) {
      const x = this.ring[(this.written - i) & 4095] - mean;
      energy += x * x;
    }
    const env = db(energy / HOP);

    // Rumore di fondo: si adatta solo fuori dai versi.
    const warming = this.frames < 60;
    const quiet = !this.syllable;
    if (warming || quiet) {
      const rate = warming ? 0.15 : 0.01;
      const target = Math.min(env, warming ? env : this.noiseDb + 8);
      this.noiseDb += (target - this.noiseDb) * (target < this.noiseDb ? 0.08 : rate);
      for (let b = 0; b < 7; b++) {
        noise[b] += (bands[b] - noise[b]) * (bands[b] < noise[b] ? 0.08 : rate);
      }
    }
    this.noiseDb = Math.max(-82, this.noiseDb);
    if (this.frames < 20) return;

    const gate = Math.max(this.noiseDb + this.sensitivity, -62);
    const frame = this.describe(power, env, gate);
    this.track(frame, env, gate);

    if (this.frames % 2 === 0) {
      this.emit({
        type: 'frame',
        label: frame.label,
        loud: this.loudness(env, gate),
        level: env,
        gate,
        f0: frame.voiced ? this.f0 : 0,
        bright: frame.tone,
        bands: Array.from(bands, (p, b) => Math.max(0, db(p) - db(noise[b]))),
      });
    }
  }

  loudness(env, gate) {
    const floor = Math.max(gate, this.voicePeak - 30);
    return Math.max(0, Math.min(1, (env - floor) / Math.max(12, this.voicePeak - floor)));
  }

  describe(power, env, gate) {
    const { bands, noise } = this;
    const n = this.net || (this.net = new Float32Array(7));
    let total = 1e-14;
    for (let b = 0; b < 7; b++) {
      n[b] = Math.max(1e-14, bands[b] - noise[b] * 1.5);
      total += n[b];
    }
    const active = env > gate;
    if (active) this.measurePitch();
    else this.voicing = 0;

    const low = n[0] + n[1] + n[2] + n[3];
    const high = n[4] + n[5] + n[6];
    const hiss = db(high) - db(low);
    const top = db(n[5] + n[6]) - db(low);
    const lowShare = db(n[0] + n[1]) - db(total);
    const voicedLow = this.voicing > 0.45 && lowShare > -17;
    const buzzing = this.syllable?.lastLabel === 'Z' ? 4 : 0;
    const sibilant = hiss > -1 || (hiss > -11 - buzzing && top > -14 - buzzing);

    let peakBin = 2;
    for (let k = 3; k < 86; k++) if (power[k] > power[peakBin]) peakBin = k;
    const peakPower = power[peakBin - 1] + power[peakBin] + power[peakBin + 1];
    const peakHz = peakBin * this.binHz;
    const whistle = active && peakHz > 650 && peakHz < 3800 && peakPower / total > 0.9
      && db(n[0] + n[1]) - db(total) < -24;

    const voiced = this.voicing > 0.5 && !(hiss > -1);
    // tone: chiarezza del timbro, negativo = scuro (u/m), positivo = aperto o chiaro
    const tone = db(n[2] + n[3] + n[4]) - db(n[0] + n[1]);
    const front = db(n[3] + n[4]) - db(n[2]);
    let weighted = 0;
    let weight = 1e-14;
    const lastLow = Math.round(1700 / this.binHz);
    for (let k = 1; k <= lastLow; k++) {
      weighted += power[k] * k * this.binHz;
      weight += power[k];
    }
    const freshCentre = !this.syllable || this.syllable.frames < 2;
    this.centre += (weighted / weight - this.centre) * (freshCentre ? 1 : 0.45);
    const body = db(n[1] + n[2] + n[3]) - db(n[0]);

    // Densità per Hz: separa S (picco in alto), SH (picco a 2.5-5 kHz) e soffio (piatto).
    const blend = !this.syllable || this.syllable.frames < 2 ? 1 : 0.3;
    this.shapeMid += (db(n[3] / 1200) - this.shapeMid) * blend;
    this.shapeSh += (db(n[4] / 1500) - this.shapeSh) * blend;
    this.shapeTop += (db((n[5] + n[6]) / 7800) - this.shapeTop) * blend;
    const dMid = this.shapeMid;
    const dSh = this.shapeSh;
    const dS = this.shapeTop;
    let fricative = 'F';
    if (sibilant && Math.max(dSh, dS) - dMid > 4.5) fricative = dSh > dS + 2.5 ? 'X' : 'S';

    let label = '-';
    if (active) {
      if (whistle) label = 'W';
      else if (sibilant && voicedLow) label = 'Z';
      else if (sibilant) label = fricative;
      else if (!voiced && this.voicing < 0.4) label = 'F';
      else if (front > 3 && tone > -28) label = db(n[1]) - db(n[0]) > 1 ? 'E' : 'I';
      else if (body < -13) label = 'M';
      else if (this.centre > 640) label = 'A';
      else label = db(n[1]) - db(n[0]) > -4 ? 'O' : 'U';
    }
    return { active, label, voiced, tone, hiss, sibilant, whistle, lowShare, front, body, top, bands: n };
  }

  open(fast) {
    this.syllable = {
      start: this.now - this.hopMs,
      fast,
      early: null,
      mode: null,
      done: false,
      peak: -99,
      counts: {},
      frames: 0,
      sibilantMs: 0,
      buzzMs: 0,
      shMs: 0,
      breathMs: 0,
      voicedMs: 0,
      voicedRun: 0,
      darkRun: 0,
      darkLead: 0,
      brightMs: 0,
      openMs: 0,
      nasalRun: 0,
      whistleMs: 0,
      pitch: [],
      charging: false,
      modeGap: 0,
    };
    this.wow.reset();
    this.wowTone.reset();
  }

  elapsed() {
    return this.now - this.syllable.start;
  }

  fire(id, extra) {
    this.syllable.last = id;
    this.emit({
      type: 'verso',
      id,
      latency: this.elapsed(),
      loud: this.loudness(this.syllable.peak, this.gate),
      f0: this.f0,
      ...extra,
    });
  }

  begin(id) {
    const s = this.syllable;
    s.mode = id;
    s.modeGap = 0;
    this.emit({ type: 'start', id, latency: this.elapsed(), loud: this.loudness(s.peak, this.gate), f0: this.f0 });
  }

  close() {
    const s = this.syllable;
    if (!s) return;
    const lasted = s.lastActive - s.start + this.hopMs;
    if (s.mode) this.emit({ type: 'stop', id: s.mode });
    else if (s.charging) this.emit({ type: 'charge', ms: 0 });
    if (!s.done && !s.mode && !s.spoken && s.peak > this.gate + 5) {
      if (!s.early && lasted < 62 && s.fast) this.fire('tk');
      else if (!s.early && s.fast && lasted < 210 && s.sibilantMs < 12 && s.brightMs < 20 && s.voicedMs > 40) this.fire('pa');
      else if ((!s.early && lasted >= 100) || lasted >= 270) this.fire('nuovo', { sig: this.signature(lasted) });
    }
    this.syllable = null;
  }

  // Firma fonetica grossolana e quindi ripetibile: attacco + timbro + melodia + durata.
  signature(lasted) {
    const s = this.syllable;
    const c = s.counts;
    const sum = (keys) => [...keys].reduce((total, key) => total + (c[key] || 0), 0);
    const first = s.firstLabels || '';
    let attack = 'V';
    if (/[SX]/.test(first[1] || first[0] || '')) attack = 'S';
    else if (/Z/.test(first)) attack = 'Z';
    else if (/M/.test(first[1] || first[0] || '')) attack = 'M';
    else if (/F/.test(first[1] || '')) attack = 'S';
    else if (s.fast) attack = 'P';
    const groups = { I: sum('IEW'), A: sum('A'), U: sum('OUM') };
    const colour = Object.keys(groups).sort((a, b) => groups[b] - groups[a])[0];
    let contour = '-';
    if (s.pitch.length >= 9) {
      const third = Math.floor(s.pitch.length / 3);
      const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
      const change = 12 * Math.log2(median(s.pitch.slice(-third)) / median(s.pitch.slice(0, third)));
      if (change > 2.6) contour = '+';
      if (change < -2.6) contour = '~';
    }
    return attack + colour + contour + (lasted > 380 ? 'L' : 'C');
  }

  track(f, env, gate) {
    this.gate = gate;
    const history = this.envHistory;
    const reference = Math.max(gate, this.voicePeak - 24);
    // Il silenzio prima del colpo deve durare più di un periodo di voce (~16 ms).
    const previous = Math.max(reference, Math.min(
      Math.max(history[1], history[2], history[3]),
      Math.max(history[2], history[3], history[4]),
    ));
    const rise = env - previous;
    history.unshift(env);
    history.pop();
    let sinceOnset = this.now - this.lastOnset;

    this.smoothEnv += (env - this.smoothEnv) * 0.35;
    this.smoothTone += (12 * Math.log2(Math.max(150, this.centre) / 150) - this.smoothTone) * 0.35;

    const s0 = this.syllable;
    const opening = s0 && s0.sibilantMs >= 20 && s0.voicedMs < 30 && !'SXF'.includes(f.label);
    const strike = f.active && rise > (s0 ? 9 : 7) && !opening;
    if (strike && s0 && !s0.fast && !s0.early && this.elapsed() < 40) {
      // Il segmento era partito in sordina (scoppio della P, respiro): il colpo vero è adesso.
      s0.fast = true;
      s0.start = this.now - this.hopMs;
      this.lastOnset = this.now;
      sinceOnset = 0;
    }
    if (strike && sinceOnset > 24 && sinceOnset <= 66) {
      this.quickOnsets++;
      this.lastOnset = this.now;
    } else if (strike && sinceOnset > 66) {
      const trilling = this.quickOnsets >= 2 || this.trill.count >= 4 || s0?.mode === 'brr';
      if (!trilling) {
        // Un nuovo attacco secco chiude la sillaba precedente. Se la sillaba è partita
        // piano da pochi istanti, è lo stesso suono: diventa un attacco veloce.
        if (!s0 || !s0.mode) {
          this.close();
          this.open(true);
        }
        this.quickOnsets = 0;
      }
      this.lastOnset = this.now;
    } else if (f.active && !s0) {
      this.open(false);
      this.lastOnset = this.now;
    }
    if (sinceOnset > 90) this.quickOnsets = 0;

    const s = this.syllable;
    if (!s) {
      this.trill.reset();
      this.voicePeak += (-34 - this.voicePeak) * 0.0002;
      return;
    }
    if (f.active) {
      s.lastActive = this.now;
      this.silence = 0;
    } else {
      this.silence += this.hopMs;
      if (this.silence > (s.mode ? 90 : 24)) this.close();
      return;
    }

    s.frames++;
    s.peak = Math.max(s.peak, env);
    if (env > this.voicePeak) this.voicePeak += (env - this.voicePeak) * 0.25;
    const dt = this.hopMs;
    const t = this.elapsed();
    const label = f.label;
    s.counts[label] = (s.counts[label] || 0) + 1;
    if (s.frames <= 4) s.firstLabels = (s.firstLabels || '') + label;

    const vocal = 'IEAOUM'.includes(label);
    if ('SXZ'.includes(label)) {
      s.sibilantMs += dt;
      if (label === 'Z') s.buzzMs += dt;
      if (label === 'X') s.shMs += dt;
    }
    if (label === 'F') s.breathMs += dt;
    if (label === 'W') s.whistleMs += dt;
    s.voicedRun = vocal ? s.voicedRun + 1 : 0;
    if (vocal) s.voicedMs += dt;
    if (label === 'I' || label === 'E') s.brightMs += dt;
    if (label === 'A') s.openMs += dt;
    if (s.openMs < 6 && 'OUM'.includes(label)) s.darkLead++;
    s.darkRun = 'OUM'.includes(label) ? s.darkRun + 1 : 0;
    s.nasalRun = label === 'M' ? s.nasalRun + 1 : 0;
    if (vocal && this.voicing > 0.7 && this.f0 > 70) s.pitch.push(this.f0);

    this.wow.push(this.smoothEnv, this.now);
    this.wowTone.push(this.smoothTone, this.now);
    const wide = db((10 ** (env / 10) + 10 ** (history[1] / 10) + 10 ** (history[2] / 10)) / 3);
    this.trill.push(wide, this.now);

    if (s.mode) {
      this.sustain(s, f, env);
      return;
    }
    if (s.charging) this.emit({ type: 'charge', ms: s.sibilantMs });

    // --- Colpi immediati: ~16-27 ms dopo l'inizio del suono ---
    if (s.fast && !s.early && !s.done && t >= 15 && t < 48) {
      const climbing = env - history[3] > 3.4;
      const held = env > s.peak - 9;
      if (climbing) {
        if (t > 40) s.fast = false;
      } else if ((label === 'S' || label === 'X') && s.buzzMs < 6) {
        s.early = 'ts';
        this.fire('ts');
      } else if ('AOU'.includes(label) && 'AOUM'.includes(s.lastLabel) && held && s.sibilantMs < 12) {
        s.early = 'pa';
        this.fire('pa');
      }
    }
    s.lastLabel = label;
    // --- Trillo: brrrr / rrrr ---
    if (this.trill.count >= 7 && t > 130) {
      this.begin('brr');
      return;
    }

    // --- wowowowo ---
    const cycles = Math.max(this.wow.count, this.wowTone.count);
    const together = Math.min(this.wow.count, this.wowTone.count) >= 3;
    const evolving = !s.done || s.last === 'paam' || s.last === 'boom';
    if (evolving && cycles >= (together ? 4 : 5) && s.voicedMs > t * 0.75 && t > 260) {
      this.begin('wow');
      return;
    }

    if (s.last === 'piu' && s.brightMs > 380 && s.brightMs > t * 0.7) {
      this.begin('iii');
      return;
    }
    if (s.done) return;

    // --- Fischio ---
    if (s.whistleMs > 110 && s.whistleMs > s.voicedMs) {
      s.done = true;
      this.fire('fiu');
      return;
    }

    // --- Sibilante che si apre in una vocale: zium, ciu, sxiuwww ---
    if (s.sibilantMs >= 26 && s.voicedRun >= 3 && s.voicedMs < 60) {
      const buzz = s.buzzMs / s.sibilantMs;
      const hushing = s.shMs / s.sibilantMs > 0.5;
      if (buzz > 0.35 && s.sibilantMs >= 38) {
        s.done = true;
        this.fire('zium');
        return;
      }
      if (s.sibilantMs >= 112 || (!s.fast && s.sibilantMs >= 65)) {
        this.begin('sxiu');
        return;
      }
      if (s.sibilantMs >= 40) {
        s.done = true;
        this.fire(hushing ? 'piu' : 'zium');
        return;
      }
    }

    // --- piu piu: da chiaro a scuro ---
    if (s.brightMs >= 21 && s.brightMs < 260 && s.darkRun >= 3 && s.sibilantMs < 26 && s.openMs < 40 && t < 420) {
      s.done = true;
      this.fire('piu');
      return;
    }

    // --- Glissato verso l'alto: wiiip, uuUUP ---
    const p = s.pitch;
    if (p.length >= 24) {
      const recent = [p[p.length - 1], p[p.length - 2], p[p.length - 3]].sort((a, b) => a - b)[1];
      const base = [...p.slice(2, 13)].sort((a, b) => a - b)[5];
      const semitones = 12 * Math.log2(recent / base);
      const smooth = Math.abs(12 * Math.log2(p[p.length - 1] / p[p.length - 5])) < 6;
      if (semitones > 6.5 && semitones < 26 && smooth) {
        s.done = true;
        this.fire('wiip');
        return;
      }
    }

    // --- paaammm: la A si chiude in M ---
    if (s.early === 'pa' && s.darkLead < 6 && s.openMs > 45 && s.darkRun * dt > 38 && t > 165 && cycles < 2) {
      s.done = true;
      this.fire('paam');
      return;
    }
    // --- booom ---
    if (s.early === 'pa' && t > 250 && s.openMs < t * 0.25 && s.darkRun * dt > 150 && cycles < 2 && !this.rising(1.2)) {
      s.done = true;
      this.fire('boom');
      return;
    }

    if (s.nasalRun * dt > 400) this.begin('mmm');
    else if (s.buzzMs > 280 && s.buzzMs > t * 0.6) this.begin('zzz');
    else if (s.brightMs > 380 && s.brightMs > t * 0.75 && cycles < 2) this.begin('iii');
    else if (s.openMs > 620 && s.openMs > t * 0.7 && cycles < 2) {
      s.done = true;
      this.fire('aaa');
    } else if (s.sibilantMs + s.breathMs > 400 && s.voicedMs < 40) {
      const share = s.sibilantMs / (s.sibilantMs + s.breathMs);
      if (share < 0.55) this.begin('fff');
      else if (s.shMs > s.sibilantMs * 0.5) {
        s.spoken = true;
        s.sibilantMs = 160;
        s.breathMs = -1e9;
        this.fire('shh');
      } else {
        s.sibilantMs = 160;
        s.breathMs = -1e9;
        s.spoken = true;
        this.fire('sss');
      }
    } else if (s.sibilantMs > 70 && s.voicedMs < 20 && s.buzzMs < 20) s.charging = true;
  }

  rising(semitones) {
    const p = this.syllable.pitch;
    return p.length > 12 && 12 * Math.log2(p[p.length - 1] / p[6]) > semitones;
  }

  // Un potere sostenuto vive finché il suono continua a somigliargli.
  sustain(s, f, env) {
    const cycling = Math.max(this.wow.count, this.wowTone.count) >= 1;
    const alive = {
      sxiu: 'IEAOUMZ'.includes(f.label),
      wow: cycling,
      brr: this.trill.count >= 1,
      mmm: 'MU'.includes(f.label),
      zzz: 'ZS'.includes(f.label),
      iii: 'IEAW'.includes(f.label),
      fff: 'FSX'.includes(f.label),
    }[s.mode];
    s.modeGap = alive ? 0 : s.modeGap + this.hopMs;
    if (s.modeGap > 170) {
      this.emit({ type: 'stop', id: s.mode });
      s.mode = null;
      s.done = true;
      return;
    }
    if (s.frames % 3 === 0) {
      this.emit({ type: 'hold', id: s.mode, loud: this.loudness(env, this.gate), f0: this.f0, bright: f.tone });
    }
  }
}
