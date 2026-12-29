import { FEHLER_MAIL } from './config.js';
import { MONATE, TAGE, NAMEN, zwei, key, datum, plus, wochentag, istWochenende, kurz, lang, abstand, bauePlan } from './plan.js';
import { FPA, faecherFuer, waehltZweig, artenFuer, ergebnis, gesamt, note, runde, STUFEN } from './noten.js';
import { montagVon, wochenFuer, naechsteStunden, raumWechsel } from './stunden.js';
import { api, ableiten, nameOk, zufallsPasswort, abgleich, gleich as gleicheDaten } from './konto.js';

const $ = id => document.getElementById(id);
const alle = (q, r = document) => [...r.querySelectorAll(q)];
const esc = s => String(s).replace(/[&<>"]/g, z => `&#${z.charCodeAt(0)};`);

/* ---------- Zařízení ---------- */
const istIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const istAndroid = /Android/.test(navigator.userAgent);
const istApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const istLokal = ['localhost', '127.0.0.1'].includes(location.hostname);

// Manifest má start_url a ten by na iPhonu přepsal adresu se jménem a třídou.
// iPhone ho nepotřebuje, stačí mu meta značky v index.html.
if (!istIOS) {
  const l = document.createElement('link');
  l.rel = 'manifest'; l.href = 'manifest.webmanifest';
  document.head.append(l);
}

/* ---------- Paměť v telefonu. Stejná data má i účet na serveru. ---------- */
const SPEICHER = 'fos-blockplan';
const hole = k => { try { const m = JSON.parse(localStorage.getItem(k)); return m && typeof m === 'object' ? m : null; } catch { return null; } };
const lege = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* bez úložiště si appka nic nepamatuje, data drží účet */ } };
let mem = hole(SPEICHER) || {};
// Účet: { name, token, admin, version, basis }. basis = data při posledním spojení se serverem.
let konto = hole(SPEICHER + '-konto');
const lokalSpeichern = () => { lege(SPEICHER, mem); lege(SPEICHER + '-konto', konto); };
const speichern = () => { lokalSpeichern(); clearTimeout(syncUhr); syncUhr = setTimeout(synchronisiere, 600); };

// Písemky: [{ id, fach, datum, art, thema }]. Cokoli poškozeného se zahodí.
const ARTEN = ['Schulaufgabe', 'Kurzarbeit', 'Test', 'Referat'];
const sauber = liste => (Array.isArray(liste) ? liste : [])
  .filter(t => t && typeof t.fach === 'string' && t.fach.trim() && /^\d{4}-\d\d-\d\d$/.test(t.datum))
  .map(t => ({ id: String(t.id), fach: t.fach.slice(0, 30), datum: t.datum, art: ARTEN.includes(t.art) ? t.art : 'Test', thema: String(t.thema || '').slice(0, 80) }));

// Známky: noten [{ id, fach, hj, punkte, art, thema }], faecher: předměty navíc a odebrané.
function sauberMem(m) {
  m.name = typeof m.name === 'string' ? m.name.slice(0, 20) : '';
  m.tests = sauber(m.tests);
  const text = l => (Array.isArray(l) ? l : []).filter(f => typeof f === 'string' && f.trim()).map(f => f.slice(0, 30));
  m.noten = (Array.isArray(m.noten) ? m.noten : [])
    .map(n => n?.fach === 'Praktikum (fpA)' ? { ...n, fach: FPA } : n) // starý název
    .filter(n => n && typeof n.fach === 'string' && n.fach.trim() && [1, 2].includes(n.hj) && Number.isInteger(n.punkte) && n.punkte >= 0 && n.punkte <= 15 && artenFuer(n.fach).includes(n.art))
    .map(n => ({ id: String(n.id), fach: n.fach.slice(0, 30), hj: n.hj, punkte: n.punkte, art: n.art, thema: String(n.thema || '').slice(0, 80) }));
  m.faecher = { plus: text(m.faecher?.plus), weg: text(m.faecher?.weg) };
  if (!['S', 'W'].includes(m.zweig)) delete m.zweig;
  if (![0, 1, 2].includes(m.hj)) delete m.hj;
}
sauberMem(mem);

/* ---------- Data ---------- */
let daten, datenText = '', geladenUm = 0, plan, heute, monate = [];

function heutigerTag() {
  // Jen při vývoji: http://localhost:5318/?heute=2027-01-25
  const test = istLokal && new URLSearchParams(location.search).get('heute');
  return /^\d{4}-\d\d-\d\d$/.test(test || '') ? test : key(new Date());
}

