// Zkontroluje rozvrh z WebUntis na vymyšlených datech, na internet nesahá. Spusť: node nastroje/test-stunden.mjs
import assert from 'node:assert/strict';
import worker from '../server/worker.js';
import { lies } from '../server/untis.js';
import { otevri } from './databaze.mjs';
import { montagVon, wochenFuer, naechsteStunden, raumWechsel } from '../stunden.js';

const teil = (type, shortName, removed) => ({ current: { type, shortName, longName: shortName + ' FOS' }, removed: removed ? { type, shortName: removed } : null });
const st = (a, b, fach, raum, rest = {}, lehrer = teil('TEACHER', 'geheim')) => ({ duration: { start: '2027-01-11T' + a, end: '2027-01-11T' + b }, type: 'NORMAL_TEACHING_PERIOD', status: 'REGULAR', position1: [lehrer], position2: [teil('SUBJECT', fach)], position3: raum, ...rest });
const r = (...x) => x.map(n => teil('ROOM', n));
const antwort = { days: [{ date: '2027-01-11', gridEntries: [
  st('09:15', '10:00', 'M', r('203'), { status: 'CANCELLED' }),
  st('07:45', '09:15', 'fpT', r('AE2')), st('07:45', '09:15', 'fpT', r('WR4')),
  st('10:15', '11:00', 'Ph', [teil('ROOM', '208', '203')], { status: 'CHANGED' }),
  st('11:00', '11:45', 'G', r('203'), { status: 'CHANGED' }, teil('TEACHER', 'geheim', 'geheim2')),
  st('13:05', '13:50', 'RL', r('203')), st('13:50', '14:35', 'RL', r('203')),
  { ...st('15:00', '16:00', 'x', r('Halle')), type: 'EVENT', status: 'CHANGED', position2: [teil('INFO', 'Turnier')], position4: [teil('CLASS', 'F11S')] },
] }, { date: '2027-01-12', gridEntries: [] }] };
const tage = lies(antwort), mo = tage['2027-01-11'];
assert.deepEqual(mo.map(s => [s.von, s.bis, s.fach, s.raum, s.info]), [
  ['07:45', '09:15', 'fpA Tätigkeit', 'AE2, WR4', ''], ['09:15', '10:00', 'M', '203', 'entfall'], ['10:15', '11:00', 'Ph', '208', 'raum'],
  ['11:00', '11:45', 'G', '203', 'vertretung'], ['13:05', '14:35', 'RL', '203', ''], ['15:00', '16:00', 'Turnier', 'Halle', ''],
]);
assert.ok(!JSON.stringify(tage).includes('geheim')); // učitelé se neukládají
assert.throws(() => lies({}));

// F11SW: profilové předměty jen své skupině, fpA Anleitung podle toho, co má druhá půlka.
const tag1 = (l, k) => lies({ days: [{ date: '2027-01-11', gridEntries: l }] }, k)['2027-01-11'];
assert.deepEqual(tag1([st('07:45', '09:15', 'M', r('201')), st('09:15', '11:00', 'BWL', r('201')), st('09:15', '10:00', 'fpAn', r('U7')), st('11:00', '12:30', 'Paed', r('201')), st('11:45', '12:30', 'fpAn', r('203')), st('13:05', '13:50', 'fpAn', r('203'))], 'F11SW').map(s => s.gruppe), ['', 'S', 'W', 'S', 'W', '']);
// F11T: jeden řádek praxe do 16:30, večerní zápisy pryč, zkrácený den skončí dřív.
const prax = [st('07:45', '08:30', 'fpT', r('WR4')), st('07:45', '08:30', 'fpT', r('AE2')), st('19:30', '20:15', 'fpT', r('202'))];
const weg = { status: 'CANCELLED' }, zeile = l => tag1(l, 'F11T').map(s => [s.von, s.bis, s.fach, s.raum, s.info]);
assert.deepEqual(zeile([...prax, st('14:35', '16:05', 'fpT', r('AE2'))]), [['07:45', '16:30', 'Praktikum', 'AE2, WR4', '']]);
assert.deepEqual(zeile([...prax, st('14:35', '16:05', 'fpT', r('AE2'), weg)]), [['07:45', '08:30', 'Praktikum', 'AE2, WR4', '']]);
assert.deepEqual(zeile([st('07:45', '16:05', 'fpT', r('AE2'), weg)]), [['07:45', '16:30', 'Praktikum', 'AE2', 'entfall']]);
assert.deepEqual(zeile([st('07:45', '09:15', 'G', r('202')), st('20:15', '21:00', 'fpT', r('WR4'))]), [['07:45', '09:15', 'G', '202', '']]);

