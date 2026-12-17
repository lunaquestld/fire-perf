'use strict';
/* =========================================================================
   Fire Perf — Shot timer (PWA)
   ========================================================================= */

// ---------- Utilitaires ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const uid = () => Math.random().toString(36).slice(2, 10);
const lin2db = (x) => 20 * Math.log10(Math.max(x, 1e-6));
const db2lin = (d) => Math.pow(10, d / 20);
const f2 = (x) => (x == null || isNaN(x) ? '—' : x.toFixed(2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const sd = (a) => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

const store = {
  get(k, d) { try { const v = localStorage.getItem('fp.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('fp.' + k, JSON.stringify(v)); } catch { toast('Stockage plein : exportez puis effacez l\'historique'); } },
};

let toastTimer;
function toast(msg, ms = 2400) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

const idb = {
  p: null,
  open() {
    return (this.p ||= new Promise((res, rej) => {
      const r = indexedDB.open('fireperf', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('voices');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction('voices', mode); const out = fn(tx.objectStore('voices'));
      tx.oncomplete = () => res(out && out.result !== undefined ? out.result : out); tx.onerror = () => rej(tx.error);
    });
  },
  put(k, v) { return this.tx('readwrite', (s) => s.put(v, k)); },
  del(k) { return this.tx('readwrite', (s) => s.delete(k)); },
  async all() {
    const db = await this.open();
    return new Promise((res, rej) => {
      const out = {}; const r = db.transaction('voices').objectStore('voices').openCursor();
      r.onsuccess = () => { const c = r.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); };
      r.onerror = () => rej(r.error);
    });
  },
};

// ---------- Signaux ----------
const T = (f, d, f2e) => [f, d, f2e];
const beeps = (n, f = 1500) => { const p = []; for (let i = 0; i < n; i++) { if (i) p.push(T(0, 0.09)); p.push(T(f, 0.09)); } return p; };
const CUES = {
  beep:   { label: 'GO', fr: '' },
  left:   { label: 'LEFT', fr: 'Gauche', icon: '←', tone: [T(500, 0.35)], toneTxt: 'grave' },
  right:  { label: 'RIGHT', fr: 'Droite', icon: '→', tone: [T(2400, 0.35)], toneTxt: 'aigu' },
  front:  { label: 'FRONT', fr: 'Devant', icon: '↑', tone: [T(1200, 0.12), T(0, 0.08), T(1200, 0.12)], toneTxt: '2 bips' },
  back:   { label: 'BACK', fr: 'Derrière', icon: '↓', tone: beeps(3, 800), toneTxt: '3 bips courts' },
  up:     { label: 'UP', fr: 'Haut', icon: '⇑', tone: [T(700, 0.3, 2000)], toneTxt: 'montant' },
  down:   { label: 'DOWN', fr: 'Bas', icon: '⇓', tone: [T(2000, 0.3, 700)], toneTxt: 'descendant' },
  one:    { label: '1', fr: 'One', tone: beeps(1), toneTxt: '1 bip' },
  two:    { label: '2', fr: 'Two', tone: beeps(2), toneTxt: '2 bips' },
  three:  { label: '3', fr: 'Three', tone: beeps(3), toneTxt: '3 bips' },
  four:   { label: '4', fr: 'Four', tone: beeps(4), toneTxt: '4 bips' },
  five:   { label: '5', fr: 'Five', tone: beeps(5), toneTxt: '5 bips' },
  red:    { label: 'RED', fr: 'Rouge', color: '#d92b3a', tone: [T(400, 0.4)], toneTxt: '400 Hz' },
  blue:   { label: 'BLUE', fr: 'Bleu', color: '#2369e0', tone: [T(900, 0.4)], toneTxt: '900 Hz' },
  green:  { label: 'GREEN', fr: 'Vert', color: '#1c9e4b', tone: [T(1400, 0.4)], toneTxt: '1400 Hz' },
  yellow: { label: 'YELLOW', fr: 'Jaune', color: '#e3b400', tone: [T(2200, 0.4)], toneTxt: '2200 Hz' },
  ready:  { label: 'Shooter ready', fr: 'Annonce', tone: [T(900, 0.15)] },
  standby:{ label: 'Stand by', fr: 'Annonce', tone: [T(900, 0.15)] },
};
const CUE_SETS = { dir: ['left', 'right', 'front', 'back', 'up', 'down'], num: ['one', 'two', 'three', 'four', 'five'], color: ['red', 'blue', 'green', 'yellow'] };
const VOICE_KEYS = [...CUE_SETS.dir, ...CUE_SETS.num, ...CUE_SETS.color, 'ready', 'standby'];

// ---------- Exercices ----------
const DRILL_DEFAULT = {
  startMode: 'random', startDelay: 10, showCountdown: true, startMin: 2, startMax: 4, announce: false,
  cueType: 'beep', items: { dir: ['left', 'right'], num: ['one', 'two', 'three'], color: ['red', 'blue', 'green'] },
  cueSource: 'voice', noRepeat: false, visual: true,
  reps: 1, intervalMode: 'random', intMin: 0.5, intMax: 7, intFixed: 3,
  shots: 1, timeout: 0, par: 0, detect: 'mic',
};
const mkDrill = (id, name, cfg) => ({ id, name, builtin: true, cfg: { ...clone(DRILL_DEFAULT), ...cfg, items: { ...clone(DRILL_DEFAULT.items), ...(cfg.items || {}) } } });
const BUILTIN = [
  mkDrill('b-simple', 'Tir simple – départ manuel', { startMode: 'manual' }),
  mkDrill('b-minuteur', 'Minuteur 10 s', { startMode: 'fixed', startDelay: 10 }),
  mkDrill('b-alea', 'Aléatoire solo ×10', { reps: 10, timeout: 5 }),
  mkDrill('b-lr', 'Left / Right ×10', { cueType: 'dir', items: { dir: ['left', 'right'] }, reps: 10, timeout: 5 }),
  mkDrill('b-4dir', '4 directions ×10', { cueType: 'dir', items: { dir: ['left', 'right', 'front', 'back'] }, reps: 10, timeout: 5 }),
  mkDrill('b-num', 'Cibles 1-2-3 ×10', { cueType: 'num', reps: 10, timeout: 5 }),
  mkDrill('b-color', 'Couleurs ×10', { cueType: 'color', reps: 10, timeout: 5 }),
  mkDrill('b-bill', 'Bill Drill – 6 tirs, par 2.00', { shots: 6, par: 2, timeout: 8 }),
  mkDrill('b-double', 'Doublés ×5', { shots: 2, reps: 5, intMin: 2, intMax: 5, timeout: 5 }),
  mkDrill('b-reflex', 'Réflexe au doigt (sans tir) ×10', { detect: 'tap', reps: 10, timeout: 3, intMin: 1, intMax: 5 }),
];

function normalizeCfg(c) {
  const n = (v, a, b, d) => { v = parseFloat(v); return isNaN(v) ? d : clamp(v, a, b); };
  c.startDelay = n(c.startDelay, 1, 600, 10);
  c.startMin = n(c.startMin, 0.5, 600, 2); c.startMax = Math.max(c.startMin, n(c.startMax, 0.5, 600, 4));
  c.reps = Math.round(n(c.reps, 1, 200, 1));
  c.intMin = n(c.intMin, 0.2, 120, 0.5); c.intMax = Math.max(c.intMin, n(c.intMax, 0.2, 120, 7));
  c.intFixed = n(c.intFixed, 0.2, 120, 3);
  c.shots = Math.round(n(c.shots, 0, 50, 1));
  c.timeout = n(c.timeout, 0, 120, 0);
  c.par = n(c.par, 0, 120, 0);
  if (c.shots === 0 && c.timeout === 0) c.timeout = 5;
  c.items = { ...clone(DRILL_DEFAULT.items), ...(c.items || {}) };
  if (c.cueType !== 'beep' && !c.items[c.cueType].length) c.items[c.cueType] = clone(DRILL_DEFAULT.items[c.cueType]);
  return c;
}

// ---------- État persistant ----------
const SETTINGS_DEFAULT = {
  beepFreq: 2400, beepDur: 300, beepVol: 100, latency: 0, latencyMeasured: false, selfDb: null,
  refractory: 80, minReaction: 100, sigFilter: true, sigMin: 50, margin: 6,
  wakeLock: true, vibrate: false, activeDrill: 'b-alea', activeProfile: null,
};
const S = { ...SETTINGS_DEFAULT, ...store.get('settings', {}) };
const saveS = () => store.set('settings', S);
let profiles = store.get('profiles', null);
if (!profiles || !profiles.length) profiles = [{ id: uid(), name: 'Mon arme', threshold: -8, peaks: [], bands: null }];
const saveProfiles = () => store.set('profiles', profiles);
let customDrills = store.get('drills', []);
const saveDrills = () => store.set('drills', customDrills);
let history = store.get('history', []);
const saveHistory = () => store.set('history', history);

const allDrills = () => [...BUILTIN, ...customDrills];
const getDrill = (id) => allDrills().find((d) => d.id === id) || BUILTIN[0];
const activeProfile = () => profiles.find((p) => p.id === S.activeProfile) || profiles[0];

// =========================================================================
// Moteur audio
// =========================================================================
const A = {
  ctx: null, out: null, node: null, stream: null, src: null,
  buffers: {}, mine: {}, nodes: new Set(), voicesReady: null,
  onHit: null, onRec: null, level: { peak: 0, noise: 0.001 }, hold: { db: -100, t: 0 },

  async ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination);
      this.voicesReady = this.loadVoices();
    }
    if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch {} }
    return this.ctx;
  },
  now() { return this.ctx.currentTime; },

  async loadVoices() {
    const dec = (ab) => new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
    await Promise.all(VOICE_KEYS.map(async (k) => {
      try { const r = await fetch(`voice/${k}.wav`); this.buffers[k] = await dec(await r.arrayBuffer()); } catch {}
    }));
    try {
      const mine = await idb.all();
      for (const [k, v] of Object.entries(mine)) this.mine[k] = this.toBuffer(v.data, v.sr);
    } catch {}
  },
  toBuffer(data, sr) { const b = this.ctx.createBuffer(1, data.length, sr); b.copyToChannel(data, 0); return b; },

  async mic() {
    await this.ensure();
    if (this.node) return true;
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    await this.ctx.audioWorklet.addModule('detector-worklet.js');
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'shot-detector', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
    this.src.connect(this.node);
    const mute = this.ctx.createGain(); mute.gain.value = 0; this.node.connect(mute); mute.connect(this.ctx.destination);
    this.node.port.onmessage = (e) => this.msg(e.data);
    this.cfg({ refractoryMs: S.refractory, armed: false });
    updateMicPill();
    return true;
  },
  micOff() {
    if (!this.node) return;
    this.stream.getTracks().forEach((t) => t.stop());
    try { this.src.disconnect(); this.node.disconnect(); } catch {}
    this.node = null; this.stream = null; this.src = null;
    updateMicPill();
  },
  msg(m) {
    if (m.t === 'lvl') { this.level = m; updateMeters(m); }
    else if (m.t === 'hit') { if (this.onHit) this.onHit(m); }
    else if (m.t === 'rec') { if (this.onRec) this.onRec(m.data); }
  },
  cfg(o) { if (this.node) this.node.port.postMessage({ cmd: 'cfg', ...o }); },
  gate(from, to, thDb) { if (this.node) this.node.port.postMessage({ cmd: 'gate', from, to, th: db2lin(thDb) }); },
  ungate() { if (this.node) this.node.port.postMessage({ cmd: 'ungate' }); },
  rec(on) { if (this.node) this.node.port.postMessage({ cmd: 'rec', on }); },

  track(n) { this.nodes.add(n); n.addEventListener('ended', () => this.nodes.delete(n)); return n; },
  tone(t, f, dur, vol = 1, fEnd) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(f, t);
    if (fEnd) o.frequency.linearRampToValueAtTime(fEnd, t + dur);
    const v = 0.55 * vol;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.002);
    g.gain.setValueAtTime(v, Math.max(t + 0.003, t + dur - 0.008));
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); g.connect(this.out);
    o.start(t); o.stop(t + dur + 0.02);
    return this.track(o);
  },
  pattern(p, t, vol = 1) { let x = t; for (const [f, d, fe] of p) { if (f) this.tone(x, f, d, vol, fe); x += d; } return x - t; },
  play(buf, t, vol = 1) {
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = buf; g.gain.value = vol; s.connect(g); g.connect(this.out); s.start(t);
    this.track(s); return buf.duration;
  },
  /** Joue un signal à l'instant t (horloge audio). Retourne sa durée. */
  cue(key, t, source) {
    const vol = S.beepVol / 100;
    if (key === 'beep') return this.pattern([T(S.beepFreq, S.beepDur / 1000)], t, vol);
    const mine = this.mine[key] instanceof AudioBuffer ? this.mine[key] : null;
    const buf = mine || this.buffers[key];
    if (source !== 'tone' && buf) return this.play(buf, t, vol);
    return this.pattern(CUES[key].tone, t, vol);
  },
  parBeep(t) { const f = S.beepFreq, v = S.beepVol / 100; return this.pattern([T(f, 0.12), T(0, 0.07), T(f, 0.12)], t, v); },
  cancelAll() { for (const n of this.nodes) { try { n.stop(); } catch {} } this.nodes.clear(); },
  /** Temps audio d'un événement tactile (ce qu'on entendait à cet instant). */
  eventTime(e) {
    try { const ts = this.ctx.getOutputTimestamp(); if (ts && ts.performanceTime) return ts.contextTime + (e.timeStamp - ts.performanceTime) / 1000; } catch {}
    return this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
  },
};

