// Hangok: mind a böngészőben, kódból készül (Web Audio), nincs letöltött hangfájl, nincs költség.
//  - hajtómű: a fázistól és a sebességtől függő zúgás (belső nézetben tompítva)
//  - utastér: halk, mély zúgás
//  - terminál: tömegzsivaj, lépések, kintről forgalom és szél
//  - jelzőhangok (csengő, sípolás) és bemondások (a böngésző beépített magyar hangja, ha van)
// M billentyű: hang ki/be.
import { PHASE } from './flight/sim.js';

// a hajtómű-tolóerő fázisonként (0 = alapjárat, 1 = felszálló tolóerő)
const THRUST = {
  [PHASE.GATE]: 0.0, [PHASE.PUSHBACK]: 0.06, [PHASE.TAXI_OUT]: 0.16, [PHASE.HOLD]: 0.14, [PHASE.ROLL]: 1.0, [PHASE.CLIMB]: 0.85,
  [PHASE.CRUISE]: 0.55, [PHASE.DESCENT]: 0.25, [PHASE.FINAL]: 0.4, [PHASE.ROLLOUT]: 0.6, [PHASE.TAXI_IN]: 0.14, [PHASE.PARKED]: 0.0,
};

export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = localStorage.getItem('sound') !== 'off';
    this.thrust = 0;
    this.stepT = 0;
    this.chain = 'none';
    this.speechOK = typeof speechSynthesis !== 'undefined';
  }

  /** Felhasználói kattintásra hívandó (a böngésző addig nem engedi a hangot). */
  start() {
    if (this.ctx) return this.ctx.resume?.();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? 0.8 : 0;
    this.master.connect(ctx.destination);

    // zajforrás (fehér zaj, hurkolva)
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const noise = () => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start(0, Math.random() * 2);
      return s;
    };

    // ---- repülés: hajtómű + szél + utastér
    this.flightBus = ctx.createGain();
    this.flightBus.gain.value = 0;
    this.viewFilter = ctx.createBiquadFilter(); // külső nézet: nyitott, belső: tompított
    this.viewFilter.type = 'lowpass';
    this.viewFilter.frequency.value = 5000;
    this.flightBus.connect(this.viewFilter).connect(this.master);
    this.engLow = ctx.createOscillator();
    this.engLow.type = 'sawtooth';
    this.engLow.frequency.value = 55;
    this.engHigh = ctx.createOscillator();
    this.engHigh.type = 'triangle';
    this.engHigh.frequency.value = 180;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 300;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engLow.connect(this.engFilter);
    this.engHigh.connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.flightBus);
    this.engLow.start();
    this.engHigh.start();
    this.roar = noise();
    this.roarFilter = ctx.createBiquadFilter();
    this.roarFilter.type = 'bandpass';
    this.roarFilter.frequency.value = 900;
    this.roarFilter.Q.value = 0.5;
    this.roarGain = ctx.createGain();
    this.roarGain.gain.value = 0;
    this.roar.connect(this.roarFilter).connect(this.roarGain).connect(this.flightBus);
    this.wind = noise();
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'highpass';
    this.windFilter.frequency.value = 1500;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.wind.connect(this.windFilter).connect(this.windGain).connect(this.flightBus);
    this.rumble = noise(); // futómű gördülése a kifutón
    this.rumbleFilter = ctx.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass';
    this.rumbleFilter.frequency.value = 140;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    this.rumble.connect(this.rumbleFilter).connect(this.rumbleGain).connect(this.flightBus);

    // ---- időjárás: eső és turbulencia (a repülés buszán, így a belső nézetben tompítva szól)
    this.rain = noise();
    const rhp = ctx.createBiquadFilter();
    rhp.type = 'highpass';
    rhp.frequency.value = 1200;
    const rlp = ctx.createBiquadFilter();
    rlp.type = 'lowpass';
    rlp.frequency.value = 7000;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    this.rain.connect(rhp).connect(rlp).connect(this.rainGain).connect(this.flightBus);
    this.turb = noise();
    const tlp = ctx.createBiquadFilter();
    tlp.type = 'lowpass';
    tlp.frequency.value = 180;
    this.turbGain = ctx.createGain();
    this.turbGain.gain.value = 0;
    this.turb.connect(tlp).connect(this.turbGain).connect(this.flightBus);
    this.creak = noise();
    this.creakFilter = ctx.createBiquadFilter();
    this.creakFilter.type = 'bandpass';
    this.creakFilter.frequency.value = 420;
    this.creakFilter.Q.value = 6;
    this.creakGain = ctx.createGain();
    this.creakGain.gain.value = 0;
    this.creak.connect(this.creakFilter).connect(this.creakGain).connect(this.flightBus);

    // ---- terminál: zsivaj, forgalom, szél
    this.termBus = ctx.createGain();
    this.termBus.gain.value = 0;
    this.termBus.connect(this.master);
    this.crowd = noise();
    const cf = ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 650;
    cf.Q.value = 0.8;
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    this.crowd.connect(cf).connect(this.crowdGain).connect(this.termBus);
    this.lfo = ctx.createOscillator(); // a zsivaj hullámzik
    this.lfo.frequency.value = 0.23;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 120;
    this.lfo.connect(lfoG).connect(cf.frequency);
    this.lfo.start();
    this.traffic = noise();
    const tf = ctx.createBiquadFilter();
    tf.type = 'lowpass';
    tf.frequency.value = 260;
    this.trafficGain = ctx.createGain();
    this.trafficGain.gain.value = 0;
    this.traffic.connect(tf).connect(this.trafficGain).connect(this.termBus);
    this.hum = ctx.createOscillator(); // mély zúgás az épületben / utastérben
    this.hum.type = 'sine';
    this.hum.frequency.value = 62;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.hum.connect(this.humGain).connect(this.termBus);
    this.hum.start();
  }

  setEnabled(on) {
    this.enabled = on;
    localStorage.setItem('sound', on ? 'on' : 'off');
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
    if (!on && this.speechOK) speechSynthesis.cancel();
  }

  toggle() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  _set(param, v, tc = 0.15) {
    param.setTargetAtTime(v, this.ctx.currentTime, tc);
  }

  /** Mód váltása: 'terminal' vagy 'flight' (a másik hangjai elhalkulnak). */
  setBus(which) {
    if (!this.ctx) return;
    this._set(this.termBus.gain, which === 'terminal' ? 1 : 0, 0.3);
    this._set(this.flightBus.gain, which === 'flight' ? 1 : 0, 0.3);
    this.chain = which;
  }

  /** Terminál: képkockánként. */
  terminalTick(dt, { zone, moving, running }) {
    if (!this.ctx || this.chain !== 'terminal') return;
    const inPlane = zone === 'plane';
    const outside = zone === 'outside';
    const bridge = zone === 'pier';
    this._set(this.crowdGain.gain, inPlane ? 0.025 : bridge ? 0.03 : outside ? 0.05 : 0.16);
    this._set(this.trafficGain.gain, outside ? 0.35 : 0.02);
    this._set(this.humGain.gain, inPlane ? 0.1 : 0.02);
    if (moving) {
      this.stepT -= dt;
      if (this.stepT <= 0) {
        this.stepT = running ? 0.28 : 0.45;
        this._step(outside ? 2200 : 1500);
      }
    } else this.stepT = 0;
  }

  _step(freq) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq * (0.8 + Math.random() * 0.4);
    f.Q.value = 1.2;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    s.connect(f).connect(g).connect(this.termBus);
    s.start(t, Math.random());
    s.stop(t + 0.12);
  }

  /** Repülés: képkockánként. */
  flightTick(dt, { phase, speed, view, timeScale }) {
    if (!this.ctx || this.chain !== 'flight') return;
    const target = THRUST[phase] ?? 0.3;
    this.thrust += (target - this.thrust) * Math.min(1, dt * 0.6);
    const th = this.thrust;
    const inside = view !== 1;
    const quiet = timeScale > 1 ? 0.5 : 1;
    this._set(this.viewFilter.frequency, inside ? 1100 : 6000, 0.2);
    this._set(this.engLow.frequency, 48 + th * 60, 0.3);
    this._set(this.engHigh.frequency, 150 + th * 330, 0.3);
    this._set(this.engFilter.frequency, 260 + th * 900, 0.3);
    const ground = phase <= PHASE.ROLL || phase >= PHASE.ROLLOUT;
    this._set(this.engGain.gain, (0.03 + th * 0.2) * quiet, 0.3);
    this._set(this.roarFilter.frequency, 500 + th * 1500, 0.3);
    this._set(this.roarGain.gain, th * th * 0.34 * quiet, 0.3);
    this._set(this.windGain.gain, Math.min(1, speed / 230) ** 2 * 0.22 * quiet, 0.3);
    this._set(this.rumbleGain.gain, ground ? Math.min(1, speed / 60) * 0.4 : 0, 0.2);
  }

  /** Eső és turbulencia hangja (0–1 szint); a repülés közben képkockánként hívva. */
  weatherTick(dt, { rain = 0, turb = 0 }) {
    if (!this.ctx || this.chain !== 'flight') return;
    this._set(this.rainGain.gain, rain * 0.3, 0.4);
    this._set(this.turbGain.gain, turb * 0.9, 0.25);
    // a hullámzó recsegés a turbulencia erősödésével
    this._creakT = (this._creakT || 0) + dt;
    const wob = 0.5 + 0.5 * Math.sin(this._creakT * 2.3 + Math.sin(this._creakT * 0.7) * 2);
    this._set(this.creakGain.gain, turb * turb * wob * 0.05, 0.1);
    this._set(this.creakFilter.frequency, 330 + 260 * Math.sin(this._creakT * 0.9), 0.2);
  }

  /** Rövid jelzőhang. kind: 'ding' (csengő), 'beep' (sípolás), 'chime' (utastér-bemondás előtt) */
  cue(kind = 'ding') {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const notes = kind === 'beep' ? [[1000, 0, 0.18]] : kind === 'chime' ? [[880, 0, 0.35], [660, 0.3, 0.5]] : [[1318, 0, 0.25], [1760, 0.12, 0.4]];
    for (const [f, off, dur] of notes) {
      const o = ctx.createOscillator();
      o.type = kind === 'beep' ? 'square' : 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + off);
      g.gain.exponentialRampToValueAtTime(kind === 'beep' ? 0.12 : 0.25, t + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + off + dur);
      o.connect(g).connect(this.master);
      o.start(t + off);
      o.stop(t + off + dur + 0.05);
    }
  }

  /** Bemondás: jelzőhang, majd a böngésző beépített magyar hangja (ha nincs, csak a jelzőhang szól). */
  say(text) {
    if (!this.ctx || !this.enabled) return;
    this.cue('chime');
    if (!this.speechOK) return;
    setTimeout(() => {
      if (!this.enabled) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'hu-HU';
      const v = speechSynthesis.getVoices().find((x) => x.lang?.toLowerCase().startsWith('hu'));
      if (v) u.voice = v;
      u.rate = 0.95;
      u.volume = 0.85;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }, 900);
  }
}