// Server: jeden dotaz na Untis pro všechny, při výpadku stará kopie.
let dotazy = 0, vypadek = false;
globalThis.fetch = async () => { dotazy++; if (vypadek) throw new Error('výpadek'); await new Promise(ok => setTimeout(ok, 50)); return Response.json(antwort); };
const pravyCas = Date.now;
let posun = Date.UTC(2027, 0, 11, 7) - pravyCas();
Date.now = () => pravyCas() + posun;
console.error = () => {};
const DB = otevri(':memory:');
const api = async (cesta, token, body) => { const o = await worker.fetch(new Request('http://x/api/' + cesta, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: token ? { Authorization: 'Bearer ' + token } : {} }), { DB }); return { s: o.status, ...await o.json() }; };
const { token } = await api('registrieren', '', { name: 'Mia', passwort: 'a'.repeat(64) });
const cesta = 'stundenplan/F11W/2027-01-11';
assert.equal((await api(cesta)).s, 401);
for (const x of ['F12W/2027-01-11', 'F11W/2027-01-12', 'F11W/x', 'F11W', 'F11W/2036-01-07']) assert.equal((await api('stundenplan/' + x, token)).s, 400, x);
const viele = await Promise.all(Array.from({ length: 20 }, () => api(cesta, token)));
assert.ok(viele.every(x => x.s === 200 && x.tage['2027-01-11'].length === 6));
assert.equal(dotazy, 1);
posun += 299e3; assert.ok((await api(cesta, token)).alter >= 298); assert.equal(dotazy, 1);
posun += 3e3; assert.equal((await api(cesta, token)).alter, 0); assert.equal(dotazy, 2);
vypadek = true; posun += 301e3;
assert.ok((await api(cesta, token)).alter >= 300); assert.equal(dotazy, 3);
await api(cesta, token); assert.equal(dotazy, 3); // po chybě minutu klid
posun += 61e3; await api(cesta, token); assert.equal(dotazy, 4);
assert.equal((await api('stundenplan/F11T/2027-01-11', token)).fehler, 'untis');

// Appka: který den se ukáže na Heute.
assert.equal(montagVon('2027-01-17'), '2027-01-11');
const plan = { tage: { '2027-01-11': 'S', '2027-01-12': 'S', '2027-01-13': 'P', '2027-01-18': 'S' } };
assert.deepEqual(wochenFuer(plan, '2026-12-29'), ['2026-12-28', '2027-01-11']);
assert.deepEqual(wochenFuer(plan, '2027-01-12'), ['2027-01-11', '2027-01-18']);
const alles = k => tage[k];
assert.equal(naechsteStunden(plan, '2026-12-29', '08:00', alles), '2027-01-11');
assert.equal(naechsteStunden(plan, '2027-01-11', '15:59', alles), '2027-01-11');
assert.equal(naechsteStunden(plan, '2027-01-11', '16:00', alles), '2027-01-12');
assert.equal(naechsteStunden(plan, '2027-01-13', '08:00', alles), '2027-01-18');
assert.equal(naechsteStunden(plan, '2027-01-18', '08:00', () => undefined), '2027-01-18');
const h = (von, bis, raum, info = '') => ({ von, bis, raum, info });
const wechsel = l => l.map(s => raumWechsel(l, s));
assert.deepEqual(wechsel([h('07:45', '09:15', '203'), h('09:15', '10:00', '203'), h('10:15', '11:00', 'U6'), h('11:00', '12:30', '203')]), [false, false, true, true]);
// Odpadlá hodina a akce bez místnosti se přeskočí, u souběžných stačí, že tam jedna byla.
assert.deepEqual(wechsel([h('07:45', '09:15', '203'), h('09:15', '10:00', 'U6', 'entfall'), h('10:00', '10:15', ''), h('10:15', '11:00', '203')]), [false, false, false, false]);
assert.deepEqual(wechsel([h('07:45', '09:15', '203'), h('11:00', '12:30', '209'), h('11:00', '12:30', '203'), h('13:05', '14:35', '203')]), [false, true, false, false]);
console.log('V pořádku: rozvrh sedí.');