// ---------- Analyse d'un déclenchement ----------
function similarity(a, b) {
  if (!a || !b || a.length !== b.length) return null;
  let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.round(clamp(1 - Math.sqrt(s / a.length) / 15, 0, 1) * 100);
}
function classify(m, prof) {
  const peakDb = lin2db(m.peak), sim = similarity(m.bands, prof.bands);
  let ok = true, why = '';
  if (peakDb < prof.threshold - 0.05) { ok = false; why = 'trop faible'; }
  else if (S.sigFilter && sim != null && sim < S.sigMin) { ok = false; why = 'ne ressemble pas'; }
  return { ok, why, peakDb, sim };
}
function gateDb(prof) {
  // seuil pendant que notre haut-parleur joue : au-dessus de ce que le micro capte de nous-même
  const self = S.selfDb != null ? S.selfDb + 4 : -3;
  return Math.min(-0.3, Math.max(prof.threshold, self));
}

// ---------- Vu-mètres ----------
function dbToPct(db) { return clamp(((db + 70) / 70) * 100, 0, 100); }
function updateMeters(m) {
  const db = lin2db(m.peak), now = performance.now();
  if (db > A.hold.db || now - A.hold.t > 1500) A.hold = { db, t: now };
  const th = activeProfile().threshold;
  for (const el of $$('.meter')) {
    el.querySelector('.meter-fill').style.width = dbToPct(db) + '%';
    el.querySelector('.meter-noise').style.left = dbToPct(lin2db(m.noise)) + '%';
    el.querySelector('.meter-th').style.left = dbToPct(th) + '%';
    el.classList.toggle('hit', db >= th);
  }
  for (const el of $$('.m-db')) el.textContent = `max ${A.hold.db.toFixed(1)} dB`;
  for (const el of $$('.m-noise')) el.textContent = `bruit ${lin2db(m.noise).toFixed(0)} dB`;
  for (const el of $$('.m-th')) el.textContent = `seuil ${th.toFixed(1)} dB`;
}
function paintThreshold() {
  const th = activeProfile().threshold;
  for (const el of $$('.meter-th')) el.style.left = dbToPct(th) + '%';
  for (const el of $$('.m-th')) el.textContent = `seuil ${th.toFixed(1)} dB`;
}
function updateMicPill() {
  const p = $('#micPill'), on = !!A.node;
  p.textContent = on ? '● Micro on' : 'Micro off';
  p.classList.toggle('on', on); p.classList.toggle('off', !on);
}

