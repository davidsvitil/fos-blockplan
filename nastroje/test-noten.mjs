// Zkontroluje výpočet známek na ručně spočítaných příkladech. Spusť: node nastroje/test-noten.mjs
import assert from 'node:assert/strict';
import { FPA, STUFEN, faecherFuer, runde, note, halbjahr, ergebnis, gesamt } from '../noten.js';

const n = (punkte, art = 'Ex', fach = 'Deutsch', hj = 1) => ({ punkte, art, fach, hj });
const body = (fach, ...noten) => halbjahr(fach, noten)?.punkte;

assert.deepEqual([0, 0.99, 1, 3.49, 3.5, 14.5].map(runde), [0, 0, 1, 3, 4, 15]);
assert.deepEqual([0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 15].map(note), [6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1]);
assert.deepEqual([15, 12, 9, 6, 3, 0].map(p => STUFEN[note(p)]), ['sehr gut', 'gut', 'befriedigend', 'ausreichend', 'mangelhaft', 'ungenügend']);
assert.equal(halbjahr('Deutsch', []), null);
// Schulaufgabe 6, ostatní 10 a 13 (průměr 11,5): (6 + 11,5) / 2 = 8,75
assert.deepEqual(halbjahr('Deutsch', [n(6, 'Schulaufgabe'), n(10), n(13)]), { schnitt: 8.75, punkte: 9 });
// Bez Schulaufgabe: (12 + 6) / 2 = 9
assert.equal(body('Deutsch', n(12, 'Kurzarbeit'), n(6)), 9);
// Dvě Schulaufgaben: (5 + 8 + 11) / 3 = 8
assert.equal(body('Deutsch', n(5, 'Schulaufgabe'), n(8, 'Schulaufgabe'), n(11)), 8);
// Praxe: (2 × 14 + 9 + 8) / 4 = 11,25; jedna nula znamená 0
assert.deepEqual(halbjahr(FPA, [n(14, 'Betrieb'), n(9, 'Anleitung'), n(8, 'Vertiefung')]), { schnitt: 11.25, punkte: 11 });
assert.equal(body(FPA, n(14, 'Betrieb'), n(0, 'Anleitung')), 0);
// Rok: 9 a 10 = 9,5, zaokrouhleno 10
const z = [n(9), n(10, 'Ex', 'Deutsch', 2), n(3, 'Ex', 'BWL'), n(15, 'Betrieb', FPA)];
assert.deepEqual(ergebnis('Deutsch', z, 0), { schnitt: 9.5, punkte: 10 });
assert.deepEqual(gesamt(['Deutsch', 'BWL', 'VWL', FPA], z, 1), { schnitt: 6, anzahl: 2 }); // bez praxe a prázdných předmětů
assert.equal(gesamt(['VWL'], z, 1), null);
assert.deepEqual(faecherFuer('F11T'), ['Deutsch', 'Englisch', 'Mathematik', 'Geschichte', 'Physik', 'KIT', 'Chemie', FPA]);
assert.equal(faecherFuer('F11SW').length, 5);
assert.ok(faecherFuer('F11SW', 'W').includes('BWL'));
console.log('V pořádku: výpočet známek sedí.');
