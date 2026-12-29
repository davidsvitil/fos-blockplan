// Výpočty s plánem. Používá je appka i skripty ve složce nastroje.
// Den je všude text 'RRRR-MM-DD' v místním čase, nikdy přes toISOString().

export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const NAMEN = { S: 'Schule', P: 'Praktikum', F: 'Ferien' };

export const zwei = n => String(n).padStart(2, '0');
export const key = d => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
export const datum = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const plus = (k, n) => { const d = datum(k); return key(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
export const wochentag = k => datum(k).getDay();
export const istWochenende = k => wochentag(k) % 6 === 0;
export const kurz = k => { const d = datum(k); return `${d.getDate()}. ${MONATE[d.getMonth()].slice(0, 3)}`; };
export const lang = k => { const d = datum(k); return `${d.getDate()}. ${MONATE[d.getMonth()]}`; };

export const abstand = (a, b) => Math.round((datum(b) - datum(a)) / 864e5);

// Z dat jedné třídy udělá:
//   tage:    { den: 'S' | 'P' | 'F' }
//   bloecke: [{ t, a, b, n }] = typ, první den, poslední den, počet pracovních dnů
export function bauePlan(daten, klasse) {
  const tage = {}, bloecke = [];
  const eintragen = (k, t) => {
    tage[k] = t;
    const letzter = bloecke[bloecke.length - 1];
    if (letzter && letzter.t === t) { letzter.b = k; letzter.n++; }
    else bloecke.push({ t, a: k, b: k, n: 1 });
  };
  let ende;
  for (const woche of daten.wochen) {
    [...woche[klasse]].forEach((t, i) => {
      const k = plus(woche.montag, i);
      if (t !== '-') eintragen(k, t);
      ende = k;
    });
  }
  // Po posledním týdnu v JSON jsou až do konce letní prázdniny.
  for (let k = plus(ende, 1); k <= daten.sommerferienBis; k = plus(k, 1)) {
    if (!istWochenende(k)) eintragen(k, 'F');
  }
  // Svátky o víkendu se jen obarví, do bloků nepatří.
  for (const k in daten.feiertage) if (istWochenende(k)) tage[k] = 'F';

  // Název volného dne platí jen tam, kde má třída opravdu volno.
  const frei = k => tage[k] === 'F' ? daten.feiertage[k] || (daten.frei[k] || '').replace(/\s*\(.*\)$/, '') : '';
  // Kolik dní je od dne k (včetně) volno, víkendy se počítají, a kdy se jde zase do školy nebo na praxi.
  const freiAb = k => {
    let d = k;
    while (d <= daten.sommerferienBis && (d < daten.ersterSchultag || istWochenende(d) || tage[d] === 'F')) d = plus(d, 1);
    return { anzahl: abstand(k, d), naechster: d <= daten.sommerferienBis ? d : '' };
  };
  return {
    tage, bloecke, frei, freiAb,
    tagName: k => frei(k) || NAMEN[tage[k]] || 'Frei',
    blockName: b => (b.n === 1 && frei(b.a)) || NAMEN[b.t],
    blockIndex: k => bloecke.findIndex(b => k >= b.a && k <= b.b),
  };
}
