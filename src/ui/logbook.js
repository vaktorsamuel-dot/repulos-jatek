// Utasnapló: meglátogatott repterek, repült utak, összes km, repterenként egy pecsét. A böngészőben (localStorage) tárolódik.
// Csak a ténylegesen végigrepült út számít bele a kilométerekbe és a pecsétekbe; az ugrással (L, J, kezdés a levegőből) megtett út külön jelölve külön listában szerepel.
const KEY = 'flightLog';
const $ = (id) => document.getElementById(id);

export function loadLog() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { trips: Array.isArray(v.trips) ? v.trips : [] };
  } catch {
    return { trips: [] };
  }
}

function save(log) {
  try { localStorage.setItem(KEY, JSON.stringify(log)); } catch { /* tele a tár: a játék fut tovább */ }
}

/** Befejezett út rögzítése. jumped: igaz, ha az út egy részét ugrással tették meg. */
export function recordTrip({ from, to, fromCity, toCity, airline, aircraft, km, jumped, name }) {
  const log = loadLog();
  log.trips.push({ from, to, fromCity, toCity, airline, aircraft, km: Math.round(km), jumped: !!jumped, name: name || '', t: Date.now() });
  if (log.trips.length > 500) log.trips.splice(0, log.trips.length - 500);
  save(log);
}

export function summarize(log) {
  const flown = log.trips.filter((t) => !t.jumped);
  const jumped = log.trips.filter((t) => t.jumped);
  const stamps = new Map();
  for (const t of flown) {
    for (const [code, city] of [[t.from, t.fromCity], [t.to, t.toCity]]) {
      const s = stamps.get(code) || { code, city, n: 0, last: 0 };
      s.n += 1;
      s.last = Math.max(s.last, t.t);
      stamps.set(code, s);
    }
  }
  return { flown, jumped, stamps: [...stamps.values()].sort((a, b) => b.last - a.last), km: flown.reduce((n, t) => n + t.km, 0) };
}

const fmtDate = (ms) => new Date(ms).toLocaleDateString('hu-HU', { year: 'numeric', month: 'short', day: 'numeric' });
const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

function stampEl(s, iata) {
  const d = document.createElement('div');
  d.className = 'stamp';
  const h = hue(s.code);
  d.style.setProperty('--sc', `hsl(${h} 62% 62%)`);
  d.style.transform = `rotate(${((h % 21) - 10)}deg)`;
  d.innerHTML = '<b></b><i></i><span></span><small></small>';
  d.children[0].textContent = iata(s.code);
  d.children[1].textContent = s.city;
  d.children[2].textContent = fmtDate(s.last);
  d.children[3].textContent = s.n > 1 ? `${s.n}× érintve` : '1× érintve';
  return d;
}

function row(t, label) {
  const li = document.createElement('li');
  const a = document.createElement('span');
  a.textContent = `${t.fromCity} → ${t.toCity}`;
  const b = document.createElement('span');
  b.textContent = `${t.km.toLocaleString('hu-HU')} km · ${t.airline} · ${fmtDate(t.t)}${label ? ` · ${label}` : ''}`;
  li.append(a, b);
  return li;
}

/** @param {(icao:string)=>string} iata ICAO → IATA kód a pecsétekhez */
export function renderLog(iata = (c) => c) {
  const log = loadLog();
  const S = summarize(log);
  const box = $('log-body');
  box.innerHTML = '';
  const stats = document.createElement('div');
  stats.className = 'log-stats';
  for (const [v, l] of [[S.flown.length, 'befejezett út'], [`${S.km.toLocaleString('hu-HU')} km`, 'összesen repülve'], [S.stamps.length, 'meglátogatott reptér'], [S.jumped.length, 'ugrással megtett út']]) {
    const c = document.createElement('div');
    c.innerHTML = '<b></b><span></span>';
    c.firstChild.textContent = v;
    c.lastChild.textContent = l;
    stats.appendChild(c);
  }
  box.appendChild(stats);
  const h1 = document.createElement('h3');
  h1.textContent = 'Pecsétek';
  box.appendChild(h1);
  const wall = document.createElement('div');
  wall.className = 'stamp-wall';
  if (!S.stamps.length) wall.textContent = 'Még nincs pecsét. Repülj végig egy utat (ugrás nélkül), és a két repteret megkapod.';
  for (const s of S.stamps) wall.appendChild(stampEl(s, iata));
  box.appendChild(wall);
  const h2 = document.createElement('h3');
  h2.textContent = 'Repült utak';
  box.appendChild(h2);
  const ul = document.createElement('ul');
  ul.className = 'log-list';
  for (const t of S.flown.slice().reverse().slice(0, 30)) ul.appendChild(row(t));
  if (!S.flown.length) ul.innerHTML = '<li><span>Még nincs végigrepült út.</span></li>';
  box.appendChild(ul);
  if (S.jumped.length) {
    const h3 = document.createElement('h3');
    h3.textContent = 'Ugrással megtett utak (nem számítanak a km-be és a pecsétekbe)';
    box.appendChild(h3);
    const u2 = document.createElement('ul');
    u2.className = 'log-list jumped';
    for (const t of S.jumped.slice().reverse().slice(0, 20)) u2.appendChild(row(t, 'ugrással'));
    box.appendChild(u2);
  }
}

export function initLogUi(iata) {
  $('m-log').onclick = () => { renderLog(iata); $('log-modal').style.display = 'flex'; };
  $('log-close').onclick = () => { $('log-modal').style.display = 'none'; };
  $('log-clear').onclick = () => {
    if (confirm('Biztosan törlöd az utasnaplót?')) { localStorage.removeItem(KEY); renderLog(iata); }
  };
}
