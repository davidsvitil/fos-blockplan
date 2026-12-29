// Rozvrh hodin: který týden stáhnout a který den ukázat na Heute.
import { plus, wochentag } from './plan.js';

export const montagVon = k => plus(k, -((wochentag(k) + 6) % 7));

// Příští školní den podle plánu, dnešek se nepočítá.
const naechsterSchultag = (plan, k) => Object.keys(plan.tage).filter(t => t > k && plan.tage[t] === 'S').sort()[0];

export function wochenFuer(plan, heute) {
  const n = naechsterSchultag(plan, heute);
  return [...new Set([heute, n].filter(Boolean).map(montagVon))];
}

// Dnešek, dokud neskončí poslední hodina. Potom první další den, kdy nějaké hodiny jsou.
export function naechsteStunden(plan, heute, zeit, stundenAm) {
  const h = stundenAm(heute);
  if (h ? h.some(s => s.bis > zeit) : plan.tage[heute] === 'S') return heute;
  const n = naechsterSchultag(plan, heute), ende = n || plus(heute, 7);
  for (let k = plus(heute, 1); k <= ende; k = plus(k, 1)) if (k === n || stundenAm(k)?.length) return k;
  return '';
}

// Musí se před hodinou s do jiné místnosti? Porovná se s tím, co skončilo naposled. Odpadlé hodiny se nepočítají.
export function raumWechsel(liste, s) {
  if (!s.raum || s.info === 'entfall') return false;
  const vorher = liste.filter(x => x.raum && x.info !== 'entfall' && x.bis <= s.von);
  const letzte = vorher.map(x => x.bis).sort().at(-1);
  const raeume = vorher.filter(x => x.bis === letzte).flatMap(x => x.raum.split(', '));
  return raeume.length > 0 && !s.raum.split(', ').some(r => raeume.includes(r));
}
