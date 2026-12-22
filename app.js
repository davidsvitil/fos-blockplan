import { FEHLER_MAIL } from './config.js';
import { MONATE, TAGE, NAMEN, key, datum, plus, wochentag, istWochenende, kurz, lang, bauePlan } from './plan.js';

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

/* ---------- Paměť: jméno, třída, hotový onboarding ---------- */
const SPEICHER = 'fos-blockplan';
let mem = {};
try {
  const m = JSON.parse(localStorage.getItem(SPEICHER));
  if (m && typeof m === 'object') mem = m;
} catch { /* bez úložiště jede appka dál, jen si nic nepamatuje */ }
if (typeof mem.name !== 'string') mem.name = '';
mem.name = mem.name.slice(0, 20);
const speichern = () => { try { localStorage.setItem(SPEICHER, JSON.stringify(mem)); } catch { /* viz výš */ } };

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
const ONBOARDING = ['name', 'klasse', 'handy'];
const ROUTEN = ['heute', 'kalender', 'mehr', 'abo', 'fertig', 'fehler', ...ONBOARDING];
let jetzt = '', tiefe = 0, bearbeiten = false, linkKlasse = '', fehlerTag = '';

function adresse(s) {
  // Ikona na iPhonu má vlastní úložiště. Údaje si proto odnese v adrese za #, která se nikam neposílá.
  if (s === 'handy' && istIOS && !istApp) return '#' + new URLSearchParams({ symbol: 1, klasse: mem.klasse, name: mem.name });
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
  else gehe(bearbeiten ? 'mehr' : jetzt === 'handy' ? 'klasse' : jetzt === 'klasse' ? 'name' : 'heute', { ersetzen: true });
}

function zeige({ s, edit }) {
  const vorher = jetzt;
  jetzt = s; bearbeiten = edit;
  if ($('tag').open) $('tag').close();
  alle('section').forEach(e => { e.hidden = e.dataset.s !== s; });
  toast('');
  if (ONBOARDING.includes(s)) zeigeOnboarding(s);
  if (s === 'heute') zeigeHeute();
  if (s === 'kalender' && vorher !== 'kalender') { zeigeKalender(false); zuMonat(heute); }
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
  if (!mem.fertig && !ONBOARDING.includes(s)) return gehe('name', { ersetzen: true });
  if (mem.fertig && !imOnboarding && ONBOARDING.includes(s) && !edit) return gehe('heute', { ersetzen: true });
  zeige({ s, edit });
});

/* ---------- Onboarding ---------- */
let imOnboarding = false, installFrage = null;

function zeigeOnboarding(s) {
  const schritte = ['name', !linkKlasse && 'klasse', !istApp && 'handy'].filter(Boolean);
  const i = schritte.indexOf(s);
  alle('.st').forEach(e => {
    e.hidden = bearbeiten || schritte.length < 2;
    e.innerHTML = schritte.map((_, n) => `<i class="${n <= i ? 'd' : ''}"></i>`).join('');
  });
  alle('.nurEdit').forEach(e => { e.hidden = !bearbeiten; });
  $('name').value = mem.name;
  $('klasseFrage').textContent = (mem.name && !bearbeiten ? mem.name + ', in' : 'In') + ' welche Klasse gehst du?';
  $('klassen').innerHTML = Object.entries(daten.klassen).map(([k, n]) => `<button class="go" data-klasse="${esc(k)}"><span><b>${esc(n)}</b><small>${esc(k)}</small></span></button>`).join('');
  if (s === 'handy') zeigeSystem(istAndroid || (!istIOS && !!installFrage));
}

function nameFertig() {
  $('name').blur();
  speichern();
  if (bearbeiten) return zurueck();
  if (!linkKlasse) return gehe('klasse');
  klasseFertig(linkKlasse);
}

