// Irányítás-panel (jobb oldalon): H billentyű vagy a gomb nyitja és zárja, alapból zárva.
const $ = (id) => document.getElementById(id);

const LISTS = {
  terminal: [
    ['W A S D / nyilak', 'mozgás'], ['Egér', 'nézelődés (előbb kattints a játékba)'], ['Shift', 'gyorsabb mozgás'], ['Szóköz', 'ugrás'],
    ['E', 'használat: pult, kapu, ajtó, ülés'], ['Esc', 'az egér elengedése'], ['G', 'grafika: alacsony / közepes / magas'], ['M', 'hang ki / be'], ['F', 'FPS-kijelző'], ['J', 'ugrás a szintek között'], ['H', 'ez a panel'],
  ],
  flight: [
    ['1 / 2 / 3', 'nézet: külső / pilótafülke / ülés'], ['Egérhúzás vagy nyilak', 'körbenézés a pilótafülkében (2) és az ülésből (3)'], ['Egérhúzás, görgő', 'külső nézet forgatása, közelítés (1)'],
    ['T', 'időgyorsítás'], ['P', 'kézi vezetés / robotpilóta váltás'], ['W / S', 'kézi: emelkedés / süllyedés'], ['A / D', 'kézi: kanyarodás balra / jobbra'], ['Shift / Z', 'kézi: gáz fel / le'], ['B', 'kézi: futómű ki / be'], ['V', 'kézi: fékszárny (lépcsőkben)'], ['K', 'kis térkép nagyítása'], ['N', 'útvonaltérkép (teljes képernyő)'], ['L', 'ugrás a leszállásig'], ['Szóköz', 'szünet'], ['R', 'újraindítás a kaputól'], ['E', 'kiszállás (megérkezés után)'],
    ['G', 'grafika'], ['M', 'hang ki / be'], ['F', 'FPS-kijelző'], ['J', 'ugrás a szintek között'], ['H', 'ez a panel'],
  ],
};

export function setControls(kind) {
  const list = $('ctrl-list');
  list.innerHTML = '';
  for (const [k, v] of LISTS[kind] || []) {
    const row = document.createElement('div');
    row.innerHTML = `<kbd></kbd><span></span>`;
    row.firstChild.textContent = k;
    row.lastChild.textContent = v;
    list.appendChild(row);
  }
}

export function toggleControls(force) {
  const p = $('ctrl-panel');
  const open = force ?? !p.classList.contains('open');
  p.classList.toggle('open', open);
}

export function initControls() {
  $('ctrl-btn').onclick = () => toggleControls();
  $('ctrl-close').onclick = () => toggleControls(false);
}
