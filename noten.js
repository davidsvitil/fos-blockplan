// Předměty a výpočet známek podle FOBOSO (školní řád FOS v Bavorsku, znění od 1. 8. 2026).
// Předměty: Anlage 1, 11. ročník. Výpočet: § 13 (praxe), § 19 odst. 6 (zaokrouhlení), § 21 (pololetí a rok).
export const FPA = 'fpA';
const ALLE = ['Deutsch', 'Englisch', 'Mathematik', 'Geschichte'];
const PROFIL = {
  W: ['BWL', 'VWL', 'Rechtslehre'],
  T: ['Physik', 'KIT', 'Chemie'],
  S: ['Pädagogik/Psychologie', 'Sozialwirtschaft und Recht', 'Chemie'],
};
const ZWEIG = { F11W: 'W', F11T: 'T', F11S: 'S' };

// F11SW je smíšená, obor si tam žák vybere sám.
export const waehltZweig = klasse => klasse === 'F11SW';
export const faecherFuer = (klasse, zweig) => [...ALLE, ...(PROFIL[waehltZweig(klasse) ? zweig : ZWEIG[klasse]] || []), FPA];

export const ARTEN_FACH = ['Schulaufgabe', 'Kurzarbeit', 'Ex', 'Mündlich', 'Referat'];
export const ARTEN_FPA = ['Betrieb', 'Anleitung', 'Vertiefung'];
export const artenFuer = fach => fach === FPA ? ARTEN_FPA : ARTEN_FACH;

const mittel = werte => werte.reduce((s, w) => s + w, 0) / werte.length;
// Od n,50 nahoru, ale všechno pod 1,00 je 0 bodů. Malý přídavek vyrovná nepřesnost počítače u desetin.
export const runde = x => x + 1e-9 < 1 ? 0 : Math.floor(x + 0.5 + 1e-9);
// Slovní stupně podle § 19 odst. 1: 13–15, 10–12, 7–9, 4–6, 1–3, 0 bodů.
export const STUFEN = ['', 'sehr gut', 'gut', 'befriedigend', 'ausreichend', 'mangelhaft', 'ungenügend'];
export const note = punkte => punkte === 0 ? 6 : 6 - Math.ceil(punkte / 3);

// Pololetí v jednom předmětu: { schnitt, punkte }, nebo null bez známek.
export function halbjahr(fach, noten) {
  if (!noten.length) return null;
  let schnitt;
  if (fach === FPA) {
    if (noten.some(n => n.punkte === 0)) return { schnitt: 0, punkte: 0 }; // jedna část za 0 = celá praxe za 0
    const teile = ARTEN_FPA.map(a => noten.filter(n => n.art === a).map(n => n.punkte)).map(t => t.length ? mittel(t) : null);
    schnitt = mittel([teile[0], ...teile].filter(t => t !== null)); // Betrieb se počítá dvakrát
  } else {
    // Každá Schulaufgabe má stejnou váhu jako průměr všech ostatních známek dohromady.
    const werte = noten.filter(n => n.art === 'Schulaufgabe').map(n => n.punkte);
    const rest = noten.filter(n => n.art !== 'Schulaufgabe').map(n => n.punkte);
    if (rest.length) werte.push(mittel(rest));
    schnitt = mittel(werte);
  }
  return { schnitt, punkte: runde(schnitt) };
}

// hj: 1, 2, nebo 0 = celý rok (průměr zaokrouhlených pololetí).
export function ergebnis(fach, noten, hj) {
  const h = n => halbjahr(fach, noten.filter(x => x.fach === fach && x.hj === n));
  if (hj) return h(hj);
  const p = [h(1), h(2)].filter(Boolean).map(x => x.punkte);
  if (!p.length) return null;
  return { schnitt: mittel(p), punkte: runde(mittel(p)) };
}

// Celkový průměr ze zaokrouhlených výsledků předmětů. Praxe se hodnotí zvlášť.
export function gesamt(faecher, noten, hj) {
  const p = faecher.filter(f => f !== FPA).map(f => ergebnis(f, noten, hj)).filter(Boolean).map(x => x.punkte);
  return p.length ? { schnitt: mittel(p), anzahl: p.length } : null;
}
