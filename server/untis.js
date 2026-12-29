// Rozvrh z veřejné stránky WebUntis školy. Bere se jen to, co tam vidí každý bez přihlášení.
// Zkratky učitelů se zahodí hned tady, do databáze ani do appky se nedostanou.
// Není to oficiální rozhraní: když ho Untis změní, appka ukazuje poslední uloženou verzi.
const ADRESSE = 'https://bs-regen.webuntis.com';
// Čísla tříd ve WebUntis platí jen pro školní rok 2026/27.
export const KLASSEN = { F11S: 1788, F11SW: 1791, F11T: 1794, F11W: 1797 };
export const GUELTIG = 300; // vteřiny, tedy 5 minut

const NAMEN = {
  Paed: 'Pädagogik/Psychologie', Lerncoach: 'Lerncoaching',
  E11: 'Förderung Englisch', M11: 'Förderung Mathematik', D11: 'Förderung Deutsch', BWL11: 'Förderung BWL',
  BWL: 'BWL', VWL: 'VWL', fpAn: 'fpA Anleitung', fpT: 'fpA Tätigkeit',
  fpV_S: 'fpA Vertiefung Soziales', fpV_Mu: 'fpA Vertiefung Musik', fpV_W: 'fpA Vertiefung Wirtschaft', fpV_T: 'fpA Vertiefung Technik',
};
// F11SW má profilové předměty souběžně: jedna půlka třídy je Sozial, druhá Wirtschaft.
const GRUPPE = { Paed: 'S', SuR: 'S', C: 'S', fpV_S: 'S', fpV_Mu: 'S', BWL: 'W', VWL: 'W', RL: 'W', fpV_W: 'W', BWL11: 'W' };
const PRAXIS = 'fpT', PRAXIS_ENDE = '16:30'; // praxe F11T ve škole končí v 16:30 (řekl David), večerní zápisy v Untis pro třídu neplatí
const name = x => (Object.hasOwn(NAMEN, x.shortName || '') ? NAMEN[x.shortName] : String(x.longName || x.shortName || '').replace(/ (FOS|ALLE)$/, '')).slice(0, 80);

export function lies(antwort, klasse) {
  if (!Array.isArray(antwort?.days)) throw new Error('Untis: unbekannte Antwort');
  const tage = {};
  for (const tag of antwort.days) {
    const stunden = [];
    for (const e of tag.gridEntries || []) {
      const teile = [1, 2, 3, 4, 5, 6, 7].flatMap(i => e['position' + i] || []);
      const von = typ => teile.filter(p => (p.current || p.removed)?.type === typ);
      const faecher = [...von('SUBJECT'), ...von('INFO')].map(p => name(p.current || p.removed));
      const raeume = von('ROOM').filter(p => p.current).map(p => String(p.current.shortName || '').slice(0, 20));
      const geaendert = typ => von(typ).some(p => p.removed && p.current);
      const info = e.status === 'CANCELLED' ? 'entfall' : e.type === 'EXAM' ? 'pruefung' : e.type === 'EVENT' ? ''
        : e.status === 'ADDITIONAL' ? (e.moved ? 'verlegt' : 'neu')
          : geaendert('SUBJECT') ? 'fach' : geaendert('ROOM') ? 'raum' : geaendert('TEACHER') ? 'vertretung' : e.status === 'CHANGED' ? 'anders' : '';
      const kurz = von('SUBJECT').map(p => (p.current || p.removed).shortName)[0] || '';
      const s = { kurz, von: String(e.duration?.start).slice(11, 16), bis: String(e.duration?.end).slice(11, 16), fach: [...new Set(faecher)].join(', ') || 'Termin', raum: raeume, info };
      if (/^\d\d:\d\d$/.test(s.von) && /^\d\d:\d\d$/.test(s.bis)) stunden.push(s);
    }
    // fpA Anleitung mají obě skupiny jindy: kdo ji má, pozná se podle toho, co má zrovna druhá půlka.
    for (const s of stunden) {
      s.gruppe = GRUPPE[s.kurz] || '';
      if (s.kurz !== 'fpAn') continue;
      const andere = new Set(stunden.filter(x => x.von < s.bis && s.von < x.bis).map(x => GRUPPE[x.kurz]).filter(Boolean));
      if (andere.size === 1) s.gruppe = andere.has('S') ? 'W' : 'S';
    }
    if (klasse === 'F11T') praxis(stunden);
    stunden.sort((a, b) => a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis) || a.fach.localeCompare(b.fach));
    const liste = [];
    for (const s of stunden) {
      const gleich = liste.find(x => x.fach === s.fach && x.info === s.info && x.gruppe === s.gruppe && (x.von === s.von && x.bis === s.bis || x.bis === s.von && x.raum.join() === s.raum.join()));
      if (gleich) { gleich.bis = s.bis; gleich.raum = [...new Set([...gleich.raum, ...s.raum])]; }
      else liste.push(s);
    }
    tage[tag.date] = liste.map(({ von, bis, fach, raum, info, gruppe }) => ({ von, bis, fach, raum: raum.join(', '), info, gruppe }));
  }
  return tage;
}

// Technik má praxi po skupinách v několika dílnách. Třída z toho vidí jeden řádek do konce praxe.
function praxis(stunden) {
  const alle = stunden.filter(s => s.kurz === PRAXIS), tag = alle.filter(s => s.von < PRAXIS_ENDE);
  for (const s of alle) stunden.splice(stunden.indexOf(s), 1);
  if (!tag.length) return;
  const an = tag.filter(s => s.info !== 'entfall'), l = an.length ? an : tag;
  const ende = x => x.map(s => s.bis).sort().at(-1);
  stunden.push({ kurz: PRAXIS, von: l.map(s => s.von).sort()[0], bis: ende(l) === ende(tag) ? PRAXIS_ENDE : ende(l), fach: 'Praktikum',
    raum: [...new Set(l.flatMap(s => s.raum))].sort(), info: an.length ? '' : 'entfall', gruppe: '' });
}

const plus = (tag, n) => { const [y, m, d] = tag.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export async function lade(klasse, montag, basis = ADRESSE) {
  const frage = new URLSearchParams({ start: montag, end: plus(montag, 4), format: 3, resourceType: 'CLASS', resources: KLASSEN[klasse], periodTypes: '', timetableType: 'STANDARD', layout: 'START_TIME' });
  const r = await fetch(`${basis}/WebUntis/api/rest/view/v1/timetable/entries?${frage}`, { headers: { 'anonymous-school': 'bs-regen', Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('Untis: HTTP ' + r.status);
  return lies(await r.json(), klasse);
}
