// Zkontroluje server s účty a spojování dat. Běží v paměti, skutečné účty nemění. Spusť: node nastroje/test-konto.mjs
import assert from 'node:assert/strict';
import worker from '../server/worker.js';
import { otevri } from './databaze.mjs';
import { abgleich, ableiten, zufallsPasswort } from '../konto.js';

const DB = otevri(':memory:'), env = { DB, HERKUNFT: 'https://davidsvitil.github.io' };
const klic = z => z.repeat(64);
async function api(weg, { token, body, ip = '1' } = {}) {
  const [method, cesta] = weg.split(' ');
  const r = await worker.fetch(new Request('http://x/api/' + cesta, { method, body: body && JSON.stringify(body), headers: { 'CF-Connecting-IP': ip, ...(token && { Authorization: 'Bearer ' + token }) } }), env);
  return { s: r.status, ...await r.json() };
}
const ucet = (name, z, ip) => ({ body: { name, passwort: klic(z) }, ip });

const mia = await api('POST registrieren', ucet('Mia', 'a'));
assert.equal(mia.s, 200);
assert.equal((await api('POST registrieren', ucet('MIA', 'b'))).fehler, 'vergeben');
for (const n of ['ab', 'a b c', '<b>', 'x'.repeat(21)]) assert.equal((await api('POST registrieren', ucet(n, 'a'))).s, 400);
assert.equal((await api('POST registrieren', { body: { name: 'Otto', passwort: 'geheim' } })).s, 400);
assert.equal((await api('GET daten')).s, 401);
assert.equal((await api('GET daten', { token: 'x' })).s, 401);
assert.equal((await api('PUT daten', { token: mia.token, body: { version: 0, daten: { name: 'M' } } })).version, 1);
assert.equal((await api('PUT daten', { token: mia.token, body: { version: 0, daten: {} } })).fehler, 'veraltet');
assert.equal((await api('PUT daten', { token: mia.token, body: { version: 1, daten: { x: 'x'.repeat(200000) } } })).s, 413);

// V databázi není klíč z hesla ani přihlašovací klíč.
const vse = JSON.stringify([(await DB.prepare('SELECT * FROM konten').all()).results, (await DB.prepare('SELECT * FROM sitzungen').all()).results]);
assert.ok(!vse.includes(klic('a')) && !vse.includes(mia.token));

// Druhý žák nevidí cizí data a není admin.
const tom = await api('POST registrieren', ucet('Tom', 'c'));
assert.deepEqual((await api('GET daten', { token: tom.token })).daten, {});
assert.equal((await api('GET admin/konten', { token: tom.token })).s, 403);
assert.equal((await api('POST admin/reset', { token: tom.token, ...ucet('Mia', 'd') })).s, 403);

// Admin
const chef = await api('POST registrieren', ucet('Chef', 'e'));
await DB.prepare("UPDATE konten SET admin = 1 WHERE schluessel = 'chef'").run();
assert.deepEqual((await api('GET admin/konten', { token: chef.token })).konten.map(k => ({ ...k })), [{ name: 'Mia', reset: 0 }, { name: 'Tom', reset: 0 }]);
assert.equal((await api('POST admin/reset', { token: chef.token, ...ucet('Chef', 'd') })).s, 404);
assert.equal((await api('POST admin/reset', { token: chef.token, ...ucet('mia', 'd') })).s, 200);
assert.equal((await api('GET daten', { token: mia.token })).s, 401); // staré přihlášení neplatí
assert.equal((await api('POST anmelden', ucet('Mia', 'a'))).fehler, 'falsch');
const docasne = await api('POST anmelden', ucet('Mia', 'd'));
assert.equal(docasne.neuesPasswort, true);
assert.equal((await api('GET daten', { token: docasne.token })).fehler, 'neues-passwort');
assert.equal((await api('POST passwort', { token: docasne.token, body: { alt: klic('d'), neu: klic('d') } })).fehler, 'gleich');
const nove = await api('POST passwort', { token: docasne.token, body: { alt: klic('d'), neu: klic('f') } });
assert.equal(nove.neuesPasswort, false);
assert.equal((await api('GET daten', { token: docasne.token })).s, 401);
assert.equal((await api('GET daten', { token: nove.token })).daten.name, 'M'); // data reset přežila

