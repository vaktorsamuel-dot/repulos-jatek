// Főmenü: indulási reptér, cél, légitársaság, gép, grafika, hang. Egy ígéretet ad vissza, ami a Start gombra teljesül.
import { planFlight } from '../flight/sim.js';
import { GRAPHICS, GRAPHICS_ORDER, loadGraphicsLevel } from '../perf.js';

const $ = (id) => document.getElementById(id);
// A játékban pontosan ez a 3 gép lesz; amelyiknek még nincs adata az aircraft.json-ban, az szürke.
const ALL_AIRCRAFT = [['a320', 'Airbus A320'], ['a380', 'Airbus A380'], ['b777', 'Boeing 777']];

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
    fill($('m-aircraft'), ALL_AIRCRAFT.map(([id, name]) => [id, aircraft[id] ? name : `${name} – hamarosan (még nincs modell)`, !aircraft[id]]), sel.aircraft);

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
      sel.aircraft = $('m-aircraft').value;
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
    for (const id of ['m-from', 'm-to', 'm-airline', 'm-aircraft']) $(id).onchange = info;
    $('m-sound').onchange = () => { sel.sound = $('m-sound').checked; };
    mark();
    info();
    $('menu').style.display = 'flex';
    $('m-start').onclick = () => {
      localStorage.setItem('graphics', sel.graphics);
      localStorage.setItem('menuSel', JSON.stringify({ from: sel.from, to: sel.to, airline: sel.airline, aircraft: sel.aircraft }));
      $('menu').style.display = 'none';
      resolve(sel);
    };
  });
}