async function holeDaten() {
  const r = await fetch('data/blockplan.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const text = await r.text(), neu = JSON.parse(text);
  if (!neu.wochen?.length || !neu.klassen) throw new Error('Plan unvollständig');
  geladenUm = Date.now();
  if (text === datenText) return false;
  daten = neu; datenText = text;
  return true;
}

function waehleKlasse(k) {
  mem.klasse = k;
  plan = bauePlan(daten, k);
}

/* ---------- Obrazovky a tlačítko Zpět ---------- */
const ONBOARDING = ['konto', 'klasse', 'zweig', 'handy'];
const ROUTEN = ['heute', 'kalender', 'tests', 'test', 'noten', 'fach', 'note', 'neuesfach', 'name', 'passwort', 'kontoweg', 'admin', 'datenschutz', 'mehr', 'abo', 'fertig', 'fehler', ...ONBOARDING];
let jetzt = '', tiefe = 0, bearbeiten = false, linkKlasse = '', fehlerTag = '';
let kalTag = '', testId = '', testTag = '';
let fachName = '', noteId = '', noteHj = 1;

function adresse(s) {
  // Ikona na iPhonu má vlastní úložiště, žák se v ní přihlásí znovu. Jméno si odnese v adrese za #, která se nikam neposílá.
  if (s === 'handy' && istIOS && !istApp) return '#' + new URLSearchParams({ symbol: 1, nutzer: konto?.name || '' });
  return '#/' + s;
}

function gehe(s, { ersetzen = false, edit = false } = {}) {
  if (!ersetzen) tiefe++;
  const zustand = { s, tiefe, edit };
  try { history[ersetzen ? 'replaceState' : 'pushState'](zustand, '', adresse(s)); } catch { /* nevadí */ }
  zeige(zustand);
}

function zurueck() {
  if (tiefe > 0) history.back();
  else gehe(bearbeiten ? 'mehr' : ['handy', 'zweig'].includes(jetzt) ? 'klasse' : startseite(), { ersetzen: true });
}

// Bez přihlášení jde jen na přihlášení, bez třídy jen na výběr třídy.
const startseite = () => !konto?.token ? 'konto' : konto.neuesPasswort ? 'passwort' : !mem.klasse ? 'klasse' : ohneZweig() ? 'zweig' : 'heute';
const ohneZweig = () => waehltZweig(mem.klasse) && !mem.zweig;

function zeige({ s, edit }) {
  if (s === 'admin' && !konto?.admin) return gehe('mehr', { ersetzen: true });
  if (['fach', 'note'].includes(s) && !meineFaecher().includes(fachName)) return gehe('noten', { ersetzen: true });
  const vorher = jetzt;
  jetzt = s; bearbeiten = edit;
  if ($('tag').open) $('tag').close();
  alle('section').forEach(e => { e.hidden = e.dataset.s !== s; });
  toast('');
  if (ONBOARDING.includes(s)) zeigeOnboarding(s);
  if (s === 'heute') { zeigeHeute(); holeStunden(); }
  if (s === 'kalender' && vorher !== 'kalender') { zeigeKalender(false); zuMonat(kalTag || heute); }
  if (s === 'tests') zeigeTests();
  if (s === 'test') zeigeTest();
  if (s === 'noten') zeigeNoten();
  if (s === 'fach') zeigeFach();
  if (s === 'note') zeigeNote();
  if (s === 'neuesfach') { $('fachNeu').value = ''; meldung('fachNeu', ''); }
  if (s === 'name') { $('name').value = mem.name; }
  if (s === 'passwort') zeigePasswort();
  if (s === 'kontoweg') { $('wegNutzer').value = konto.name; $('wegPw').value = ''; meldung('wegPw', ''); }
  if (s === 'admin') zeigeAdmin();
  if (s === 'mehr') zeigeMehr();
  if (s === 'abo') zeigeAbo();
  if (s === 'fehler') zeigeFehler();
  statusFarbe();
  const h = document.querySelector(`section[data-s="${s}"] h2`);
  if (vorher && h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}

function statusFarbe() {
  const el = jetzt === 'heute' ? $('hero') : document.body;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(el).backgroundColor;
}

addEventListener('popstate', e => {
  if (!e.state) { if (daten) location.reload(); return; } // někdo ručně změnil adresu
  let { s, edit } = e.state;
  tiefe = e.state.tiefe;
  const start = startseite();
  if (start !== 'heute' && s !== start && s !== 'datenschutz' && !(start === 'zweig' && s === 'klasse')) return gehe(start, { ersetzen: true });
  if (start === 'heute' && (s === 'konto' || !imOnboarding && ONBOARDING.includes(s) && !edit)) return gehe('heute', { ersetzen: true });
  zeige({ s, edit });
});

/* ---------- Onboarding ---------- */
let imOnboarding = false, installFrage = null;
let nurZweig = false; // kdo už appku používá a chybí mu jen zaměření, nemusí znovu přes návod na plochu

function zeigeOnboarding(s) {
  const schritte = ['konto', !linkKlasse && 'klasse', waehltZweig(mem.klasse || linkKlasse) && 'zweig', !istApp && 'handy'].filter(Boolean);
  const i = schritte.indexOf(s);
  alle('.st').forEach(e => {
    e.hidden = bearbeiten || schritte.length < 2;
    e.innerHTML = schritte.map((_, n) => `<i class="${n <= i ? 'd' : ''}"></i>`).join('');
  });
  alle('.nurEdit').forEach(e => { e.hidden = !bearbeiten; });
  if (s === 'konto') zeigeKonto();
  $('klasseFrage').textContent = (mem.name && !bearbeiten ? mem.name + ', in' : 'In') + ' welche Klasse gehst du?';
  $('klassen').innerHTML = Object.entries(daten.klassen).map(([k, n]) => `<button class="go" data-klasse="${esc(k)}"><span><b>${esc(n)}</b><small>${esc(k)}</small></span></button>`).join('');
  alle('#zweige button').forEach(b => { b.setAttribute('aria-pressed', bearbeiten && b.dataset.zweig === mem.zweig); });
  if (s === 'handy') zeigeSystem(istAndroid || (!istIOS && !!installFrage));
}

function nameFertig() {
  $('name').blur();
  mem.name = $('name').value.trim();
  speichern();
  zurueck();
}

function klasseFertig(k) {
  const edit = bearbeiten;
  waehleKlasse(k);
  speichern();
  if (waehltZweig(k)) return gehe('zweig', { edit });
  auswahlFertig(edit);
}

function zweigFertig(z) {
  mem.zweig = z;
  auswahlFertig(bearbeiten);
}

function auswahlFertig(edit) {
  mem.fertig = true;
  speichern();
  if (edit) return gehe('heute');
  if (istApp || nurZweig) return onboardingEnde();
  gehe('handy');
}

function onboardingEnde() {
  imOnboarding = false; linkKlasse = '';
  gehe('heute', { ersetzen: true });
}

function handyFertig() {
  if (bearbeiten) zurueck(); else onboardingEnde();
}

function zeigeSystem(android) {
  $('ios').setAttribute('aria-pressed', !android);
  $('android').setAttribute('aria-pressed', android);
  $('iosHilfe').hidden = android;
  $('androidKnopf').hidden = !android || !installFrage;
  $('androidHilfe').hidden = !android || !!installFrage;
}

addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installFrage = e;
  if (jetzt === 'handy' && !istIOS) zeigeSystem(true);
});

$('installieren').onclick = async () => {
  const frage = installFrage;
  if (!frage) return;
  installFrage = null; // prohlížeč dovolí zeptat se jen jednou
  frage.prompt();
  const { outcome } = await frage.userChoice;
  if (outcome === 'accepted') handyFertig(); else zeigeSystem(true);
};
$('ios').onclick = () => zeigeSystem(false);
$('android').onclick = () => zeigeSystem(true);
$('ohneSymbol').onclick = handyFertig;
$('name').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) nameFertig(); };
$('nameOk').onclick = nameFertig;

/* ---------- Heute ---------- */
function zeigeHeute() {
  const { bloecke, tage, blockName, blockIndex, tagName } = plan;
  const start = daten.ersterSchultag;
  const vorher = heute < start, vorbei = heute > daten.sommerferienBis;
  const we = istWochenende(heute), wt = wochentag(heute);
  const arbeitstag = vorher ? start : we ? plus(heute, wt ? 2 : 1) : heute;
  const ci = vorbei ? bloecke.length : blockIndex(arbeitstag);
  const jetztB = bloecke[ci], danach = bloecke[ci + 1];

  const frei = plan.freiAb(heute);
  let titel, text, zahl = '';
  if (vorbei) {
    titel = 'Schuljahr vorbei';
    text = 'Der Plan für das neue Schuljahr ist noch nicht da.';
  } else if (vorher) {
    titel = 'Bald geht’s los';
    text = `Erster Schultag: ${TAGE[wochentag(start)]}, ${lang(start)}.`;
  } else if (frei.anzahl) {
    titel = !we ? blockName(jetztB) : jetztB.t === 'F' && jetztB.n > 1 ? 'Ferien' : 'Wochenende';
    const n = frei.naechster;
    text = n ? `${n === plus(heute, 1) ? 'Morgen' : `Am ${TAGE[wochentag(n)]}, ${lang(n)},`} ${tage[n] === 'P' ? 'musst du ins Praktikum' : 'musst du in die Schule'}.`
      : `Die Sommerferien gehen bis ${lang(daten.sommerferienBis)}.`;
  } else {
    titel = blockName(jetztB);
    text = jetztB.b === heute ? 'Nur noch heute.' : `Noch bis ${TAGE[wochentag(jetztB.b)]}, ${kurz(jetztB.b)}.`;
    if (danach) text += ` Ab ${kurz(danach.a)}: ${blockName(danach)}.`;
  }
  if (frei.anzahl) zahl = frei.anzahl === 1 ? 'Nur noch heute frei' : `Noch ${frei.anzahl} Tage frei`;
  $('heroZahl').textContent = zahl;
  $('heroZahl').hidden = !zahl;
  $('hero').className = 'hero ' + (jetztB ? jetztB.t : 'F');
  $('gruss').textContent = mem.name ? `Hallo ${mem.name}!` : 'Hallo!';
  $('heuteDatum').textContent = `${TAGE[wt]}, ${lang(heute)}`;
  $('heroKlasse').textContent = mem.klasse;
  $('heroKlasse').setAttribute('aria-label', `Klasse ${mem.klasse} ändern`);
  $('heroTitel').textContent = titel;
  $('heroTitel').classList.toggle('lang', titel.split(' ').some(w => w.length > 11));
  $('heroText').textContent = text;

  const basis = vorher ? start : heute, montag = plus(basis, -((wochentag(basis) + 6) % 7));
  $('wochenTitel').textContent = vorher ? 'Die ersten zwei Wochen' : 'Diese und nächste Woche';
  $('wochenTeil').hidden = vorbei;
  $('wochen').innerHTML = [0, 7].map(o => `<div class="wk">${[0, 1, 2, 3, 4].map(i => {
    const k = plus(montag, o + i), d = datum(k), ist = k === heute;
    return `<button class="${tage[k] || ''}${ist ? ' now' : ''}${testsAm(k).length ? ' mitTest' : ''}" ${ist ? 'aria-current="date"' : ''} ${tage[k] ? `data-tag="${k}"` : 'disabled'} aria-label="${TAGE[d.getDay()]} ${kurz(k)}, ${esc(tagName(k) + testLabel(k))}"><small>${ist ? 'Heute' : TAGE[d.getDay()].slice(0, 2)}</small>${d.getDate()}</button>`;
  }).join('')}</div>`).join('');

  zeigeStunden();

  const bald = kommende().slice(0, 3);
  $('testTeil').hidden = !bald.length;
  $('heuteTests').innerHTML = bald.map(testZeile).join('');

  const naechste = bloecke.slice(ci + 1, ci + 4);
  $('danachTeil').hidden = !naechste.length;
  $('danach').innerHTML = naechste.map(b => `<div><i class="farbe ${b.t}"></i><b>${esc(blockName(b))}</b><small>${bereich(b)}</small></div>`).join('');
  zeigeStand();
}