// ---------- Écran actif ----------
let wakeLock = null;
async function wakeOn() { if (!S.wakeLock || !('wakeLock' in navigator)) return; try { wakeLock = await navigator.wakeLock.request('screen'); } catch {} }
function wakeOff() { try { wakeLock && wakeLock.release(); } catch {} wakeLock = null; }

// =========================================================================
// Déroulement d'un exercice
// =========================================================================
let runner = null;

class Runner {
  constructor(drill) {
    this.drill = drill; this.d = normalizeCfg(clone(drill.cfg)); this.prof = activeProfile();
    this.strings = []; this.cur = null; this.finished = false; this.stopping = false;
    this.timeline = []; this.graceUntil = 0; this.lastCue = null; this.countdownEnd = null;
  }

  async start() {
    openRun(this);
    try {
      await A.ensure();
      if (this.d.detect === 'mic') await A.mic();
      await A.voicesReady;
    } catch (e) {
      toast('Accès au micro refusé. Autorisez le micro dans le navigateur.', 4000);
      closeRun(); return;
    }
    await wakeOn();
    if (this.d.detect === 'mic') {
      A.ungate();
      A.cfg({ threshold: db2lin(this.prof.threshold), armed: true, refractoryMs: S.refractory });
      A.onHit = (m) => this.hit(m);
    }
    let t = A.now() + 0.25;
    if (this.d.announce) {
      this.timeline.push({ t, text: 'Shooter ready' }); t += this.say('ready', t) + 1.4;
      this.timeline.push({ t, text: 'Stand by' }); t += this.say('standby', t);
    }
    const dl = this.d.startMode === 'manual' ? 1 : this.d.startMode === 'fixed' ? this.d.startDelay : rand(this.d.startMin, this.d.startMax);
    if (this.d.startMode === 'fixed' && this.d.showCountdown) this.countdownEnd = t + dl;
    this.schedule(t + dl);
    this.loop();
  }

  say(key, t) { const d = A.cue(key, t, 'voice'); if (this.d.detect === 'mic') A.gate(t, t + d + this.latWin(), gateDb(this.prof)); return d; }
  latWin() { return S.latencyMeasured ? S.latency / 1000 + 0.04 : 0.3; }

  pickCue() {
    if (this.d.cueType === 'beep') return 'beep';
    let items = this.d.items[this.d.cueType].filter((k) => CUES[k]);
    if (!items.length) items = CUE_SETS[this.d.cueType];
    if (this.d.noRepeat && items.length > 1) items = items.filter((k) => k !== this.lastCue);
    return (this.lastCue = items[Math.floor(Math.random() * items.length)]);
  }

  schedule(tCue) {
    const cue = this.pickCue();
    const dur = A.cue(cue, tCue, this.d.cueSource);
    const c = { n: this.strings.length + 1, cue, tCue, dur, shots: [], late: [], fs: 0, ended: false, shown: false, end: null };
    if (this.d.detect === 'mic') A.gate(tCue, tCue + dur + this.latWin(), gateDb(this.prof));
    if (this.d.par > 0) {
      c.parT = tCue + this.d.par;
      const pd = A.parBeep(c.parT);
      if (this.d.detect === 'mic') A.gate(c.parT, c.parT + pd + this.latWin(), gateDb(this.prof));
    }
    this.cur = c;
    $('#runCount').textContent = this.d.reps > 1 ? `${c.n} / ${this.d.reps}` : '';
  }

  hit(m) {
    if (this.finished || !this.cur) return;
    const c = classify(m, this.prof);
    if (!c.ok) { setSub(`Ignoré : ${c.why} (${c.peakDb.toFixed(0)} dB${c.sim != null ? `, ${c.sim} %` : ''})`); return; }
    this.shotAt(m.time - S.latency / 1000);
  }
  tap(e) { if (this.finished || !this.cur || this.d.detect !== 'tap') return; this.shotAt(A.eventTime(e)); }

  shotAt(t) {
    const c = this.cur; if (!c || c.ended || t < this.graceUntil) return;
    const rel = t - c.tCue;
    if (rel < 0) {
      if (A.now() < c.tCue) { c.fs++; setStatus('Départ anticipé !', 'bad'); flash('flash-bad'); }
      return;
    }
    if (rel < S.minReaction / 1000) return;
    c.shots.push(rel);
    if (c.parT && t > c.parT) c.late.push(c.shots.length - 1);
    if (S.vibrate && navigator.vibrate) navigator.vibrate(30);
    flash('flash-shot');
    renderShots(c);
    if (this.d.shots > 0 && c.shots.length >= this.d.shots) this.endString('shots');
  }

  endString(reason) {
    const c = this.cur; if (!c || c.ended) return;
    c.ended = true; c.end = reason;
    // coupe un bip de par time pas encore joué
    if (c.parT && c.parT > A.now()) { A.cancelAll(); A.ungate(); }
    this.strings.push(c);
    this.graceUntil = A.now() + 0.35;
    showStringResult(c, this.d);
    if (this.strings.length < this.d.reps && !this.stopping) {
      const iv = this.d.intervalMode === 'fixed' ? this.d.intFixed : rand(this.d.intMin, this.d.intMax);
      this.schedule(A.now() + Math.max(0.2, iv));
    } else this.finish();
  }

  stop() {
    if (this.finished) return;
    this.stopping = true;
    const c = this.cur;
    A.cancelAll(); A.ungate();
    if (c && !c.ended && A.now() >= c.tCue) this.endString('stop');
    else this.finish();
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    A.onHit = null; A.cfg({ armed: false }); A.ungate();
    wakeOff();
    const session = {
      id: uid(), date: Date.now(), drill: this.drill.name, drillId: this.drill.id, detect: this.d.detect,
      shotsPer: this.d.shots, par: this.d.par, cueType: this.d.cueType,
      strings: this.strings.map((s) => ({ cue: s.cue, shots: s.shots.map((x) => +x.toFixed(4)), late: s.late, fs: s.fs, end: s.end })),
    };
    if (session.strings.length) { history.unshift(session); if (history.length > 1000) history.length = 1000; saveHistory(); }
    showSummary(session);
    renderLast(); renderHistory();
  }

