// Vytvoří kalender/<třída>.ics z data/blockplan.json.
// Spusť po každé změně plánu: node nastroje/kalendare.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bauePlan, plus } from '../plan.js';

const koren = new URL('../', import.meta.url);
const ics = k => k.replaceAll('-', '');
const text = s => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
// Řádek v ICS smí mít nejvýš 75 bajtů, delší se zalomí a pokračuje mezerou.
function zalom(radek) {
  const casti = []; let ted = '';
  for (const z of radek) {
    if (Buffer.byteLength(ted + z) > 73) { casti.push(ted); ted = ''; }
    ted += z;
  }
  return [...casti, ted].join('\r\n ');
}

export function kalendar(data, trida) {
  const p = bauePlan(data, trida);
  const r = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FOS Blockplan//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${text('Blockplan ' + trida)}`, 'X-WR-TIMEZONE:Europe/Berlin', 'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H'];
  for (const b of p.bloecke) {
    r.push('BEGIN:VEVENT',
      `UID:${trida}-${ics(b.a)}@fos-blockplan`, // stejný blok má vždy stejné UID, proto nevzniknou duplicity
      `DTSTAMP:${ics(data.stand)}T000000Z`,
      `DTSTART;VALUE=DATE:${ics(b.a)}`,
      `DTEND;VALUE=DATE:${ics(plus(b.b, 1))}`, // konec je v ICS den PO posledním dni
      `SUMMARY:${text(p.blockName(b))}`,
      `DESCRIPTION:${text('Inoffizielles Projekt von Schülern. Im Zweifel gilt immer der Plan der Schule.')}`,
      'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  r.push('END:VCALENDAR');
  return r.map(zalom).join('\r\n') + '\r\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = JSON.parse(fs.readFileSync(new URL('data/blockplan.json', koren), 'utf8'));
  fs.mkdirSync(new URL('kalender/', koren), { recursive: true });
  for (const t of Object.keys(data.klassen)) {
    fs.writeFileSync(new URL(`kalender/${t}.ics`, koren), kalendar(data, t));
    console.log(`kalender/${t}.ics hotovo`);
  }
}