const bereich = b => b.a === b.b ? kurz(b.a) : `${kurz(b.a)} bis ${kurz(b.b)}`;
const mitJahr = k => `${lang(k)} ${k.slice(0, 4)}`;

function zeigeStand() {
  alle('.stand').forEach(e => { e.textContent = `Inoffizielles Projekt von Schülern. Im Zweifel gilt immer der Plan der Schule. Stand: ${mitJahr(daten.stand)}.`; });
}

/* ---------- Kalender ---------- */
function zeigeKalender(ganzesJahr) {
  const { tage, tagName } = plan;
  $('jahrTitel').textContent = 'Schuljahr ' + daten.schuljahr.replace(/^20/, '');
  $('testKey').hidden = ganzesJahr || !mem.tests.length;
  $('monate').setAttribute('aria-pressed', !ganzesJahr);
  $('jahr').setAttribute('aria-pressed', ganzesJahr);
  const [y, m] = daten.ersterSchultag.split('-').map(Number);
  monate = Array.from({ length: 12 }, (_, i) => key(new Date(y, m - 1 + i, 1)));
  $('kal').innerHTML = monate.map(erster => {
    const d = datum(erster), name = MONATE[d.getMonth()], mo = erster.slice(0, 7);
    const laenge = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const ks = Array.from({ length: laenge }, (_, i) => plus(erster, i));
    if (ganzesJahr) return `<button class="yr" data-monat="${mo}" aria-label="${name} öffnen">${name.slice(0, 3)}<span>${ks.map(k => `<i class="${tage[k] || ''}${k === heute ? ' now' : ''}"></i>`).join('')}</span></button>`;
    return `<div data-mo="${mo}"><h3>${name} ${d.getFullYear()}</h3><div class="mo">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(x => `<small>${x}</small>`).join('')}${ks.map((k, i) => {
      const t = tage[k], w = (wochentag(k) + 6) % 7;
      const kl = [t || 'w', !i && w && 't' + (w + 1), (!w || !i || tage[plus(k, -1)] !== t) && 'a', (w === 6 || i === laenge - 1 || tage[plus(k, 1)] !== t) && 'z', k === heute && 'now', t && testsAm(k).length && 'mitTest'].filter(Boolean).join(' ');
      return `<button class="${kl}" ${k === heute ? 'aria-current="date"' : ''} ${t ? `data-tag="${k}" aria-label="${kurz(k)}, ${esc(tagName(k) + testLabel(k))}"` : 'disabled'}>${i + 1}</button>`;
    }).join('')}</div></div>`;
  }).join('');
  zeigeStand();
}

function zuMonat(k) {
  const mo = k.slice(0, 7) > monate[11].slice(0, 7) ? monate[11].slice(0, 7) : k.slice(0, 7);
  const e = $('kal').querySelector(`[data-mo="${mo}"]`);
  $('kalBody').scrollTop = e ? e.offsetTop : 0;
}

$('monate').onclick = () => { zeigeKalender(false); zuMonat(heute); };
$('jahr').onclick = () => { zeigeKalender(true); $('kalBody').scrollTop = 0; };

/* ---------- Detail dne ---------- */
function oeffneTag(k) {
  kalTag = k;
  if (jetzt !== 'kalender') gehe('kalender');
  const { tage, bloecke, frei, blockIndex } = plan, t = tage[k], name = frei(k);
  const b = istWochenende(k) ? null : bloecke[blockIndex(k)];
  const s = [];
  if (name) s.push(name + '.');
  if (k === daten.ersterSchultag) s.push('Erster Schultag.');
  if (k === daten.letzterSchultag) s.push('Letzter Schultag.');
  if (daten.hinweise[k]) s.push(daten.hinweise[k] + '.');
  if (b && b.n > 1) s.push(`Der Block geht vom ${bereich(b)}.`);
  else if (b && !name) s.push('Nur an diesem Tag.');
  if (b && t === 'F' && !daten.frei[k]) s.push('Keine Schule und kein Praktikum.');
  if (t === 'S' && wochentag(k) === 1 && tage[plus(k, 1)] === 'P') s.push('Ab morgen bist du im Praktikum.');
  $('tagArt').className = 'tag ' + t;
  $('tagArt').textContent = t !== 'F' ? NAMEN[t] : daten.feiertage[k] ? 'Feiertag' : name ? 'Schulfrei' : NAMEN.F;
  $('tagTitel').textContent = `${TAGE[wochentag(k)]}, ${lang(k)}`;
  $('tagText').textContent = s.join(' ');
  zeigeTagStunden();
  $('tagTests').innerHTML = testsAm(k).map(t => `<li><b>${esc(t.fach)}</b>${esc(artThema(t))}</li>`).join('');
  $('tagTests').hidden = !testsAm(k).length;
  $('tagTest').hidden = t !== 'S';
  $('tagFehler').dataset.fuer = k;
  $('tag').showModal();
  holeStunden();
}
$('tagZu').onclick = () => $('tag').close();
$('tag').onclick = e => { if (e.target === $('tag')) $('tag').close(); };
$('tagFehler').onclick = e => { fehlerTag = e.currentTarget.dataset.fuer; gehe('fehler'); };

$('tagTest').onclick = () => neuerTest(kalTag);

