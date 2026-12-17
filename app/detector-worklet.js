// Détecteur de tir — tourne dans le thread audio (AudioWorklet).
// Horodatage à l'échantillon près, sur la même horloge que AudioContext.currentTime.
const N = 512;          // taille FFT (≈10 ms à 48 kHz)
const SPAN = 2048;      // durée analysée après l'attaque (≈43 ms), moyennée sur 7 fenêtres (Welch)
const HOP = 256;
const PRE = 64;         // échantillons gardés avant l'attaque
const RING = 8192;      // tampon circulaire (puissance de 2)
const NBANDS = 10;

class ShotDetector extends AudioWorkletProcessor {
  constructor() {
    super();
    this.threshold = 0.5;
    this.armed = false;
    this.refractory = Math.round(0.08 * sampleRate);
    this.lastOnset = -1e15;
    this.ring = new Float32Array(RING);
    this.pending = null;
    this.gates = [];
    this.meterEvery = Math.round(sampleRate * 0.05);
    this.meterCount = 0; this.meterPeak = 0; this.meterSq = 0; this.meterN = 0;
    this.noise = 0.001;
    this.rec = false; this.recBuf = new Float32Array(8192); this.recPos = 0;

    // FFT pré-calculée
    this.win = new Float32Array(N);
    for (let i = 0; i < N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    this.re = new Float32Array(N); this.im = new Float32Array(N);
    this.rev = new Uint16Array(N);
    const bits = Math.log2(N);
    for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.rev[i] = r; }
    this.cos = new Float32Array(N / 2); this.sin = new Float32Array(N / 2);
    for (let i = 0; i < N / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / N); this.sin[i] = -Math.sin((2 * Math.PI * i) / N); }
    this.pow = new Float32Array(N / 2);
    // Bandes log de 250 Hz à min(16 kHz, 0.95·Nyquist)
    const fHi = Math.min(16000, sampleRate * 0.475), fLo = 250, binHz = sampleRate / N;
    this.bands = [];
    for (let b = 0; b < NBANDS; b++) {
      const f0 = fLo * Math.pow(fHi / fLo, b / NBANDS), f1 = fLo * Math.pow(fHi / fLo, (b + 1) / NBANDS);
      let k0 = Math.max(1, Math.round(f0 / binHz)), k1 = Math.max(k0 + 1, Math.round(f1 / binHz));
      this.bands.push([k0, Math.min(k1, N / 2)]);
    }

    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.cmd === 'cfg') {
        if (m.threshold != null) this.threshold = m.threshold;
        if (m.armed != null) this.armed = m.armed;
        if (m.refractoryMs != null) this.refractory = Math.round((m.refractoryMs / 1000) * sampleRate);
      } else if (m.cmd === 'gate') {
        // pendant le signal sonore (bip/voix), seuil relevé pour ne pas déclencher sur notre propre haut-parleur
        this.gates.push({ s: Math.round(m.from * sampleRate), e: Math.round(m.to * sampleRate), th: m.th });
      } else if (m.cmd === 'ungate') {
        this.gates = [];
      } else if (m.cmd === 'rec') {
        if (!m.on && this.rec) this.flushRec();
        this.rec = !!m.on;
      }
    };
  }

  flushRec() {
    if (this.recPos > 0) {
      this.port.postMessage({ t: 'rec', data: this.recBuf.slice(0, this.recPos) });
      this.recPos = 0;
    }
  }

  fft(start) {
    const { re, im, win, rev, ring } = this;
    for (let i = 0; i < N; i++) { re[rev[i]] = ring[(start + i) & (RING - 1)] * win[i]; im[rev[i]] = 0; }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let s = 0; s < N; s += size) {
        for (let j = 0; j < half; j++) {
          const k = j * step, wr = this.cos[k], wi = this.sin[k];
          const a = s + j, b = a + half;
          const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    }
    for (let k = 0; k < N / 2; k++) this.pow[k] += re[k] * re[k] + im[k] * im[k];
  }

  features(onset) {
    const { ring, pow } = this;
    let peak = 0;
    for (let i = 0; i < SPAN; i++) { const a = Math.abs(ring[(onset - PRE + i) & (RING - 1)]); if (a > peak) peak = a; }
    pow.fill(0);
    for (let s = 0; s + N <= SPAN; s += HOP) this.fft(onset - PRE + s);
    const out = new Array(NBANDS);
    let mean = 0;
    for (let b = 0; b < NBANDS; b++) {
      const [k0, k1] = this.bands[b];
      let e = 0; for (let k = k0; k < k1; k++) e += pow[k];
      out[b] = 10 * Math.log10(e / (k1 - k0) + 1e-12);
      mean += out[b];
    }
    mean /= NBANDS;
    for (let b = 0; b < NBANDS; b++) out[b] -= mean;
    // niveau juste avant l'attaque (pour info « montée »)
    let sq = 0; const preLen = 1024;
    for (let i = 0; i < preLen; i++) { const v = ring[(onset - PRE - preLen + i) & (RING - 1)]; sq += v * v; }
    return { peak, bands: out, pre: Math.sqrt(sq / preLen) };
  }

  process(inputs, outputs) {
    const inp = inputs[0] && inputs[0][0];
    if (!inp) return true;
    const base = currentFrame;
    const n = inp.length;
    let blockSq = 0;
    let th = this.threshold;
    if (this.gates.length) {
      const end = base + n;
      this.gates = this.gates.filter((g) => g.e > base);
      for (const g of this.gates) if (g.s < end && g.th > th) th = g.th;
    }
    for (let i = 0; i < n; i++) {
      const v = inp[i], f = base + i, a = v < 0 ? -v : v;
      this.ring[f & (RING - 1)] = v;
      blockSq += v * v;
      if (a > this.meterPeak) this.meterPeak = a;
      if (this.armed && !this.pending && a >= th && f - this.lastOnset >= this.refractory) {
        this.pending = { onset: f, ready: f + SPAN - PRE };
        this.lastOnset = f;
      }
    }
    // plancher de bruit (suivi lent, asymétrique)
    const rms = Math.sqrt(blockSq / n) + 1e-7;
    this.noise = rms < this.noise ? this.noise * 0.9 + rms * 0.1 : this.noise * 0.9995 + rms * 0.0005;
    this.meterSq += blockSq; this.meterN += n;

    if (this.pending && base + n >= this.pending.ready) {
      const p = this.pending; this.pending = null;
      const ft = this.features(p.onset);
      this.port.postMessage({ t: 'hit', frame: p.onset, time: p.onset / sampleRate, peak: ft.peak, pre: ft.pre, bands: ft.bands });
    }

    if (this.rec) {
      for (let i = 0; i < n; i++) {
        this.recBuf[this.recPos++] = inp[i];
        if (this.recPos === this.recBuf.length) this.flushRec();
      }
    }

    this.meterCount += n;
    if (this.meterCount >= this.meterEvery) {
      this.port.postMessage({ t: 'lvl', peak: this.meterPeak, rms: Math.sqrt(this.meterSq / this.meterN), noise: this.noise, time: currentTime });
      this.meterCount = 0; this.meterPeak = 0; this.meterSq = 0; this.meterN = 0;
    }
    const out = outputs[0] && outputs[0][0];
    if (out) out.fill(0);
    return true;
  }
}
registerProcessor('shot-detector', ShotDetector);
