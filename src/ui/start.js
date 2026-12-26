// Nyitóképernyő: "Flight Simulator" cím, forgó földgömb a háttérben. A Start gomb a betöltés végéig "Betöltés…".
import { Globe } from './globe.js';

const $ = (id) => document.getElementById(id);
let globe = null;

export async function showStart() {
  const el = $('start');
  el.style.display = 'flex';
  const btn = $('start-btn');
  btn.disabled = true;
  btn.textContent = 'Betöltés…';
  await new Promise((r) => setTimeout(r, 30)); // hagyjuk kirajzolódni a címet
  globe = new Globe($('start-globe'));
  globe.start();
  // kész: a betűtípusok és az oldal elemei betöltődtek (és legalább egy pillanatra látszik a "Betöltés…")
  await Promise.all([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => (document.readyState === 'complete' ? r() : window.addEventListener('load', r, { once: true }))), new Promise((r) => setTimeout(r, 900))]);
  btn.disabled = false;
  btn.textContent = 'Start';
  await new Promise((r) => (btn.onclick = r));
  el.classList.add('out');
  await new Promise((r) => setTimeout(r, 400));
  el.style.display = 'none';
  globe.stop();
  globe = null;
}
