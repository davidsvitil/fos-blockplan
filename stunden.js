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