// Hádání hesla: 10 pokusů, pak pauza. Z jiné adresy se majitel pořád přihlásí.
for (let i = 0; i < 10; i++) assert.equal((await api('POST anmelden', ucet('Tom', '0', '9'))).fehler, 'falsch');
assert.equal((await api('POST anmelden', ucet('Tom', 'c', '9'))).fehler, 'zu-oft');
assert.equal((await api('POST anmelden', ucet('Tom', 'c', '8'))).s, 200);
assert.equal((await api('POST anmelden', ucet('Nikdo', 'c'))).fehler, 'falsch');

// Smazání účtu jen se správným heslem
assert.equal((await api('POST loeschen', { token: tom.token, body: { passwort: klic('0') } })).fehler, 'falsch');
assert.equal((await api('POST loeschen', { token: tom.token, body: { passwort: klic('c') } })).s, 200);
assert.equal((await api('GET daten', { token: tom.token })).s, 401);
assert.equal((await api('POST registrieren', ucet('Tom', '1'))).s, 200);
assert.equal((await api('POST abmelden', { token: nove.token })).s, 200);
assert.equal((await api('GET daten', { token: nove.token })).s, 401);

// Cizí stránky k serveru přes prohlížeč nesmí
const cors = async o => (await worker.fetch(new Request('http://x/api/daten', { method: 'OPTIONS', headers: { Origin: o } }), env)).headers.get('Access-Control-Allow-Origin');
assert.equal(await cors('https://davidsvitil.github.io'), 'https://davidsvitil.github.io');
assert.equal(await cors('https://jinde.example'), null);

// Klíč z hesla
assert.match(await ableiten('Mia', 'heslo'), /^[0-9a-f]{64}$/);
assert.equal(await ableiten('MIA', 'heslo'), await ableiten('mia', 'heslo'));
assert.notEqual(await ableiten('Tom', 'heslo'), await ableiten('mia', 'heslo'));
assert.match(zufallsPasswort(), /^[a-z2-9]{10}$/);

// Spojování dat ze dvou zařízení
const t = (id, x = 1) => ({ id, x }), L = (...tests) => ({ tests });
assert.deepEqual(abgleich(L(t('a')), L(t('a'), t('b')), L(t('a'), t('c'))).tests.map(x => x.id).sort(), ['a', 'b', 'c']);
assert.deepEqual(abgleich(L(t('a')), L(), L(t('a'))).tests, []);          // smazáno tady
assert.deepEqual(abgleich(L(t('a')), L(t('a')), L()).tests, []);          // smazáno jinde
assert.deepEqual(abgleich(L(t('a')), L(), L(t('a', 2))).tests, [t('a', 2)]); // jinde upraveno, neztratí se
assert.deepEqual(abgleich(L(t('a')), L(t('a', 3)), L(t('a'))).tests, [t('a', 3)]);
assert.equal(abgleich({ klasse: 'F11W' }, { klasse: 'F11W' }, { klasse: 'F11T' }).klasse, 'F11T');
assert.equal(abgleich({ klasse: 'F11W' }, { klasse: 'F11S' }, { klasse: 'F11W' }).klasse, 'F11S');
assert.equal(abgleich(null, { klasse: 'F11W', tests: [t('a')] }, {}).tests.length, 1); // data z doby před účty
assert.deepEqual(abgleich({ faecher: { plus: ['A'], weg: [] } }, { faecher: { plus: ['A', 'B'], weg: [] } }, { faecher: { plus: [], weg: ['VWL'] } }).faecher, { plus: ['B'], weg: ['VWL'] });
console.log('V pořádku: účty, reset hesla, ochrana proti hádání i spojování dat.');
