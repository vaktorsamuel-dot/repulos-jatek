// A letöltött GLB modellek ellenőrzése.
// Használat: npm run model:check -- public/models/a320.glb
import { readFileSync, statSync } from 'node:fs';
import { parseGlb, computeBounds, describeMaterials } from '../src/flight/glbInfo.js';

const file = process.argv[2];
if (!file) {
  console.error('Add meg a fájlt: npm run model:check -- public/models/a320.glb');
  process.exit(1);
}
const size = statSync(file).size;
const buf = readFileSync(file);
const { json } = parseGlb(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const b = computeBounds(json);
const { materials, images } = describeMaterials(json);
const mb = (x) => (x / 1048576).toFixed(2) + ' MB';

console.log(`Fájl: ${file}`);
console.log(`Méret: ${mb(size)} ${size < 10 * 1048576 ? '(a 10 MB-os határ alatt)' : '(FIGYELEM: 10 MB felett)'}`);
console.log(`Háromszög: ${b.triangles}, csúcs: ${b.vertices}`);
console.log(`Befoglaló doboz (glTF: X oldal, Y fel, Z előre): ${b.size.map((v) => v.toFixed(2)).join(' × ')} egység`);
console.log(`  X: ${b.min[0].toFixed(2)} … ${b.max[0].toFixed(2)} | Y: ${b.min[1].toFixed(2)} … ${b.max[1].toFixed(2)} | Z: ${b.min[2].toFixed(2)} … ${b.max[2].toFixed(2)}`);
console.log(`Animáció: ${(json.animations || []).length}, csomópont: ${(json.nodes || []).length}, háló: ${(json.meshes || []).length}`);
console.log(`Kiterjesztések: ${(json.extensionsUsed || []).join(', ') || 'nincs'}`);
console.log(`\nTextúrák (${images.length}):`);
for (const im of images) console.log(`  [${im.index}] ${im.name} · ${im.mime} · ${im.bytes != null ? mb(im.bytes) : 'külső'}`);
console.log(`\nAnyagok (${materials.length}):`);
for (const m of materials) {
  const c = m.baseColorFactor.map((x) => x.toFixed(2)).join(', ');
  console.log(`  [${m.index}] ${m.name} · szín (${c}) · ${m.baseColorImage != null ? 'textúrás (kép ' + m.baseColorImage + ')' : 'sima szín'} · fémes ${m.metallic} · érdes ${m.roughness}${m.alphaMode !== 'OPAQUE' ? ' · ' + m.alphaMode : ''}`);
}
const textured = materials.filter((m) => m.baseColorImage != null).length;
console.log('\nÁtfesthetőség:');
if (materials.length === 0) console.log('  Nincs anyag, nem festhető.');
else if (textured === 0) console.log('  Minden anyag sima színű: anyagonként színezhető (pl. törzs, vezérsík), így légitársaságonként egyszerűen átfesthető.');
else if (textured === materials.length) console.log('  Minden anyag textúrás: a festés a textúra cseréjével vagy színezésével oldható meg. Ha a textúrába égetett festés (logó, csíkok) van, az nem tűnik el.');
else console.log(`  Vegyes: ${textured} textúrás és ${materials.length - textured} sima színű anyag. A sima színűek közvetlenül átszínezhetők, a textúrásaknál a textúra tartalma számít.`);