  loop() {
    if (this.finished || !runner) return;
    const now = A.now(), c = this.cur;
    if (c && !c.ended) {
      if (now < c.tCue) {
        if (this.countdownEnd && c.n === 1) {
          const left = Math.ceil(this.countdownEnd - now);
          setTime(String(left), true);
          setStatus(left <= 3 ? 'Attention…' : 'Préparez-vous', left <= 3 ? 'warn' : '');
        } else {
          const tl = this.timeline.filter((x) => x.t <= now).pop();
          setStatus(tl && c.n === 1 ? tl.text : 'Attention…', 'warn');
          if (c.n === 1) setTime('0.00', true);
        }
      } else {
        if (!c.shown) { c.shown = true; showCue(c, this.d); setStatus('GO', 'go'); setSub(''); }
        const el = now - c.tCue;
        setTime(f2(el), false);
        if (this.d.timeout > 0 && el >= this.d.timeout) this.endString(c.shots.length ? 'timeout' : 'miss');
      }
    }
    requestAnimationFrame(() => this.loop());
  }
}

// ---------- Affichage de l'écran d'exercice ----------
function openRun(r) {
  runner = r;
  $('#run').hidden = false; $('#runMain').hidden = false; $('#runSummary').hidden = true;
  $('#runStop').hidden = false; $('#runAgain').hidden = true; $('#runClose').hidden = true;
  $('#runTitle').textContent = r.drill.name; $('#runCount').textContent = '';
  $('#runCue').innerHTML = ''; $('#runShots').innerHTML = ''; $('#runMain').style.background = '';
  setTime('0.00', true); setStatus('Préparation…', ''); setSub(r.d.detect === 'tap' ? 'Touchez l\'écran après le signal' : '');
  $('.run-meter').hidden = r.d.detect !== 'mic';
}
function closeRun() { if (runner && !runner.finished) runner.stop(); runner = null; $('#run').hidden = true; }
function setTime(txt, dim) { const el = $('#runTime'); el.textContent = txt; el.classList.toggle('count', !!dim && /^\d+$/.test(txt)); el.style.opacity = dim && !/^\d+$/.test(txt) ? 0.35 : 1; }
function setStatus(txt, cls) { const el = $('#runStatus'); el.textContent = txt; el.className = 'run-status ' + (cls || ''); }
function setSub(txt) { $('#runSub').textContent = txt; }
function flash(cls) { const m = $('#runMain'); if (m.style.background) return; m.classList.add(cls); setTimeout(() => m.classList.remove(cls), 140); }
function cueHTML(key) {
  const c = CUES[key]; if (!c || key === 'beep') return '';
  return `${c.icon ? c.icon + ' ' : ''}${esc(c.label)}${c.fr && !/^\d$/.test(c.label) ? `<small>${esc(c.fr)}</small>` : ''}`;
}
function showCue(c, d) {
  const m = $('#runMain');
  $('#runShots').innerHTML = '';
  $('#runCue').style.opacity = 1;
  if (!d.visual) { $('#runCue').innerHTML = ''; return; }
  $('#runCue').innerHTML = cueHTML(c.cue);
  const col = CUES[c.cue] && CUES[c.cue].color;
  if (col) m.style.background = col; else flash('flash-go');
}
function renderShots(c) {
  $('#runShots').innerHTML = c.shots.map((t, i) => `<li class="${c.late.includes(i) ? 'late' : ''}">#${i + 1} <b>${f2(t)}</b>${i ? ` <small>+${f2(t - c.shots[i - 1])}</small>` : ''}</li>`).join('');
  setSub(c.shots.length > 1 ? `Split ${f2(c.shots[c.shots.length - 1] - c.shots[c.shots.length - 2])}` : `Réaction ${f2(c.shots[0])}`);
}
function showStringResult(c, d) {
  $('#runMain').style.background = '';
  const t = c.shots.length ? c.shots[c.shots.length - 1] : null;
  setTime(t != null ? f2(t) : '—', false);
  if (c.cue !== 'beep') { $('#runCue').innerHTML = cueHTML(c.cue); $('#runCue').style.opacity = 0.4; }
  if (!c.shots.length) setStatus(c.end === 'stop' ? 'Arrêté' : 'Pas de tir', 'bad');
  else if (c.late.length) setStatus('Hors par time', 'warn');
  else setStatus(d.shots > 1 || c.shots.length > 1 ? `${c.shots.length} tirs` : 'Touché', 'go');
}
function showSummary(session) {
  $('#runMain').hidden = true; $('#runSummary').hidden = false;
  $('#runSummary').innerHTML = `<h2>Résultats</h2>` + summaryHTML(session);
  $('#runStop').hidden = true; $('#runAgain').hidden = false; $('#runClose').hidden = false;
}

// ---------- Statistiques ----------
function stats(sess) {
  const done = sess.strings.filter((s) => s.shots.length);
  const react = done.map((s) => s.shots[0]);
  const totals = done.map((s) => s.shots[s.shots.length - 1]);
  const splits = done.flatMap((s) => s.shots.slice(1).map((x, i) => x - s.shots[i]));
  const perCue = {};
  for (const s of done) (perCue[s.cue] ||= []).push(s.shots[0]);
  return {
    n: sess.strings.length, ok: done.length, miss: sess.strings.length - done.length,
    fs: sess.strings.reduce((a, s) => a + (s.fs || 0), 0),
    avg: mean(react), best: react.length ? Math.min(...react) : null, worst: react.length ? Math.max(...react) : null, sd: sd(react),
    tAvg: mean(totals), tBest: totals.length ? Math.min(...totals) : null,
    split: mean(splits), splitBest: splits.length ? Math.min(...splits) : null,
    multi: done.some((s) => s.shots.length > 1),
    parOk: sess.par ? done.filter((s) => !(s.late || []).length && (!sess.shotsPer || s.shots.length >= sess.shotsPer)).length : null,
    perCue,
  };
}
function summaryHTML(sess) {
  const st = stats(sess);
  const box = (v, l, good) => `<div class="stat${good ? ' good' : ''}"><b>${v}</b><span>${l}</span></div>`;
  let h = '<div class="stats-grid">';
  if (st.multi) {
    h += box(f2(st.tAvg), 'Temps total moy.') + box(f2(st.tBest), 'Meilleur total', true) + box(f2(st.split), 'Split moyen');
    h += box(f2(st.avg), '1er tir moy.') + box(f2(st.splitBest), 'Meilleur split', true);
  } else {
    h += box(f2(st.avg), 'Moyenne') + box(f2(st.best), 'Meilleur', true) + box(f2(st.worst), 'Pire');
    if (st.n > 2) h += box(st.sd != null ? f2(st.sd) : '—', 'Régularité (σ)');
  }
  if (st.n > 1 || st.miss) h += box(`${st.ok}/${st.n}`, 'Réussis');
  if (st.fs) h += box(st.fs, 'Faux départs');
  if (st.parOk != null) h += box(`${st.parOk}/${st.n}`, `Dans le par ${f2(sess.par)}`);
  h += '</div>';
  const cues = Object.entries(st.perCue).filter(([k]) => k !== 'beep');
  if (cues.length > 1) h += '<div class="percue">' + cues.map(([k, a]) => `<span class="chip">${esc(CUES[k].label)} : <b>${f2(mean(a))}</b> (${a.length})</span>`).join('') + '</div>';
  h += '<table class="rtable"><tr><th>#</th><th>Signal</th><th>Temps</th><th>Détail</th></tr>';
  sess.strings.forEach((s, i) => {
    const last = s.shots.length ? s.shots[s.shots.length - 1] : null;
    const det = s.shots.length > 1 ? s.shots.map((x, j) => (j ? '+' + f2(x - s.shots[j - 1]) : f2(x))).join(' ') : '';
    const cls = !s.shots.length ? 'miss' : (s.late || []).length ? 'late' : '';
    h += `<tr><td>${i + 1}</td><td>${s.cue === 'beep' ? 'Bip' : esc(CUES[s.cue]?.label || s.cue)}</td><td class="t ${cls}">${last != null ? f2(last) : (s.end === 'stop' ? 'stop' : 'raté')}</td><td><small>${det}${s.fs ? ` ⚠${s.fs} faux départ` : ''}</small></td></tr>`;
  });
  return h + '</table>';
}

