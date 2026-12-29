// Zkontroluje, že každý den každé třídy v appce i v kalendářích odpovídá JSON.
// Spusť: node nastroje/test.mjs
import fs from 'node:fs';
import { bauePlan, plus, istWochenende } from '../plan.js';
import { kalendar } from './kalendare.mjs';

const cti = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const data = JSON.parse(cti('data/blockplan.json'));
let dnu = 0, chyb = 0;
const over = (ok, zprava) => { if (!ok) { chyb++; console.log('CHYBA', zprava); } };

data.wochen.forEach((w, i) => over(w.montag === plus(data.wochen[0].montag, 7 * i), `chybí týden před ${w.montag}`));

for (const t of Object.keys(data.klassen)) {
  const p = bauePlan(data, t), soubor = cti(`kalender/${t}.ics`), zIcs = {}, uid = new Set();
  over(soubor === kalendar(data, t), `${t}: kalendář je starý, spusť node nastroje/kalendare.mjs`);
  for (const [, u, a, b, s] of soubor.matchAll(/UID:(\S+)[\s\S]*?DTSTART;VALUE=DATE:(\d+)\r\nDTEND;VALUE=DATE:(\d+)\r\nSUMMARY:(.*)\r/g)) {
    over(!uid.has(u), `${t}: dvakrát stejné UID ${u}`); uid.add(u);
    const den = x => `${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6)}`;
    for (let k = den(a); k < den(b); k = plus(k, 1)) if (!istWochenende(k)) { over(!zIcs[k], `${t} ${k}: dvě události`); zIcs[k] = s; }
  }
  // Odpočet volna: všechny odpočítané dny jsou volné a po nich přijde škola nebo praxe.
  for (let k = data.ersterSchultag; k <= data.sommerferienBis; k = plus(k, 1)) {
    const { anzahl, naechster } = p.freiAb(k);
    for (let i = 0; i < anzahl; i++) over(istWochenende(plus(k, i)) || p.tage[plus(k, i)] === 'F', `${t} ${k}: odpočet počítá i den, kdy není volno`);
    over(naechster ? 'SP'.includes(p.tage[naechster]) && naechster === plus(k, anzahl) : plus(k, anzahl) > data.sommerferienBis, `${t} ${k}: špatný první den po volnu`);
  }
  for (const w of data.wochen) {
    over(/^[SPF-]{5}$/.test(w[t]), `${t} ${w.montag}: neplatný týden ${w[t]}`);
    [...w[t]].forEach((typ, i) => {
      const k = plus(w.montag, i); dnu++;
      over((p.tage[k] || '-') === typ, `${t} ${k}: appka ${p.tage[k]}, JSON ${typ}`);
      const ics = zIcs[k] === 'Schule' ? 'S' : zIcs[k] === 'Praktikum' ? 'P' : zIcs[k] ? 'F' : '-';
      over(ics === typ, `${t} ${k}: kalendář ${zIcs[k]}, JSON ${typ}`);
      over(!data.feiertage[k] || typ === 'F', `${t} ${k}: svátek, ale JSON má ${typ}`);
    });
  }
}
console.log(chyb ? `${chyb} chyb` : `V pořádku: ${dnu} dnů, ${Object.keys(data.klassen).length} třídy, appka i kalendáře sedí s JSON.`);
process.exitCode = chyb ? 1 : 0;
