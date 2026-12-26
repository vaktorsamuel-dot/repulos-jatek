// Indulási tábla és kapukiosztás. Minden reptéren ugyanaz az épület; a járatok, a pultok és a kapuk a reptértől és a járatodtól függnek.
// Minden légitársaságnak pontosan egy járata van: egy check-in pultsorral (3 pult) és egy kapuval (A1…A8).
// Az úti célok a játék repterei és néhány kitalált járat nagyvárosai (csak díszlet).
export const GATE_COUNT = 8;
export const GATE_LABELS = Array.from({ length: GATE_COUNT }, (_, i) => `A${i + 1}`);
export const DESKS_PER_AIRLINE = 3;

const EXTRA_DEST = ['Frankfurt', 'Párizs', 'Isztambul', 'Amszterdam', 'Róma', 'Madrid', 'Bécs', 'Dubaj', 'Varsó', 'Prága', 'Lisszabon', 'Athén'];

const hash = (str) => {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
};

/**
 * @returns {{rows:Array, my:object, myGate:number}} sorok légitársaság-sorrendben (az airlines.json sorrendje = a pultsorok sorrendje)
 */
export function buildFlights({ depCode, depCity, destCity, destIata, airlines, myAirline, flightNo, airports }) {
  const all = Object.keys(airlines).filter((k) => !k.startsWith('_'));
  const seed = hash(depCode + myAirline + destCity);
  // a terminálban 8 pultsor és 8 kapu van: a te légitársaságod + 7 másik (reptértől függően más-más)
  const others = all.filter((k) => k !== myAirline).sort((a, b) => hash(depCode + a) - hash(depCode + b)).slice(0, GATE_COUNT - 1);
  const ids = all.filter((k) => k === myAirline || others.includes(k));
  // az én kapum a déli oldali kapuk egyike (A1…A4), reptértől és járattól függően
  const myGate = seed % 4;
  const free = [];
  for (let g = 0; g < GATE_COUNT; g++) if (g !== myGate) free.push(g);
  // a többi légitársaság kapui keverve
  for (let i = free.length - 1; i > 0; i--) {
    const j = hash(depCode + 'g' + i) % (i + 1);
    [free[i], free[j]] = [free[j], free[i]];
  }
  const cities = [...Object.entries(airports).filter(([k, a]) => !k.startsWith('_') && a.city !== depCity).map(([, a]) => [a.city, a.iata]), ...EXTRA_DEST.filter((c) => c !== depCity && c !== destCity).map((c) => [c, ''])];
  const rows = [];
  let fi = 0, ci = 0;
  ids.forEach((id, b) => {
    const mine = id === myAirline;
    const a = airlines[id];
    let city, iata;
    if (mine) { city = destCity; iata = destIata; } else { [city, iata] = cities.filter(([c]) => c !== destCity)[(ci++ + seed) % Math.max(1, cities.filter(([c]) => c !== destCity).length)]; }
    const gate = mine ? myGate : free[fi++];
    const minutes = 10 * 60 + 25 + b * 15 + (hash(id + depCode) % 7);
    rows.push({
      id, mine, block: b, airline: a.name, code: a.code,
      flight: mine ? flightNo : `${a.code} ${100 + (hash(id + depCode + city) % 900)}`,
      dest: city, destIata: iata,
      time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
      desks: [b * DESKS_PER_AIRLINE + 1, (b + 1) * DESKS_PER_AIRLINE],
      gate, gateLabel: GATE_LABELS[gate],
      status: mine ? 'Check-in' : ['Check-in', 'Időben', 'Beszállás', 'Időben'][hash(id) % 4],
    });
  });
  return { rows, my: rows.find((r) => r.mine), myGate };
}