// =========================================================================
// UI : navigation
// =========================================================================
function showTab(name) {
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  if (name !== 'sound') { stopCapture(); stopTest(); }
  if (name === 'history') renderHistory();
  window.scrollTo(0, 0);
}
$$('.tabbar button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('#micPill').addEventListener('click', async () => {
  if (A.node) { if (runner && !runner.finished) return; A.micOff(); }
  else { try { await A.mic(); } catch { toast('Accès au micro refusé'); } }
});

// ---------- Timer ----------
function drillChips(c) {
  const ch = [];
  ch.push(c.startMode === 'manual' ? 'Départ manuel' : c.startMode === 'fixed' ? `Minuteur ${c.startDelay} s` : `Départ aléatoire ${c.startMin}–${c.startMax} s`);
  if (c.announce) ch.push('Annonce ready/standby');
  if (c.cueType === 'beep') ch.push('Bip');
  else ch.push(`${{ dir: 'Directions', num: 'Numéros', color: 'Couleurs' }[c.cueType]} : ${c.items[c.cueType].map((k) => CUES[k].label).join(' ')} (${c.cueSource === 'voice' ? 'voix' : 'tonalités'})`);
  if (c.reps > 1) ch.push(`×${c.reps} signaux`, c.intervalMode === 'fixed' ? `toutes les ${c.intFixed} s` : `intervalle ${c.intMin}–${c.intMax} s`);
  ch.push(c.shots === 0 ? 'Tirs illimités' : `${c.shots} tir${c.shots > 1 ? 's' : ''} / signal`);
  if (c.par) ch.push(`Par ${f2(c.par)}`);
  if (c.timeout) ch.push(`Max ${c.timeout} s`);
  ch.push(c.detect === 'mic' ? 'Arrêt au son du tir' : 'Arrêt au toucher');
  return ch.map((x) => `<span class="chip">${esc(x)}</span>`).join('');
}
function fillDrillSelect(sel, value) {
  const b = BUILTIN.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
  const c = customDrills.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
  sel.innerHTML = `<optgroup label="Modèles">${b}</optgroup>` + (c ? `<optgroup label="Mes exercices">${c}</optgroup>` : '');
  sel.value = value;
}
function fillProfileSelects() {
  for (const sel of $$('.profile-select')) {
    sel.innerHTML = profiles.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    sel.value = activeProfile().id;
  }
}
function renderTimer() {
  const d = getDrill(S.activeDrill);
  fillDrillSelect($('#drillSelect'), d.id);
  $('#drillSummary').innerHTML = drillChips(normalizeCfg(clone(d.cfg)));
  $('#startSub').textContent = d.cfg.detect === 'tap' ? 'Mode réflexe : touchez l\'écran au signal' : 'Le chrono s\'arrête au son de votre tir';
  const p = activeProfile(), hints = [];
  if (!p.peaks.length) hints.push('⚠ Profil non calibré : allez dans « Son du tir » pour enregistrer votre tir.');
  if (!S.latencyMeasured) hints.push('Conseil : mesurez la latence du téléphone (onglet Son du tir) pour des temps exacts.');
  if (!A.node) hints.push('Le micro s\'active au démarrage.');
  $('#timerHint').textContent = hints.join(' ');
  fillProfileSelects(); paintThreshold();
}
function renderLast() {
  const s = history[0], el = $('#lastResult');
  if (!s) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<h3>Dernière session</h3><p class="hint">${esc(s.drill)} · ${new Date(s.date).toLocaleString('fr-FR')}</p>` + summaryHTML(s);
}
$('#drillSelect').addEventListener('change', (e) => { S.activeDrill = e.target.value; saveS(); renderTimer(); loadEditor(S.activeDrill); });
for (const sel of $$('.profile-select')) sel.addEventListener('change', (e) => { S.activeProfile = e.target.value; saveS(); fillProfileSelects(); renderSound(); renderTimer(); });
$('#startBtn').addEventListener('click', () => { const r = new Runner(getDrill(S.activeDrill)); r.start(); });
$('#runStop').addEventListener('click', () => runner && runner.stop());
$('#runClose').addEventListener('click', closeRun);
$('#runAgain').addEventListener('click', () => { const d = runner.drill; runner = null; new Runner(d).start(); });
$('#runMain').addEventListener('pointerdown', (e) => runner && runner.tap(e));

// ---------- Éditeur d'exercice ----------
let editing = null;
function loadEditor(id) {
  const d = getDrill(id);
  editing = { id: d.id, name: d.name, builtin: !!d.builtin, cfg: normalizeCfg(clone(d.cfg)) };
  fillDrillSelect($('#drillEditSelect'), d.id);
  $('#drillName').value = d.name;
  $('#drillDelete').disabled = editing.builtin;
  $('#drillSave').textContent = editing.builtin ? 'Enregistrer une copie' : 'Enregistrer';
  renderForm();
}
function renderForm() {
  const c = editing.cfg;
  for (const el of $$('#drillForm [data-k]')) {
    const k = el.dataset.k;
    if (el.classList.contains('seg')) $$('button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === String(c[k])));
    else if (el.type === 'checkbox') el.checked = !!c[k];
    else el.value = c[k];
  }
  for (const el of $$('#drillForm .show-if')) {
    const m = el.dataset.when.match(/^(\w+)(!=|=|>)(.+)$/); const v = c[m[1]];
    el.hidden = !(m[2] === '=' ? String(v) === m[3] : m[2] === '!=' ? String(v) !== m[3] : +v > +m[3]);
  }
  if (c.cueType !== 'beep') {
    const set = CUE_SETS[c.cueType], sel = c.items[c.cueType];
    $('#cueItems').innerHTML = set.map((k) => `<label class="${sel.includes(k) ? 'on' : ''}"><input type="checkbox" value="${k}" ${sel.includes(k) ? 'checked' : ''}>${esc(CUES[k].label)}${CUES[k].fr && c.cueType !== 'num' ? ` <small>${esc(CUES[k].fr)}</small>` : ''}</label>`).join('');
    $('#toneHint').textContent = 'Tonalités : ' + set.map((k) => `${CUES[k].label} = ${CUES[k].toneTxt}`).join(', ') + '.';
  }
}
$('#drillForm').addEventListener('click', (e) => {
  const b = e.target.closest('.seg button'); if (!b) return;
  editing.cfg[b.parentElement.dataset.k] = b.dataset.v; renderForm();
});
$('#drillForm').addEventListener('change', (e) => {
  const el = e.target;
  if (el.closest('#cueItems')) {
    editing.cfg.items[editing.cfg.cueType] = $$('#cueItems input:checked').map((i) => i.value);
  } else if (el.dataset.k) {
    editing.cfg[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) : el.value;
  }
  renderForm();
});
$('#drillEditSelect').addEventListener('change', (e) => loadEditor(e.target.value));
function persistEditor(asNew) {
  const name = $('#drillName').value.trim() || 'Mon exercice';
  if (editing.cfg.cueType !== 'beep' && !editing.cfg.items[editing.cfg.cueType].length) { toast('Cochez au moins un signal'); return null; }
  const cfg = normalizeCfg(clone(editing.cfg));
  if (asNew || editing.builtin) {
    const d = { id: uid(), name: editing.builtin && name === editing.name ? name + ' (perso)' : name, cfg };
    customDrills.push(d); saveDrills(); loadEditor(d.id); return d;
  }
  const d = customDrills.find((x) => x.id === editing.id);
  d.name = name; d.cfg = cfg; saveDrills(); loadEditor(d.id); return d;
}
$('#drillSave').addEventListener('click', () => { if (persistEditor(false)) { toast('Exercice enregistré'); renderTimer(); } });
$('#drillSaveNew').addEventListener('click', () => { if (persistEditor(true)) { toast('Nouvel exercice créé'); renderTimer(); } });
$('#drillUse').addEventListener('click', () => {
  const orig = getDrill(editing.id);
  const dirty = JSON.stringify(normalizeCfg(clone(editing.cfg))) !== JSON.stringify(normalizeCfg(clone(orig.cfg))) || $('#drillName').value.trim() !== orig.name;
  let d = orig;
  if (dirty) d = persistEditor(false); if (!d) return;
  S.activeDrill = d.id; saveS(); renderTimer(); showTab('timer');
});
$('#drillDelete').addEventListener('click', () => {
  if (editing.builtin || !confirm(`Supprimer « ${editing.name} » ?`)) return;
  customDrills = customDrills.filter((d) => d.id !== editing.id); saveDrills();
  if (S.activeDrill === editing.id) { S.activeDrill = BUILTIN[0].id; saveS(); }
  loadEditor(S.activeDrill); renderTimer(); toast('Exercice supprimé');
});

// =========================================================================
// Son du tir : profils, calibration, test, latence
// =========================================================================
function renderSound() {
  const p = activeProfile();
  fillProfileSelects(); paintThreshold();
  $('#thSlider').value = p.threshold; $('#thVal').textContent = p.threshold.toFixed(1);
  $('#margin').value = S.margin; $('#marginVal').textContent = S.margin;
  $('#sigFilter').checked = S.sigFilter; $('#sigMin').value = S.sigMin; $('#sigVal').textContent = S.sigMin;
  $('#refractory').value = S.refractory; $('#refVal').textContent = S.refractory;
  $('#minReaction').value = S.minReaction; $('#minRVal').textContent = S.minReaction;
  $('#latency').value = S.latency;
  $('#profileInfo').textContent = p.peaks.length
    ? `Calibré sur ${p.peaks.length} tir(s) : ${p.peaks.map((x) => x.toFixed(1)).join(' / ')} dB. Seuil ${p.threshold.toFixed(1)} dB.${p.bands ? ' Empreinte sonore enregistrée.' : ''}`
    : 'Profil non calibré : enregistrez votre tir ci-dessous (ou réglez le seuil à la main).';
  $('#latResult').textContent = S.latencyMeasured
    ? `Latence mesurée : ${S.latency} ms.${S.selfDb != null ? ` Le micro capte le bip à ${S.selfDb.toFixed(1)} dB.` : ''}` : 'Latence non mesurée.';
}
$('#profNew').addEventListener('click', () => {
  const name = prompt('Nom du profil (ex. 9 mm stand couvert, Dry fire…)', 'Nouveau profil'); if (!name) return;
  const p = { id: uid(), name: name.slice(0, 30), threshold: -8, peaks: [], bands: null };
  profiles.push(p); S.activeProfile = p.id; saveProfiles(); saveS(); renderSound(); renderTimer();
});
$('#profRename').addEventListener('click', () => {
  const p = activeProfile(); const name = prompt('Nouveau nom', p.name); if (!name) return;
  p.name = name.slice(0, 30); saveProfiles(); renderSound(); renderTimer();
});
$('#profDelete').addEventListener('click', () => {
  if (profiles.length < 2) { toast('Il faut garder au moins un profil'); return; }
  const p = activeProfile(); if (!confirm(`Supprimer le profil « ${p.name} » ?`)) return;
  profiles = profiles.filter((x) => x !== p); S.activeProfile = profiles[0].id; saveProfiles(); saveS(); renderSound(); renderTimer();
});
$('#thSlider').addEventListener('input', (e) => { activeProfile().threshold = +e.target.value; $('#thVal').textContent = (+e.target.value).toFixed(1); saveProfiles(); paintThreshold(); if (testing) armTest(); });
$('#margin').addEventListener('input', (e) => {
  S.margin = +e.target.value; $('#marginVal').textContent = S.margin; saveS();
  const p = activeProfile(); if (p.peaks.length) { p.threshold = clamp(Math.min(...p.peaks) - S.margin, -60, -1); saveProfiles(); renderSound(); }
});
$('#sigFilter').addEventListener('change', (e) => { S.sigFilter = e.target.checked; saveS(); });
$('#sigMin').addEventListener('input', (e) => { S.sigMin = +e.target.value; $('#sigVal').textContent = S.sigMin; saveS(); });
$('#refractory').addEventListener('input', (e) => { S.refractory = +e.target.value; $('#refVal').textContent = S.refractory; saveS(); A.cfg({ refractoryMs: S.refractory }); });
$('#minReaction').addEventListener('input', (e) => { S.minReaction = +e.target.value; $('#minRVal').textContent = S.minReaction; saveS(); });
$('#latency').addEventListener('change', (e) => { S.latency = clamp(Math.round(+e.target.value || 0), 0, 500); S.latencyMeasured = true; saveS(); renderSound(); });

// --- Enregistrement du son du tir ---
let capture = null;
function evItem(cls, left, right) { return `<li class="${cls}"><span>${left}</span><span class="why">${right}</span></li>`; }
async function startCapture() {
  try { await A.mic(); } catch { toast('Accès au micro refusé'); return; }
  stopTest();
  capture = { hits: [] };
  await sleep(300);
  const th = Math.max(lin2db(A.level.noise) + 18, -42);
  A.cfg({ threshold: db2lin(th), armed: true, refractoryMs: 400 });
  A.onHit = (m) => {
    const db = lin2db(m.peak);
    capture.hits.push({ db, bands: m.bands });
    $('#captureList').insertAdjacentHTML('afterbegin', evItem('ok', `Tir ${capture.hits.length}`, `${db.toFixed(1)} dB`));
  };
  $('#captureList').innerHTML = evItem('', 'À l\'écoute…', `déclenche au-dessus de ${th.toFixed(0)} dB`);
  $('#captureBtn').textContent = '■ Terminer et enregistrer'; $('#captureBtn').classList.add('rec');
}
function stopCapture(save) {
  if (!capture) return;
  const c = capture; capture = null;
  A.onHit = null; A.cfg({ armed: false, refractoryMs: S.refractory });
  $('#captureBtn').textContent = '● Démarrer l\'enregistrement'; $('#captureBtn').classList.remove('rec');
  if (!save) return;
  if (!c.hits.length) { toast('Aucun tir capté'); return; }
  // garde les tirs les plus forts (évite qu'un bruit parasite fasse baisser le seuil)
  const top = Math.max(...c.hits.map((h) => h.db));
  const shots = c.hits.filter((h) => h.db >= top - 15);
  const p = activeProfile();
  p.peaks = shots.map((h) => +h.db.toFixed(1));
  p.threshold = clamp(Math.min(...p.peaks) - S.margin, -60, -1);
  p.bands = shots[0].bands.map((_, i) => mean(shots.map((h) => h.bands[i])));
  saveProfiles(); renderSound(); renderTimer();
  toast(`Profil calibré : seuil ${p.threshold.toFixed(1)} dB`);
}
$('#captureBtn').addEventListener('click', () => (capture ? stopCapture(true) : startCapture()));

// --- Test de détection ---
let testing = false;
function armTest() {
  const p = activeProfile();
  A.cfg({ threshold: db2lin(Math.max(p.threshold - 18, lin2db(A.level.noise) + 10, -60)), armed: true, refractoryMs: S.refractory });
}
async function startTest() {
  try { await A.mic(); } catch { toast('Accès au micro refusé'); return; }
  stopCapture(); testing = true; armTest();
  $('#testList').innerHTML = '';
  A.onHit = (m) => {
    const c = classify(m, activeProfile());
    const info = `${c.peakDb.toFixed(1)} dB${c.sim != null ? ` · ${c.sim} %` : ''}`;
    $('#testList').insertAdjacentHTML('afterbegin', evItem(c.ok ? 'ok' : 'no', c.ok ? '✔ Tir détecté' : `✖ Ignoré (${c.why})`, info));
    const items = $$('#testList li'); if (items.length > 40) items.at(-1).remove();
  };
  $('#testBtn').textContent = '■ Arrêter le test';
}
function stopTest() {
  if (!testing) return;
  testing = false; A.onHit = null; A.cfg({ armed: false });
  $('#testBtn').textContent = '▶ Lancer le test';
}
$('#testBtn').addEventListener('click', () => (testing ? stopTest() : startTest()));

// --- Mesure de latence (boucle haut-parleur → micro) ---
$('#latBtn').addEventListener('click', async () => {
  try { await A.mic(); } catch { toast('Accès au micro refusé'); return; }
  stopCapture(); stopTest();
  const btn = $('#latBtn'); btn.disabled = true; btn.textContent = 'Mesure en cours… silence !';
  await sleep(400);
  const th = Math.max(lin2db(A.level.noise) + 20, -45);
  A.ungate(); A.cfg({ threshold: db2lin(th), armed: true, refractoryMs: 300 });
  const t0 = A.now() + 0.3, times = [], res = [], peaks = [];
  for (let i = 0; i < 6; i++) { const t = t0 + i * 0.7; times.push(t); A.tone(t, S.beepFreq, 0.08, S.beepVol / 100); }
  A.onHit = (m) => {
    const i = times.findIndex((t) => m.time - t > 0 && m.time - t < 0.6);
    if (i >= 0) { res.push(m.time - times[i]); peaks.push(lin2db(m.peak)); times[i] = -99; }
  };
  await sleep((t0 + 6 * 0.7 - A.now() + 0.6) * 1000);
  A.onHit = null; A.cfg({ armed: false, refractoryMs: S.refractory });
  btn.disabled = false; btn.textContent = 'Mesurer la latence';
  if (res.length < 3) { $('#latResult').textContent = `Seulement ${res.length}/6 bips captés : montez le volume du téléphone et recommencez au calme.`; return; }
  res.sort((a, b) => a - b);
  S.latency = Math.round(res[Math.floor(res.length / 2)] * 1000);
  S.latencyMeasured = true; S.selfDb = Math.max(...peaks); saveS(); renderSound(); renderTimer();
  const p = activeProfile();
  if (S.selfDb + 4 >= -0.3 && p.threshold > -60) toast('Le bip sature le micro : les tirs pendant le bip devront être très forts. Baissez un peu le volume du bip si besoin.', 5000);
  else toast(`Latence : ${S.latency} ms`);
});

// =========================================================================
// Historique
// =========================================================================
function renderHistory() {
  const names = [...new Set(history.map((s) => s.drill))];
  const f = $('#histFilter'), cur = f.value;
  f.innerHTML = `<option value="">Tous les exercices</option>` + names.map((n) => `<option>${esc(n)}</option>`).join('');
  f.value = names.includes(cur) ? cur : '';
  const list = history.filter((s) => !f.value || s.drill === f.value);
  drawChart(list.slice(0, 40).reverse());
  $('#histList').innerHTML = list.length ? list.slice(0, 200).map((s) => {
    const st = stats(s);
    const main = st.multi ? `Total moy. <b>${f2(st.tAvg)}</b> · split <b>${f2(st.split)}</b>` : `Moy. <b>${f2(st.avg)}</b> · meilleur <b>${f2(st.best)}</b>`;
    return `<div class="hist-item" data-id="${s.id}">
      <div class="hist-head"><b>${esc(s.drill)}</b><span>${new Date(s.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span></div>
      <div class="hist-stats"><span>${main}</span><span>${st.ok}/${st.n} réussis</span>${st.fs ? `<span>⚠ ${st.fs} faux départ(s)</span>` : ''}</div>
      <div class="hist-detail" hidden></div>
    </div>`;
  }).join('') : '<p class="hint" style="text-align:center">Aucune session pour l\'instant.</p>';
}
$('#histFilter').addEventListener('change', renderHistory);
$('#histList').addEventListener('click', (e) => {
  const item = e.target.closest('.hist-item'); if (!item) return;
  if (e.target.closest('.del')) {
    if (!confirm('Supprimer cette session ?')) return;
    history = history.filter((s) => s.id !== item.dataset.id); saveHistory(); renderHistory(); renderLast(); return;
  }
  const det = $('.hist-detail', item);
  if (det.hidden) {
    const s = history.find((x) => x.id === item.dataset.id);
    det.innerHTML = summaryHTML(s) + `<div class="hist-actions"><button class="btn small danger del" type="button">Supprimer</button></div>`;
  }
  det.hidden = !det.hidden;
});
function drawChart(list) {
  const cv = $('#chart'), dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 300, h = 180;
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const pts = list.map((s) => { const st = stats(s); return { avg: st.multi ? st.tAvg : st.avg, best: st.multi ? st.tBest : st.best }; }).filter((p) => p.avg != null);
  $('#chartHint').textContent = pts.length < 2 ? 'Faites au moins 2 sessions pour voir votre progression.' : 'Orange : moyenne de la session · vert : meilleur temps (secondes).';
  if (!pts.length) return;
  const vals = pts.flatMap((p) => [p.avg, p.best]);
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = Math.max(0.05, (hi - lo) * 0.15); lo = Math.max(0, lo - pad); hi += pad;
  const L = 36, R = 8, Tp = 10, B = 18, X = (i) => L + (pts.length === 1 ? (w - L - R) / 2 : (i * (w - L - R)) / (pts.length - 1)), Y = (v) => Tp + (1 - (v - lo) / (hi - lo)) * (h - Tp - B);
  g.font = '11px system-ui'; g.fillStyle = '#8d96a8'; g.strokeStyle = '#2a2f3a'; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const v = lo + ((hi - lo) * i) / 4, y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.fillText(v.toFixed(2), 2, y + 4); }
  g.fillText('ancien', L, h - 4); g.textAlign = 'right'; g.fillText('récent', w - R, h - 4); g.textAlign = 'left';
  const line = (k, col) => {
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 2; g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(X(i), Y(p[k])) : g.moveTo(X(i), Y(p[k])))); g.stroke();
    pts.forEach((p, i) => { g.beginPath(); g.arc(X(i), Y(p[k]), 3, 0, 7); g.fill(); });
  };
  line('best', '#34d17a'); line('avg', '#ff7a1a');
}
const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
async function download(name, text, type) {
  const P = isNative() && window.Capacitor.Plugins;
  if (P && P.Filesystem && P.Share) {
    // Dans l'APK : fichier temporaire puis menu de partage Android (Drive, mail, WhatsApp, Fichiers…)
    try {
      const r = await P.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await P.Share.share({ title: name, files: [r.uri] });
    } catch (e) { if (!/cancel/i.test(String(e && (e.message || e)))) toast('Partage impossible : ' + (e.message || e)); }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
$('#exportCsv').addEventListener('click', () => {
  if (!history.length) { toast('Historique vide'); return; }
  const rows = ['date;exercice;serie;signal;tir;temps_s;split_s;hors_par;faux_departs'];
  for (const s of history) {
    const d = new Date(s.date).toLocaleString('fr-FR');
    s.strings.forEach((st, i) => {
      if (!st.shots.length) rows.push(`${d};${s.drill};${i + 1};${st.cue};;;;;${st.fs || 0}`);
      st.shots.forEach((t, j) => rows.push(`${d};${s.drill};${i + 1};${st.cue};${j + 1};${t.toFixed(3).replace('.', ',')};${j ? (t - st.shots[j - 1]).toFixed(3).replace('.', ',') : ''};${(st.late || []).includes(j) ? 'oui' : ''};${j ? '' : st.fs || 0}`));
    });
  }
  download(`fire-perf-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + rows.join('\n'), 'text/csv');
});
$('#clearHist').addEventListener('click', () => {
  if (!history.length || !confirm('Effacer tout l\'historique ? (irréversible)')) return;
  history = []; saveHistory(); renderHistory(); renderLast();
});