function klasseFertig(k) {
  const edit = bearbeiten;
  waehleKlasse(k);
  mem.fertig = true;
  delete mem.geloescht;
  speichern();
  if (edit) return gehe('heute');
  if (istApp) return onboardingEnde();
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
$('name').oninput = () => { mem.name = $('name').value.trim(); speichern(); };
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

  let titel, text;
  if (vorbei) {
    titel = 'Schuljahr vorbei';
    text = 'Der Plan für das neue Schuljahr ist noch nicht da.';
  } else if (vorher) {
    titel = 'Bald geht’s los';
    text = `Erster Schultag: ${TAGE[wochentag(start)]}, ${lang(start)}.`;
  } else if (we) {
    titel = 'Wochenende';
    text = `Am Montag: ${blockName(jetztB)}.`;
  } else {
    titel = blockName(jetztB);
    text = jetztB.b === heute ? 'Nur noch heute.' : `Noch bis ${TAGE[wochentag(jetztB.b)]}, ${kurz(jetztB.b)}.`;
    if (danach) text += ` Ab ${kurz(danach.a)}: ${blockName(danach)}.`;
  }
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
    return `<button class="${tage[k] || ''}${ist ? ' now' : ''}" ${ist ? 'aria-current="date"' : ''} ${tage[k] ? `data-tag="${k}"` : 'disabled'} aria-label="${TAGE[d.getDay()]} ${kurz(k)}, ${esc(tagName(k))}"><small>${TAGE[d.getDay()].slice(0, 2)}</small>${d.getDate()}</button>`;
  }).join('')}</div>`).join('');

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
      const kl = [t || 'w', !i && w && 't' + (w + 1), (!w || !i || tage[plus(k, -1)] !== t) && 'a', (w === 6 || i === laenge - 1 || tage[plus(k, 1)] !== t) && 'z', k === heute && 'now'].filter(Boolean).join(' ');
      return `<button class="${kl}" ${k === heute ? 'aria-current="date"' : ''} ${t ? `data-tag="${k}" aria-label="${kurz(k)}, ${esc(tagName(k))}"` : 'disabled'}>${i + 1}</button>`;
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
  if (jetzt !== 'kalender') { gehe('kalender'); zuMonat(k); }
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
  $('tagFehler').dataset.fuer = k;
  $('tag').showModal();
}
$('tagZu').onclick = () => $('tag').close();
$('tag').onclick = e => { if (e.target === $('tag')) $('tag').close(); };
$('tagFehler').onclick = e => { fehlerTag = e.currentTarget.dataset.fuer; gehe('fehler'); };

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
  $('mehrKlasse').textContent = `${daten.klassen[mem.klasse]}, ${mem.klasse}`;
  $('mehrHandy').hidden = istApp;
  $('planStand').textContent = mitJahr(daten.stand);
  $('planBis').textContent = mitJahr(daten.letzterSchultag);
}
$('klassenLink').onclick = () => kopiere(new URL('#klasse=' + encodeURIComponent(mem.klasse), location.href.split(/[?#]/)[0]).href);
$('loeschen').onclick = () => {
  if (!confirm('Name und Klasse auf diesem Gerät löschen?')) return;
  // Značka zabrání tomu, aby si ikona na iPhonu vzala smazané údaje znovu z adresy.
  mem = { name: '', geloescht: true };
  try { localStorage.removeItem(SPEICHER); } catch { /* nevadí */ }
  if (istApp) speichern();
  imOnboarding = true; linkKlasse = '';
  gehe('name', { ersetzen: true });
};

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
  $('fehlerNote').textContent = `Es öffnet sich eine fertige E-Mail${fehlerTag ? ` zum ${lang(fehlerTag)}` : ''}. Du kannst sie vor dem Senden noch ändern.${FEHLER_MAIL ? '' : ' Den Empfänger trägst du selbst ein.'}`;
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
  mehr: ['Mehr', '<path d="M5 7h14M5 12h14M5 17h14"/>'],
};
alle('.tabs').forEach(t => {
  const hier = t.closest('section').dataset.s;
  t.innerHTML = Object.entries(SYMBOLE).map(([k, [n, svg]]) => `<button data-go="${k}" ${k === hier ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>${n}</button>`).join('');
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-go],[data-back],[data-klasse],[data-tag],[data-monat]');
  if (!b) return;
  const d = b.dataset;
  if (d.klasse) klasseFertig(d.klasse);
  else if (d.tag) oeffneTag(d.tag);
  else if (d.monat) { zeigeKalender(false); zuMonat(d.monat); }
  else if ('back' in d) zurueck();
  else if (d.go !== jetzt) { fehlerTag = ''; gehe(d.go, { edit: ONBOARDING.includes(d.go) }); }
});

/* ---------- Start ---------- */
function starte() {
  const h = location.hash.slice(1), p = new URLSearchParams(h.startsWith('/') ? '' : h);
  const k = p.get('klasse'), gueltig = Object.hasOwn(daten.klassen, k || '');
  if (!Object.hasOwn(daten.klassen, mem.klasse || '')) { delete mem.klasse; delete mem.fertig; }

  if (!mem.fertig && gueltig) {
    if (!p.has('symbol')) linkKlasse = k; // odkaz pro třídu
    else if (istApp && !mem.geloescht) { // první otevření z ikony na iPhonu
      mem = { name: (p.get('name') || '').slice(0, 20), klasse: k, fertig: true };
      speichern();
    }
  }
  heute = heutigerTag();
  if (mem.klasse) waehleKlasse(mem.klasse);
  const alt = history.state, route = h.slice(1);
  tiefe = alt?.tiefe || 0;
  if (!mem.fertig) { imOnboarding = true; tiefe = 0; gehe('name', { ersetzen: true }); }
  else gehe(h.startsWith('/') && ROUTEN.includes(route) && !ONBOARDING.includes(route) ? route : 'heute', { ersetzen: true });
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
addEventListener('online', () => { if (!daten) lade(); });

// Appka z plochy může běžet celé dny: po návratu zkontroluj datum a občas i nový plán.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !daten) return;
  let neu = heute !== heutigerTag();
  heute = heutigerTag();
  if (Date.now() - geladenUm > 30 * 60e3) try { neu = await holeDaten() || neu; } catch { /* zůstane poslední známý plán */ }
  if (!neu || !plan) return;
  if (!Object.hasOwn(daten.klassen, mem.klasse)) return location.reload();
  waehleKlasse(mem.klasse);
  if (jetzt === 'heute') zeigeHeute();
  if (jetzt === 'mehr') zeigeMehr();
  if (jetzt === 'kalender') { const y = $('kalBody').scrollTop; zeigeKalender($('jahr').getAttribute('aria-pressed') === 'true'); $('kalBody').scrollTop = y; }
  statusFarbe();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', statusFarbe);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* bez offline režimu */ });
lade();
