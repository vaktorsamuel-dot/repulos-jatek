// Főmenü: indulási reptér, cél, légitársaság, gép, grafika, hang. Egy ígéretet ad vissza, ami a Start gombra teljesül.
import { planFlight } from '../flight/sim.js';
import { GRAPHICS, GRAPHICS_ORDER, loadGraphicsLevel } from '../perf.js';

const $ = (id) => document.getElementById(id);
// A 3 géptípus (A320, A380, 777) bármelyik légitársasággal, bármelyik úton választható.
// Honnan induljon a játék (ugorhatsz a szintek között, nem kell mindenen végigmenni)
export const STAGES = [
  ['terminal', '1 · A reptér előtt (alapértelmezett)'],
  ['checkin', '2 · Check-in kész, a csarnokban'],
  ['security', '3 · A biztonsági ellenőrzés után, a mólón'],
  ['gate', '4 · A kapunál, a híd nyitva'],
  ['seat', '5 · A gép ülésében, indulás előtt'],
  ['cruise', '6 · Utazómagasságban, repülés közben'],
  ['final', '7 · Leszállás előtt (végső beállás)'],
  ['arrival', '8 · Leszállás után, a célreptér terminálja'],
  ['exit', '9 · A célreptéren az útlevél után, a kijáratnál'],
];

export const SEAT_LETTERS = [['A', 'A – ablak (bal)'], ['B', 'B – középső (bal)'], ['C', 'C – folyosó (bal)'], ['D', 'D – folyosó (jobb)'], ['E', 'E – középső (jobb)'], ['F', 'F – ablak (jobb)']];
export const SEAT_KIND = { A: 'ablak, bal', B: 'középső, bal', C: 'folyosó, bal', D: 'folyosó, jobb', E: 'középső, jobb', F: 'ablak, jobb' };
export const parseSeat = (v) => { const m = /^(\d{1,2})([A-F])$/.exec(String(v || '').toUpperCase()); return m && +m[1] >= 1 && +m[1] <= 30 ? { row: +m[1], letter: m[2] } : { row: 12, letter: 'A' }; };

export function showMenu({ airports, airlines, aircraft, soundOn, defaults }) {
  return new Promise((resolve) => {
    const sel = { ...defaults, graphics: loadGraphicsLevel(), sound: soundOn };
    const fill = (el, items, value) => {
      el.innerHTML = '';
      for (const [v, label, disabled] of items) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = label;
        o.disabled = !!disabled;
        el.appendChild(o);
      }
      el.value = value;
    };
    const aps = Object.entries(airports).filter(([k]) => !k.startsWith('_')).map(([k, a]) => [k, `${a.city} – ${a.name} (${a.iata})`]);
    fill($('m-from'), aps, sel.from);
    fill($('m-to'), aps, sel.to);
    fill($('m-airline'), Object.entries(airlines).filter(([k]) => !k.startsWith('_')).map(([k, a]) => [k, `${a.name} (${a.code})`]), sel.airline);
    fill($('m-aircraft'), Object.entries(aircraft).filter(([k]) => !k.startsWith('_')).map(([id, a]) => [id, a.name]), sel.aircraft);
    fill($('m-stage'), STAGES, sel.stage || 'terminal');
    const seat0 = parseSeat(sel.seat);
    fill($('m-seat-letter'), SEAT_LETTERS, seat0.letter);
    fill($('m-seat-row'), Array.from({ length: 30 }, (_, i) => [String(i + 1), `${i + 1}. sor`]), String(seat0.row));
    $('m-name').value = sel.name || '';

    const gb = $('m-graphics');
    gb.innerHTML = '';
    for (const k of GRAPHICS_ORDER) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = GRAPHICS[k].label;
      b.dataset.k = k;
      b.onclick = () => { sel.graphics = k; mark(); };
      gb.appendChild(b);
    }
    const mark = () => {
      for (const b of gb.children) b.classList.toggle('on', b.dataset.k === sel.graphics);
      $('m-sound').checked = sel.sound;
    };

    const info = () => {
      sel.from = $('m-from').value;
      sel.to = $('m-to').value;
      sel.airline = $('m-airline').value;
      sel.stage = $('m-stage').value;
      sel.aircraft = $('m-aircraft').value;
      sel.seat = `${$('m-seat-row').value}${$('m-seat-letter').value}`;
      sel.name = $('m-name').value.trim().slice(0, 24);
      const same = sel.from === sel.to;
      $('m-start').disabled = same;
      if (same) {
        $('m-info').textContent = 'Az indulási és az érkezési reptér nem lehet ugyanaz.';
        return;
      }
      try {
        const p = planFlight(airports[sel.from], airports[sel.to], aircraft[sel.aircraft]?.performance);
        const km = Math.round(p.totalDistM / 1000);
        const min = Math.round(p.durationS / 60);
        $('m-info').textContent = `Útvonal: ${airports[sel.from].iata} → ${airports[sel.to].iata} · ${km.toLocaleString('hu-HU')} km · repülési idő kb. ${Math.floor(min / 60)} óra ${min % 60} perc (időgyorsítással rövidebb)`;
      } catch {
        $('m-info').textContent = '';
      }
    };
    for (const id of ['m-from', 'm-to', 'm-airline', 'm-aircraft', 'm-stage', 'm-seat-letter', 'm-seat-row']) $(id).onchange = info;
    $('m-name').oninput = info;
    $('m-sound').onchange = () => { sel.sound = $('m-sound').checked; };
    mark();
    info();
    $('menu').style.display = 'flex';
    $('m-start').onclick = () => {
      info();
      localStorage.setItem('graphics', sel.graphics);
      localStorage.setItem('menuSel', JSON.stringify({ from: sel.from, to: sel.to, airline: sel.airline, aircraft: sel.aircraft, name: sel.name, seat: sel.seat }));
      $('menu').style.display = 'none';
      resolve(sel);
    };
  });
}