// =========================================================================
// Réglages
// =========================================================================
function renderSettings() {
  $('#beepFreq').value = S.beepFreq; $('#bfVal').textContent = S.beepFreq;
  $('#beepDur').value = S.beepDur; $('#bdVal').textContent = S.beepDur;
  $('#beepVol').value = S.beepVol; $('#bvVal').textContent = S.beepVol;
  $('#wakeLock').checked = S.wakeLock; $('#vibrate').checked = S.vibrate;
  renderVoices();
}
function renderVoices() {
  const groups = [['Directions', CUE_SETS.dir], ['Numéros', CUE_SETS.num], ['Couleurs', CUE_SETS.color], ['Annonces', ['ready', 'standby']]];
  $('#voiceList').innerHTML = groups.map(([g, keys]) => `<p class="lbl" style="margin-top:12px">${g}</p>` + keys.map((k) => `
    <div class="voice-row" data-k="${k}">
      <span class="w">${esc(CUES[k].label)}<small>${esc(CUES[k].fr)}</small></span>
      ${A.mine[k] ? '<span class="tag">ma voix</span>' : ''}
      <span class="acts">
        <button class="btn small play" type="button">▶</button>
        <button class="btn small rec-v" type="button">● Enr.</button>
        ${A.mine[k] ? '<button class="btn small danger del-v" type="button">✕</button>' : ''}
      </span>
    </div>`).join('')).join('');
}
function bindRange(id, key, lbl) {
  $(id).addEventListener('input', (e) => { S[key] = +e.target.value; $(lbl).textContent = S[key]; saveS(); });
}
bindRange('#beepFreq', 'beepFreq', '#bfVal'); bindRange('#beepDur', 'beepDur', '#bdVal'); bindRange('#beepVol', 'beepVol', '#bvVal');
$('#beepTest').addEventListener('click', async () => { await A.ensure(); A.cue('beep', A.now() + 0.05); });
$('#wakeLock').addEventListener('change', (e) => { S.wakeLock = e.target.checked; saveS(); });
$('#vibrate').addEventListener('change', (e) => { S.vibrate = e.target.checked; saveS(); });

