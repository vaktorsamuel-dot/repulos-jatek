// Egyszerű kijelző (HTML réteg a 3D nézet fölött). Minden felirat magyar.
import { PHASE_NAMES } from '../flight/sim.js';

const KT = 1.94384;
const FT = 3.28084;
const FPM = 196.85;
const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      title: $('hud-title'),
      route: $('hud-route'),
      credit: $('hud-credit'),
      speed: $('hud-speed'),
      alt: $('hud-alt'),
      vs: $('hud-vs'),
      hdg: $('hud-hdg'),
      phase: $('hud-phase'),
      left: $('hud-left'),
      status: $('hud-status'),
      fps: $('hud-fps'),
      overlay: $('overlay'),
      overlayText: $('overlay-text'),
      toast: $('toast'),
    };
    this._toastTimer = 0;
  }

  setStatic({ aircraftName, depAirport, arrAirport, depEnd, arrEnd, credit }) {
    this.el.title.textContent = aircraftName;
    this.el.route.textContent = `${depAirport.icao} ${depAirport.city} (${depEnd}) → ${arrAirport.icao} ${arrAirport.city} (${arrEnd})`;
    this.el.credit.textContent = credit || '';
  }

  update(s) {
    const e = this.el;
    e.speed.textContent = `${Math.round(s.v * KT)} kt`;
    e.alt.textContent = `${Math.round(s.altMsl * FT).toLocaleString('hu-HU')} láb`;
    e.vs.textContent = `${Math.round(s.vs * FPM).toLocaleString('hu-HU')} láb/perc`;
    e.hdg.textContent = `${String(Math.round(s.hdg) % 360).padStart(3, '0')}°`;
    e.phase.textContent = PHASE_NAMES[s.phase];
    const rem = Math.max(0, s.remainingSimS);
    const h = Math.floor(rem / 3600);
    const m = Math.floor((rem % 3600) / 60);
    e.left.textContent = `Hátralévő távolság: ${Math.round(s.dRem / 1000).toLocaleString('hu-HU')} km · Hátralévő idő: ${h}:${String(m).padStart(2, '0')}`;
    e.status.textContent = `Nézet: ${s.viewName} (1/2/3) · Idő: ${s.paused ? 'szünet' : s.timeScale + '×'} (T) · Grafika: ${s.graphics} (G)`;
    e.fps.textContent = s.showFps ? `${s.fps} FPS` : '';
  }

  overlay(text) {
    this.el.overlayText.textContent = text || '';
    this.el.overlay.style.display = text ? 'flex' : 'none';
  }

  toast(text, ms = 3500) {
    this.el.toast.textContent = text;
    this.el.toast.style.opacity = '1';
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => (this.el.toast.style.opacity = '0'), ms);
  }
}