/* ---------- Rozvrh hodin z WebUntis ---------- */
// { klasse, wochen: { pondělí: { um: čas stažení z Untis, tage: { den: hodiny } } } }, kopie zůstává v telefonu i offline.
let stunden = hole(SPEICHER + '-stunden');
const stundenVersuch = {}, stundenFehler = {};
const FRISCH = 5 * 60e3;
const woche = k => stunden?.klasse === mem.klasse ? stunden.wochen?.[montagVon(k)] : undefined;
// U F11SW jen hodiny vlastního zaměření, u F11S a F11W odpadne podpora z druhého oboru.
const meineGruppe = () => waehltZweig(mem.klasse) ? mem.zweig : { F11S: 'S', F11W: 'W' }[mem.klasse];
const stundenAm = k => { const w = woche(k), g = meineGruppe(); return w && (w.tage?.[k] || []).filter(s => !g || !s.gruppe || s.gruppe === g); };
const INFO = { entfall: 'Entfällt', pruefung: 'Prüfung', neu: 'Zusätzlich', verlegt: 'Verlegt', fach: 'Anderes Fach', raum: 'Anderer Raum', vertretung: 'Vertretung', anders: 'Geändert' };
const uhrzeit = d => `${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
function jetztZeit() {
  const test = istLokal && new URLSearchParams(location.search).get('zeit'); // jen při vývoji: &zeit=09:30
  return /^\d\d:\d\d$/.test(test || '') ? test : uhrzeit(new Date());
}

const raumText = (l, s) => !s.raum ? '' : raumWechsel(l, s) ? `<small class="wechsel">Raumwechsel: ${esc(s.raum)}</small>` : `<small${s.info === 'raum' ? ' class="wechsel"' : ''}>${esc(s.raum)}</small>`;
// Souběžné hodiny mají čas jen u první z nich.
const stundenListe = l => l.map((s, i) => `<li${INFO[s.info] ? ` class="${s.info === 'entfall' ? 'weg' : 'neu'}"` : ''}><time>${i && l[i - 1].von === s.von && l[i - 1].bis === s.bis ? '' : `<b>${esc(s.von)}</b>${esc(s.bis)}`}</time><span><b>${esc(s.fach)}</b>${raumText(l, s)}</span>${INFO[s.info] ? `<em>${INFO[s.info]}</em>` : ''}</li>`).join('');
const stundenText = k => stundenAm(k) ? 'Hier ist noch nichts eingetragen.' : stundenFehler[montagVon(k)] ? 'Der Stundenplan ist gerade nicht erreichbar.' : 'Stundenplan wird geladen';
function stundenStand(k) {
  const w = woche(k);
  if (!w) return '';
  const d = new Date(w.um);
  return `WebUntis, ${key(d) === key(new Date()) ? '' : kurz(key(d)) + ', '}${uhrzeit(d)} Uhr`;
}
const setze = (id, html) => { if ($(id).innerHTML !== html) $(id).innerHTML = html; };

function zeigeStunden() {
  const k = naechsteStunden(plan, heute, jetztZeit(), stundenAm), l = k && stundenAm(k);
  $('stundenTeil').hidden = !k;
  if (!k) return;
  $('stundenTitel').textContent = k === heute ? 'Stundenplan heute' : `Stundenplan ${k === plus(heute, 1) ? 'morgen' : `${TAGE[wochentag(k)]}, ${kurz(k)}`}`;
  setze('stundenListe', stundenListe(l || []));
  $('stundenListe').hidden = !l?.length;
  $('stundenText').textContent = l?.length ? stundenStand(k) : stundenText(k);
}

function zeigeTagStunden() {
  const k = kalTag, l = stundenAm(k), t = plan.tage[k];
  setze('tagStunden', stundenListe(l || []));
  $('tagStunden').hidden = !l?.length;
  // Na praxi žádné hodiny nejsou, tam prázdný rozvrh nic neznamená.
  $('tagStundenText').textContent = l?.length ? stundenStand(k) : t === 'S' ? stundenText(k) : '';
}

// Stáhne týdny, které jsou právě vidět a jsou starší než 5 minut.
async function holeStunden() {
  if (document.hidden || !plan || !konto?.token || startseite() !== 'heute') return;
  const klasse = mem.klasse;
  const offen = $('tag').open && 'SP'.includes(plan.tage[kalTag]) ? [montagVon(kalTag)] : [];
  const wochen = [...new Set([...offen, ...(jetzt === 'heute' ? wochenFuer(plan, heute) : [])])];
  await Promise.all(wochen.map(async mo => {
    const id = klasse + mo, w = woche(mo);
    if (w && Math.abs(Date.now() - w.um) < FRISCH || Date.now() - (stundenVersuch[id] || 0) < 30e3) return;
    stundenVersuch[id] = Date.now();
    try {
      const r = await api('GET', `stundenplan/${klasse}/${mo}`, { token: konto.token });
      if (klasse !== mem.klasse || !konto) return;
      if (stunden?.klasse !== klasse) stunden = { klasse, wochen: {} };
      stunden.wochen[mo] = { um: Date.now() - r.alter * 1000, tage: r.tage };
      const alt = plus(heute, -14);
      for (const m of Object.keys(stunden.wochen)) if (m < alt) delete stunden.wochen[m];
      lege(SPEICHER + '-stunden', stunden);
      delete stundenFehler[mo];
    } catch { stundenFehler[mo] = true; } // zůstane poslední známý rozvrh i s časem
  }));
  if (!plan || !mem.klasse) return;
  if (jetzt === 'heute') zeigeStunden();
  if ($('tag').open) zeigeTagStunden();
}
setInterval(() => { if (jetzt === 'heute' && plan && !document.hidden) zeigeStunden(); holeStunden(); }, 15e3);

/* ---------- Písemky ---------- */
// Náhodná část je nutná: dvě zařízení můžou ukládat ve stejnou chvíli.
const neueId = () => Date.now().toString(36) + '-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
const testsAm = k => mem.tests.filter(t => t.datum === k);
const testLabel = k => testsAm(k).map(t => `, ${t.art} ${t.fach}`).join('');
const artThema = t => t.art + (t.thema ? ': ' + t.thema : '');
const nachDatum = (a, b) => a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0;
const kommende = () => mem.tests.filter(t => t.datum >= heute).sort(nachDatum);
const inTagen = k => { const n = abstand(heute, k); return n === 0 ? 'heute' : n === 1 ? 'morgen' : n > 1 ? `in ${n} Tagen` : ''; };
const testZeile = t => `<button data-test="${esc(t.id)}"><span><b>${esc(t.fach)}</b><small>${esc(artThema(t))}</small></span><small class="wann">${TAGE[wochentag(t.datum)].slice(0, 2)}, ${kurz(t.datum)}${t.datum >= heute ? `<b>${inTagen(t.datum)}</b>` : ''}</small></button>`;

function zeigeTests() {
  const neu = kommende(), alt = mem.tests.filter(t => t.datum < heute).sort(nachDatum).reverse();
  $('testsLeer').hidden = mem.tests.length > 0;
  $('testsNeu').hidden = !neu.length;
  $('testsNeu').innerHTML = neu.map(testZeile).join('');
  $('testsVorbei').hidden = !alt.length;
  $('testsAlt').innerHTML = alt.map(testZeile).join('');
}

function neuerTest(tag = '') { testId = ''; testTag = tag; gehe('test'); }

function zeigeTest() {
  const t = mem.tests.find(x => x.id === testId);
  $('testTitel').textContent = t ? 'Test ändern' : 'Test eintragen';
  $('testFach').value = t ? t.fach : '';
  $('testDatum').value = t ? t.datum : testTag;
  $('testDatum').min = daten.ersterSchultag;
  $('testDatum').max = daten.letzterSchultag;
  $('testThema').value = t ? t.thema : '';
  waehle('testArt', t ? ARTEN.indexOf(t.art) : 0);
  $('testLoeschen').hidden = !t;
  $('faecher').innerHTML = [...new Set(mem.tests.map(x => x.fach))].map(f => `<option value="${esc(f)}"></option>`).join('');
  meldung('testFach', ''); meldung('testDatum', '');
  testHinweis();
}

function meldung(id, text) {
  $(id).setAttribute('aria-invalid', !!text);
  $(id + 'Fehlt').textContent = text;
}

// Jen upozorní, uložit jde i tak: Referat nebo náhradní termín může být kdykoli.
function testHinweis() {
  const k = $('testDatum').value, t = plan.tage[k];
  $('testHinweis').textContent = !k || t === 'S' ? '' : t === 'P' ? 'An dem Tag bist du im Praktikum. Stimmt das Datum?' : 'An dem Tag ist keine Schule. Stimmt das Datum?';
}

$('testNeu').onclick = () => neuerTest();
$('testFach').oninput = () => meldung('testFach', '');
$('testDatum').oninput = () => { meldung('testDatum', ''); testHinweis(); };
$('testSpeichern').onclick = () => {
  const fach = $('testFach').value.trim(), tag = $('testDatum').value;
  meldung('testFach', fach ? '' : 'Schreib noch das Fach dazu.');
  meldung('testDatum', tag ? '' : 'Wähl noch einen Tag aus.');
  if (!fach || !tag) return $(fach ? 'testDatum' : 'testFach').focus();
  const neu = { id: testId || neueId(), fach, datum: tag, art: gewaehlt('testArt'), thema: $('testThema').value.trim() };
  mem.tests = [...mem.tests.filter(t => t.id !== neu.id), neu];
  speichern();
  navigator.storage?.persist?.().catch(() => {}); // prohlížeč pak data sám nesmaže
  zurueck();
};
$('testLoeschen').onclick = () => {
  if (!confirm('Diesen Test löschen?')) return;
  mem.tests = mem.tests.filter(t => t.id !== testId);
  speichern();
  zurueck();
};

/* ---------- Známky ---------- */
const zahl = x => x.toLocaleString('de-DE', { maximumFractionDigits: 2 });
const punkteText = p => p === 1 ? '1 Punkt' : p + ' Punkte';
// Ukazatel 0 až 15 bodů, po třech dílcích na jednu známku. Barva i slovo podle školní stupnice.
const balken = p => `<span class="balken n${note(p)}" role="img" aria-label="${p} von 15 Punkten, ${STUFEN[note(p)]}">${Array.from({ length: 15 }, (_, i) => `<i${i < p ? ' class="an"' : ''}></i>`).join('')}</span>`;
const gleich = (a, b) => a.toLowerCase() === b.toLowerCase();
// Bez vlastní volby ukaž od března druhé pololetí. Je to jen předvolba, přepnout jde kdykoli.
const aktHj = () => mem.hj ?? (Number(heute.slice(5, 7)) >= 3 && Number(heute.slice(5, 7)) <= 8 ? 2 : 1);

// Předměty třídy bez odebraných, k tomu přidané a všechny, kde už je známka. Praxe je poslední.
function meineFaecher() {
  const { plus: dazu, weg } = mem.faecher;
  const f = [...new Set([...faecherFuer(mem.klasse, mem.zweig).filter(x => !weg.includes(x)), ...dazu, ...mem.noten.map(n => n.fach)])];
  return f.includes(FPA) ? [...f.filter(x => x !== FPA), FPA] : f;
}

function zeigeNoten() {
  const hj = aktHj(), faecher = meineFaecher(), g = gesamt(faecher, mem.noten, hj);
  alle('#notenHj button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.hj) === hj));
  $('notenLeer').hidden = !!g;
  $('notenLeerTitel').textContent = hj ? 'Noch keine Noten in diesem Halbjahr' : 'Noch keine Noten';
  $('notenSchnitt').hidden = $('schnittBalken').hidden = !g;
  if (g) {
    $('schnittZahl').textContent = zahl(g.schnitt);
    $('schnittBalken').innerHTML = balken(runde(g.schnitt));
    $('schnittText').textContent = g.anzahl === 1 ? 'aus einem Fach' : `aus ${g.anzahl} Fächern`;
  }
  $('notenListe').innerHTML = faecher.map(f => {
    const e = ergebnis(f, mem.noten, hj);
    return `<button data-fach="${esc(f)}"><span><b>${esc(f)}</b>${e ? `${balken(e.punkte)}<small>${STUFEN[note(e.punkte)]}, Schnitt ${zahl(e.schnitt)}</small>` : ''}</span>${e ? `<small class="wann"><b class="pkt">${e.punkte}</b>Note ${note(e.punkte)}</small>` : ''}</button>`;
  }).join('');
}

function zeigeFach() {
  $('fachTitel').textContent = fachName;
  const jahr = ergebnis(fachName, mem.noten, 0);
  const beide = [1, 2].every(h => ergebnis(fachName, mem.noten, h));
  $('fachJahr').textContent = beide ? `Ganzes Jahr: ${punkteText(jahr.punkte)}, Note ${note(jahr.punkte)}` : '';
  $('fachHj').innerHTML = [1, 2].map(h => {
    const e = ergebnis(fachName, mem.noten, h), liste = mem.noten.filter(n => n.fach === fachName && n.hj === h);
    return `<h3>${h}. Halbjahr</h3>${e ? `<p class="hjErg"><b>${punkteText(e.punkte)}</b> Note ${note(e.punkte)}, ${STUFEN[note(e.punkte)]}, Schnitt ${zahl(e.schnitt)}</p>${balken(e.punkte)}<div class="skala" aria-hidden="true"><span>5</span><span>4</span><span>3</span><span>2</span><span>1</span></div><div class="list">${liste.map(n => `<button data-note="${esc(n.id)}"><span><b>${esc(n.art)}</b>${n.thema ? `<small>${esc(n.thema)}</small>` : ''}</span><b class="pkt" aria-label="${punkteText(n.punkte)}">${n.punkte}</b></button>`).join('')}</div>` : '<p class="note">Noch keine Note.</p>'}`;
  }).join('');
  $('fachRegel').textContent = fachName === FPA
    ? 'Betrieb zählt doppelt.'
    : 'Eine Schulaufgabe zählt so viel wie alle anderen Noten zusammen.';
}

function zeigeNote() {
  const n = mem.noten.find(x => x.id === noteId), arten = artenFuer(fachName);
  $('noteTitel').textContent = n ? 'Note ändern' : 'Note eintragen';
  $('noteFach').textContent = fachName;
  $('noteArt').innerHTML = arten.map(a => `<button>${a}</button>`).join('');
  waehle('notePunkte', n ? n.punkte : -1);
  waehle('noteArt', n ? arten.indexOf(n.art) : 0);
  waehle('noteHj', (n ? n.hj : noteHj) - 1);
  $('noteThema').value = n ? n.thema : '';
  $('noteLoeschen').hidden = !n;
  $('notePunkteFehlt').textContent = '';
}

$('notePunkte').innerHTML = Array.from({ length: 16 }, (_, i) => `<button aria-pressed="false">${i}</button>`).join('');
$('notenHj').onclick = e => { const b = e.target.closest('button'); if (b) { mem.hj = Number(b.dataset.hj); speichern(); zeigeNoten(); } };
$('noteNeu').onclick = () => { noteId = ''; noteHj = aktHj() || 1; gehe('note'); };
$('noteSpeichern').onclick = () => {
  const p = gewaehlt('notePunkte');
  $('notePunkteFehlt').textContent = p ? '' : 'Wähl noch deine Punkte aus.';
  if (!p) return $('notePunkte').firstElementChild.focus();
  const neu = { id: noteId || neueId(), fach: fachName, hj: gewaehlt('noteHj') === '2. Halbjahr' ? 2 : 1, punkte: Number(p), art: gewaehlt('noteArt'),
    thema: $('noteThema').value.trim() };
  mem.noten = noteId ? mem.noten.map(n => n.id === noteId ? neu : n) : [...mem.noten, neu];
  speichern();
  navigator.storage?.persist?.().catch(() => {});
  zurueck();
};
$('noteLoeschen').onclick = () => {
  if (!confirm('Diese Note löschen?')) return;
  mem.noten = mem.noten.filter(n => n.id !== noteId);
  // Předmět z jiné třídy by bez známky zmizel, proto zůstane mezi přidanými.
  if (!meineFaecher().includes(fachName)) mem.faecher.plus.push(fachName);
  speichern();
  zurueck();
};
$('fachNeu').oninput = () => meldung('fachNeu', '');
$('fachNeu').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) $('fachSpeichern').click(); };
$('fachSpeichern').onclick = () => {
  const f = $('fachNeu').value.trim(), standard = faecherFuer(mem.klasse, mem.zweig).find(x => gleich(x, f));
  const fehler = !f ? 'Schreib noch den Namen vom Fach dazu.' : meineFaecher().some(x => gleich(x, f)) ? 'Das Fach hast du schon.' : '';
  meldung('fachNeu', fehler);
  if (fehler) return $('fachNeu').focus();
  mem.faecher.weg = mem.faecher.weg.filter(x => x !== standard);
  if (!standard) mem.faecher.plus.push(f);
  speichern();
  zurueck();
};
$('fachWeg').onclick = () => {
  const n = mem.noten.filter(x => x.fach === fachName).length;
  if (!confirm(n ? `${fachName} mit ${n === 1 ? 'einer Note' : n + ' Noten'} löschen?` : `${fachName} aus der Liste entfernen?`)) return;
  mem.noten = mem.noten.filter(x => x.fach !== fachName);
  mem.faecher.plus = mem.faecher.plus.filter(x => x !== fachName);
  if (faecherFuer(mem.klasse, mem.zweig).includes(fachName)) mem.faecher.weg.push(fachName);
  speichern();
  zurueck();
};

/* ---------- Účet: přihlášení a spojení se serverem ---------- */
let syncUhr, syncLaeuft = false, syncNochmal = false, altesPasswort = '';
const inhalt = () => { const { name, klasse, fertig, zweig, hj, tests, noten, faecher } = mem; return JSON.parse(JSON.stringify({ name, klasse, fertig, zweig, hj, tests, noten, faecher })); };
const gesichert = () => !!konto?.basis && gleicheDaten(inhalt(), konto.basis);
const FEHLER = {
  offline: 'Das geht nur mit Internet. Versuch es gleich noch mal.', vergeben: 'Den Namen gibt es schon. Nimm einen anderen.', falsch: 'Name oder Passwort stimmt nicht.',
  'zu-oft': 'Zu viele Versuche. Warte 15 Minuten.', gleich: 'Nimm ein anderes Passwort als bisher.', unbekannt: 'Dieses Konto gibt es nicht mehr.',
};
const fehlerText = e => FEHLER[e.message] || 'Das hat nicht geklappt. Versuch es gleich noch mal.';

async function synchronisiere() {
  if (!konto?.token || konto.neuesPasswort) return;
  if (syncLaeuft) { syncNochmal = true; return; }
  syncLaeuft = true;
  const k = konto;
  try {
    const d = await api('GET', 'daten', { token: k.token });
    if (konto !== k) return;
    if (!k.basis || d.version !== k.version) uebernimm(abgleich(k.basis, inhalt(), d.daten));
    Object.assign(k, { version: d.version, basis: d.daten, admin: d.admin });
    const senden = inhalt();
    if (!gleicheDaten(senden, k.basis)) {
      const r = await api('PUT', 'daten', { token: k.token, body: { daten: senden, version: d.version } });
      if (konto !== k) return;
      Object.assign(k, { version: r.version, basis: senden });
    }
  } catch (e) {
    if (konto !== k) return;
    if (e.status === 401) { k.token = ''; lokalSpeichern(); gehe('konto', { ersetzen: true }); }
    else if (e.message === 'neues-passwort') { k.neuesPasswort = true; gehe('passwort', { ersetzen: true }); }
    else if (e.status === 409) syncNochmal = true;
  } finally {
    syncLaeuft = false;
    if (konto) lokalSpeichern();
    if (jetzt === 'mehr') zeigeMehr();
    if (syncNochmal) { syncNochmal = false; clearTimeout(syncUhr); syncUhr = setTimeout(synchronisiere, 300); }
  }
}

// Data z jiného zařízení. Rozepsaný formulář se nepřekresluje.
function uebernimm(neu) {
  const klasse = mem.klasse;
  mem = neu;
  sauberMem(mem);
  if (!Object.hasOwn(daten.klassen, mem.klasse || '')) { delete mem.klasse; delete mem.fertig; }
  if (mem.klasse && mem.klasse !== klasse) waehleKlasse(mem.klasse);
  if (mem.klasse && ['klasse', 'zweig'].includes(jetzt) && !bearbeiten) return gehe(startseite(), { ersetzen: true });
  if (mem.klasse && ['heute', 'tests', 'noten', 'fach', 'mehr'].includes(jetzt)) zeige({ s: jetzt, edit: false });
  if (mem.klasse && jetzt === 'kalender') { const y = $('kalBody').scrollTop; zeigeKalender($('jahr').getAttribute('aria-pressed') === 'true'); $('kalBody').scrollTop = y; }
}

let kontoNeu = true;
function zeigeKonto() {
  if (konto?.name) { kontoNeu = false; $('kontoName').value ||= konto.name; }
  $('kontoAbgelaufen').hidden = !konto;
  zeigeKontoArt();
}
function zeigeKontoArt() {
  $('artNeu').setAttribute('aria-pressed', kontoNeu);
  $('artAlt').setAttribute('aria-pressed', !kontoNeu);
  $('kontoPw').autocomplete = kontoNeu ? 'new-password' : 'current-password';
  $('kontoDaten').hidden = !kontoNeu;
  $('kontoPwTipp').textContent = kontoNeu ? 'Mindestens 8 Zeichen' : `Passwort vergessen? Schreib an ${FEHLER_MAIL}.`;
  $('kontoOk').textContent = kontoNeu ? 'Konto erstellen' : 'Anmelden';
  meldung('kontoName', ''); meldung('kontoPw', ''); meldung('kontoHaken', '');
}
$('kontoHaken').onchange = () => meldung('kontoHaken', '');
$('artNeu').onclick = () => { kontoNeu = true; zeigeKontoArt(); };
$('artAlt').onclick = () => { kontoNeu = false; zeigeKontoArt(); };
alle('.pwZeigen:not([data-go])').forEach(b => { b.onclick = () => {
  const zeigen = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', zeigen);
  alle('.pw', b.closest('section')).forEach(e => { e.type = zeigen ? 'text' : 'password'; });
}; });

// Tlačítko je po dobu práce vypnuté, aby se nic neodeslalo dvakrát.
async function mitKnopf(id, aufgabe) {
  if ($(id).disabled) return;
  $(id).disabled = true;
  try { await aufgabe(); } finally { $(id).disabled = false; }
}
const lang8 = p => p.length >= 8 ? '' : 'Das Passwort braucht mindestens 8 Zeichen.';

$('kontoForm').onsubmit = e => { e.preventDefault(); mitKnopf('kontoOk', async () => {
  const name = $('kontoName').value.trim(), pw = $('kontoPw').value;
  const f1 = nameOk(name) ? '' : '3 bis 20 Zeichen, nur Buchstaben, Zahlen, Punkt und Striche.', f2 = kontoNeu ? lang8(pw) : pw ? '' : 'Schreib noch dein Passwort dazu.';
  meldung('kontoName', f1); meldung('kontoPw', f2);
  const f3 = kontoNeu && !$('kontoHaken').checked ? 'Ohne dein Okay geht es nicht.' : '';
  meldung('kontoHaken', f3);
  if (f1 || f2 || f3) return $(f1 ? 'kontoName' : f2 ? 'kontoPw' : 'kontoHaken').focus();
  let r;
  try { r = await api('POST', kontoNeu ? 'registrieren' : 'anmelden', { body: { name, passwort: await ableiten(name, pw) } }); }
  catch (x) { return meldung(x.message === 'vergeben' ? 'kontoName' : 'kontoPw', fehlerText(x)); }
  // Na zařízení ještě můžou být data jiného účtu. Ta se nesmí smíchat.
  const derselbe = konto && konto.name === r.name;
  if (konto && !derselbe) { mem = {}; sauberMem(mem); }
  konto = { name: r.name, token: r.token, admin: r.admin, neuesPasswort: r.neuesPasswort, version: derselbe ? konto.version : 0, basis: derselbe ? konto.basis : null };
  altesPasswort = r.neuesPasswort ? pw : '';
  $('kontoPw').value = $('kontoName').value = '';
  $('kontoHaken').checked = false;
  navigator.storage?.persist?.().catch(() => {});
  await weiter(kontoNeu);
}); };

async function weiter(neu = false) {
  imOnboarding = neu;
  lokalSpeichern();
  if (!konto.neuesPasswort) await synchronisiere();
  if (!konto?.token) return;
  if (!mem.name) { mem.name = konto.name; speichern(); }
  if (startseite() === 'klasse' && linkKlasse) { imOnboarding = true; return klasseFertig(linkKlasse); }
  if (startseite() !== 'heute') imOnboarding = true;
  nurZweig = startseite() === 'zweig' && !!mem.fertig;
  gehe(startseite(), { ersetzen: true });
}

function zeigePasswort() {
  const muss = !!konto.neuesPasswort;
  $('pwZurueck').hidden = muss;
  $('pwTitel').textContent = muss ? 'Wähl ein neues Passwort' : 'Passwort ändern';
  $('pwAltTeil').hidden = muss && !!altesPasswort;
  $('pwAlt').value = muss ? altesPasswort : ''; $('pwNeu').value = '';
  $('pwNutzer').value = konto.name;
  meldung('pwAlt', ''); meldung('pwNeu', '');
}
$('pwForm').onsubmit = e => { e.preventDefault(); mitKnopf('pwOk', async () => {
  const alt = $('pwAlt').value, neu = $('pwNeu').value, f1 = alt ? '' : 'Schreib noch dein altes Passwort dazu.', f2 = lang8(neu);
  meldung('pwAlt', f1); meldung('pwNeu', f2);
  if (f1 || f2) return $(f1 ? 'pwAlt' : 'pwNeu').focus();
  const muss = konto.neuesPasswort;
  try {
    const r = await api('POST', 'passwort', { token: konto.token, body: { alt: await ableiten(konto.name, alt), neu: await ableiten(konto.name, neu) } });
    Object.assign(konto, { token: r.token, neuesPasswort: false });
  } catch (x) {
    if (x.status === 401) { konto.token = ''; lokalSpeichern(); return gehe('konto', { ersetzen: true }); }
    if (x.message === 'falsch') { $('pwAltTeil').hidden = false; return meldung('pwAlt', 'Das alte Passwort stimmt nicht.'); }
    return meldung('pwNeu', fehlerText(x));
  }
  altesPasswort = '';
  $('pwAlt').value = $('pwNeu').value = '';
  lokalSpeichern();
  if (muss) await weiter(); else zurueck();
  setTimeout(() => toast('Neues Passwort gespeichert'), 300);
}); };

function vergiss() {
  konto = null; mem = {}; sauberMem(mem); lokalSpeichern(); lege(SPEICHER, null);
  stunden = null; lege(SPEICHER + '-stunden', null);
  kontoNeu = false; imOnboarding = false; linkKlasse = ''; fachName = '';
  gehe('konto', { ersetzen: true });
}
$('abmelden').onclick = () => mitKnopf('abmelden', async () => {
  await synchronisiere();
  if (!konto?.token) return;
  if (!confirm(gesichert() ? 'Auf diesem Gerät abmelden? Dein Konto bleibt.' : 'Nicht alles ist gespeichert, weil das Internet fehlt. Trotzdem abmelden? Die letzten Änderungen sind dann weg.')) return;
  api('POST', 'abmelden', { token: konto.token }).catch(() => {});
  vergiss();
});
$('wegForm').onsubmit = e => { e.preventDefault(); mitKnopf('wegOk', async () => {
  const pw = $('wegPw').value;
  meldung('wegPw', pw ? '' : 'Schreib noch dein Passwort dazu.');
  if (!pw) return $('wegPw').focus();
  if (!confirm('Konto wirklich für immer löschen?')) return;
  try { await api('POST', 'loeschen', { token: konto.token, body: { passwort: await ableiten(konto.name, pw) } }); }
  catch (x) { return meldung('wegPw', x.message === 'falsch' ? 'Das Passwort stimmt nicht.' : fehlerText(x)); }
  vergiss(); kontoNeu = true; zeigeKontoArt();
}); };

/* ---------- Admin: jen jména účtů a reset hesla ---------- */
let konten = [];
async function zeigeAdmin() {
  $('adminNeu').hidden = true; $('adminListe').innerHTML = ''; $('adminSuche').value = '';
  $('adminStatus').textContent = 'Wird geladen';
  try { konten = (await api('GET', 'admin/konten', { token: konto.token })).konten; adminListe(); }
  catch (x) { $('adminStatus').textContent = fehlerText(x); }
}
function adminListe() {
  const q = $('adminSuche').value.trim().toLowerCase(), treffer = konten.filter(k => k.name.toLowerCase().includes(q));
  $('adminStatus').textContent = konten.length ? `${treffer.length} von ${konten.length} Konten` : 'Noch keine Konten.';
  $('adminListe').innerHTML = treffer.map(k => `<button data-reset="${esc(k.name)}"><b>${esc(k.name)}</b>${k.reset ? '<small>Zurückgesetzt</small>' : ''}</button>`).join('');
}
$('adminSuche').oninput = adminListe;
async function setzeZurueck(name) {
  if (!confirm(`Passwort von ${name} zurücksetzen? Das alte gilt dann nicht mehr.`)) return;
  const pw = zufallsPasswort();
  try { await api('POST', 'admin/reset', { token: konto.token, body: { name, passwort: await ableiten(name, pw) } }); }
  catch (x) { return toast(fehlerText(x)); }
  konten.find(k => k.name === name).reset = 1;
  adminListe();
  $('adminName').textContent = 'Neues Passwort für ' + name;
  $('adminPw').textContent = pw;
  $('adminNeu').hidden = false;
  $('adminBody').scrollTop = 0;
}

/* ---------- Kalendář v mobilu ---------- */
function zeigeAbo() {
  const https = new URL(`kalender/${mem.klasse}.ics`, location.href).href, webcal = https.replace(/^https?:/, 'webcal:');
  $('aboApple').href = webcal;
  $('aboGoogle').href = 'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(webcal);
  $('aboOutlook').href = `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=${encodeURIComponent('Blockplan ' + mem.klasse)}`;
  $('aboLink').onclick = () => kopiere(https);
}
alle('#aboApple,#aboGoogle,#aboOutlook').forEach(a => a.addEventListener('click', e => {
  if (istLokal) { // z počítače, kde appka běží jen lokálně, si Google ani Outlook soubor nestáhne
    e.preventDefault(); gehe('fertig');
    return toast('Das Abo klappt erst, wenn die App online ist.');
  }
  setTimeout(() => gehe('fertig'), 400);
}));

/* ---------- Mehr ---------- */
function zeigeMehr() {
  $('mehrName').textContent = mem.name || 'Kein Name';
  $('mehrKonto').textContent = konto.name;
  $('mehrStand').textContent = gesichert() ? '' : 'Noch nicht gespeichert';
  $('mehrAdmin').hidden = !konto.admin;
  $('mehrKlasse').textContent = `${daten.klassen[mem.klasse]}, ${mem.klasse}`;
  $('mehrZweig').hidden = !waehltZweig(mem.klasse);
  $('mehrZweigName').textContent = mem.zweig === 'W' ? 'Wirtschaft' : 'Sozial';
  $('mehrHandy').hidden = istApp;
  $('planStand').textContent = mitJahr(daten.stand);
  $('planBis').textContent = mitJahr(daten.letzterSchultag);
}
$('klassenLink').onclick = () => kopiere(new URL('#klasse=' + encodeURIComponent(mem.klasse), location.href.split(/[?#]/)[0]).href);
alle('.dsMail').forEach(a => { a.href = 'mailto:' + FEHLER_MAIL; a.textContent = FEHLER_MAIL; });

/* ---------- Nahlásit chybu ---------- */
const gewaehlt = id => $(id).querySelector('[aria-pressed=true]')?.textContent;
const waehle = (id, i) => alle('button', $(id)).forEach((b, n) => b.setAttribute('aria-pressed', n === i));
function zeigeFehler() {
  waehle('fehlerWas', 0);
  let w = 0;
  if (fehlerTag) {
    const mo = k => plus(k, -((wochentag(k) + 6) % 7));
    const a = mo(fehlerTag), b = mo(heute);
    w = a < b ? -1 : a === b ? 0 : a === plus(b, 7) ? 1 : 2;
  }
  waehle('fehlerWann', w);
}
alle('.chips').forEach(c => c.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) alle('button', c).forEach(x => x.setAttribute('aria-pressed', x === b));
}));
$('fehlerMail').onclick = () => {
  const zeilen = [`Klasse: ${mem.klasse}`, `Was stimmt nicht: ${gewaehlt('fehlerWas')}`];
  const wann = gewaehlt('fehlerWann');
  if (wann) zeilen.push(`Woche: ${wann}`);
  if (fehlerTag) zeilen.push(`Tag: ${TAGE[wochentag(fehlerTag)]}, ${mitJahr(fehlerTag)}`);
  zeilen.push(`Gemeldet am: ${mitJahr(heute)}`, `Stand vom Blockplan: ${mitJahr(daten.stand)}`, '', 'So ist es richtig: ');
  location.href = `mailto:${FEHLER_MAIL}?subject=${encodeURIComponent('Fehler im Blockplan ' + mem.klasse)}&body=${encodeURIComponent(zeilen.join('\r\n'))}`;
};

/* ---------- Společné ---------- */
let toastUhr;
function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastUhr);
  if (text) toastUhr = setTimeout(() => toast(''), 2600);
}

async function kopiere(text) {
  try { await navigator.clipboard.writeText(text); toast('Link kopiert'); }
  catch { prompt('Link kopieren:', text); }
}

const SYMBOLE = {
  heute: ['Heute', '<path d="M4 11 12 4l8 7v9H4z"/>'],
  kalender: ['Kalender', '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8 3v4M16 3v4"/>'],
  tests: ['Tests', '<path d="m5 19 1-4L16.500 4.500l3 3L9 18zM14 7l3 3"/>'],
  noten: ['Noten', '<path d="M5 20v-6M12 20V9M19 20V4"/>'],
  mehr: ['Mehr', '<path d="M5 7h14M5 12h14M5 17h14"/>'],
};
alle('.tabs').forEach(t => {
  const hier = t.closest('section').dataset.s;
  t.innerHTML = Object.entries(SYMBOLE).map(([k, [n, svg]]) => `<button data-go="${k}" ${k === hier ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>${n}</button>`).join('');
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-go],[data-back],[data-klasse],[data-zweig],[data-tag],[data-monat],[data-test],[data-fach],[data-note],[data-reset]');
  if (!b) return;
  const d = b.dataset;
  if (d.klasse) klasseFertig(d.klasse);
  else if (d.zweig) zweigFertig(d.zweig);
  else if (d.tag) oeffneTag(d.tag);
  else if (d.test) { testId = d.test; gehe('test'); }
  else if (d.fach) { fachName = d.fach; gehe('fach'); }
  else if (d.reset) setzeZurueck(d.reset);
  else if (d.note) { noteId = d.note; gehe('note'); }
  else if (d.monat) { zeigeKalender(false); zuMonat(d.monat); }
  else if ('back' in d) zurueck();
  else if (d.go !== jetzt) { fehlerTag = ''; kalTag = ''; gehe(d.go, { edit: ONBOARDING.includes(d.go) }); }
});

/* ---------- Start ---------- */
function starte() {
  const h = location.hash.slice(1), p = new URLSearchParams(h.startsWith('/') ? '' : h);
  const k = p.get('klasse'), gueltig = Object.hasOwn(daten.klassen, k || '');
  if (!Object.hasOwn(daten.klassen, mem.klasse || '')) { delete mem.klasse; delete mem.fertig; }

  if (!konto && p.get('nutzer')) { kontoNeu = false; $('kontoName').value = p.get('nutzer').slice(0, 20); }
  if (!mem.klasse && gueltig && !p.has('symbol')) linkKlasse = k; // odkaz pro třídu
  heute = heutigerTag();
  if (mem.klasse) waehleKlasse(mem.klasse);
  const alt = history.state, route = h.slice(1);
  tiefe = alt?.tiefe || 0;
  const start = startseite();
  nurZweig = start === 'zweig' && !!mem.fertig;
  if (start !== 'heute') { imOnboarding = true; tiefe = 0; gehe(route === 'datenschutz' ? route : start, { ersetzen: true }); }
  else gehe(h.startsWith('/') && ROUTEN.includes(route) && !ONBOARDING.includes(route) ? route : 'heute', { ersetzen: true });
  synchronisiere();
}

async function lade() {
  jetzt = '';
  alle('section').forEach(e => { e.hidden = e.dataset.s !== 'laden'; });
  try { await holeDaten(); }
  catch (fehler) {
    console.warn(fehler);
    const offline = !navigator.onLine;
    $('offTitel').textContent = offline ? 'Kein Internet' : 'Das hat nicht geklappt';
    $('offText').textContent = `Der Plan konnte nicht geladen werden. ${offline ? 'Prüfe deine Verbindung und versuch es noch mal.' : 'Versuch es gleich noch mal.'}`;
    alle('section').forEach(e => { e.hidden = e.dataset.s !== 'offline'; });
    return;
  }
  starte();
}
$('nochmal').onclick = lade;
addEventListener('online', () => { if (!daten) lade(); else { synchronisiere(); for (const k in stundenVersuch) delete stundenVersuch[k]; holeStunden(); } });

// Appka z plochy může běžet celé dny: po návratu zkontroluj datum a občas i nový plán.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !daten) return;
  synchronisiere();
  let neu = heute !== heutigerTag();
  heute = heutigerTag();
  holeStunden();
  if (Date.now() - geladenUm > 30 * 60e3) try { neu = await holeDaten() || neu; } catch { /* zůstane poslední známý plán */ }
  if (!neu || !plan) return;
  if (!Object.hasOwn(daten.klassen, mem.klasse)) return location.reload();
  waehleKlasse(mem.klasse);
  if (jetzt === 'heute') zeigeHeute();
  if (jetzt === 'mehr') zeigeMehr();
  if (jetzt === 'tests') zeigeTests();
  if (jetzt === 'noten') zeigeNoten();
  if (jetzt === 'kalender') { const y = $('kalBody').scrollTop; zeigeKalender($('jahr').getAttribute('aria-pressed') === 'true'); $('kalBody').scrollTop = y; }
  statusFarbe();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', statusFarbe);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* bez offline režimu */ });
lade();