function trimVoice(data, sr) {
  let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v));
  if (peak < 0.01) return null;
  const th = peak * 0.08;
  let a = 0; while (a < data.length && Math.abs(data[a]) < th) a++;
  let z = data.length - 1; while (z > a && Math.abs(data[z]) < th) z--;
  a = Math.max(0, a - Math.round(sr * 0.005)); z = Math.min(data.length, z + Math.round(sr * 0.06));
  const out = data.slice(a, z); for (let i = 0; i < out.length; i++) out[i] = (out[i] / peak) * 0.95;
  return out;
}
$('#voiceList').addEventListener('click', async (e) => {
  const row = e.target.closest('.voice-row'); if (!row) return;
  const k = row.dataset.k;
  await A.ensure(); await A.voicesReady;
  if (e.target.closest('.play')) { A.cue(k, A.now() + 0.05, 'voice'); return; }
  if (e.target.closest('.del-v')) { delete A.mine[k]; await idb.del(k); renderVoices(); return; }
  if (e.target.closest('.rec-v')) {
    try { await A.mic(); } catch { toast('Accès au micro refusé'); return; }
    if (runner && !runner.finished) return;
    const btn = e.target.closest('.rec-v'); btn.textContent = 'Parlez !'; btn.classList.add('rec');
    const chunks = []; A.onRec = (d) => chunks.push(d);
    A.rec(true); await sleep(1800); A.rec(false); await sleep(150); A.onRec = null;
    const len = chunks.reduce((s, c) => s + c.length, 0), all = new Float32Array(len);
    let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
    const out = trimVoice(all, A.ctx.sampleRate);
    if (!out) { toast('Rien entendu, recommencez plus près du micro'); renderVoices(); return; }
    A.mine[k] = A.toBuffer(out, A.ctx.sampleRate);
    await idb.put(k, { data: out, sr: A.ctx.sampleRate });
    renderVoices(); A.cue(k, A.now() + 0.2, 'voice'); toast('Voix enregistrée');
  }
});

$('#backupBtn').addEventListener('click', () => {
  download(`fire-perf-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'fire-perf', v: 1, settings: S, profiles, drills: customDrills, history }), 'application/json');
});
$('#restoreBtn').addEventListener('click', () => $('#restoreFile').click());
$('#restoreFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); if (d.app !== 'fire-perf') throw 0;
    if (!confirm('Remplacer les données actuelles par cette sauvegarde ?')) return;
    store.set('settings', d.settings || {}); store.set('profiles', d.profiles || []); store.set('drills', d.drills || []); store.set('history', d.history || []);
    location.reload();
  } catch { toast('Fichier de sauvegarde invalide'); }
});
$('#resetBtn').addEventListener('click', async () => {
  if (!confirm('Tout réinitialiser (réglages, profils, exercices, historique, voix) ?')) return;
  ['settings', 'profiles', 'drills', 'history'].forEach((k) => localStorage.removeItem('fp.' + k));
  try { for (const k of VOICE_KEYS) await idb.del(k); } catch {}
  location.reload();
});

// =========================================================================
// Démarrage
// =========================================================================
if (!S.activeProfile) { S.activeProfile = profiles[0].id; saveS(); }
saveProfiles();
renderTimer(); renderLast(); loadEditor(S.activeDrill); renderSound(); renderSettings(); renderHistory(); updateMicPill();
// Charge les voix perso pour afficher leur état dès l'ouverture
idb.all().then((m) => { for (const k of Object.keys(m)) A.mine[k] = A.mine[k] || true; renderVoices(); }).catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && runner && !runner.finished) wakeOn(); });
if ('serviceWorker' in navigator && !isNative() && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
