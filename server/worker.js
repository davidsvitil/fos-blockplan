// Server s účty. Stejný soubor běží na počítači (nastroje/server.mjs) i na Cloudflare Workers s databází D1.
// Heslo sem nikdy nepřijde. Telefon z něj spočítá klíč (konto.js) a server ukládá jen otisk toho klíče.
const JMENO = /^[\p{L}\p{N}._-]{3,20}$/u, KLIC = /^[0-9a-f]{64}$/;
const MAX = 200_000; // nejvíc znaků dat na jeden účet

class Fehler extends Error { constructor(status, code) { super(code); this.status = status; } }
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const zufall = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async t => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const schluessel = n => n.normalize('NFKC').toLowerCase();
const jetzt = () => Math.floor(Date.now() / 1000);
const stejne = (a, b) => { let r = a.length ^ b.length; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

export default {
  async fetch(req, env) {
    const herkunft = req.headers.get('Origin');
    const kopf = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    if (herkunft && (env.HERKUNFT || '').split(',').includes(herkunft)) Object.assign(kopf, {
      'Access-Control-Allow-Origin': herkunft, 'Access-Control-Allow-Methods': 'GET, POST, PUT', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400',
    });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: kopf });
    try { return new Response(JSON.stringify(await bearbeite(req, env.DB)), { headers: kopf }); }
    catch (e) {
      if (!(e instanceof Fehler)) console.error(e);
      return new Response(JSON.stringify({ fehler: e instanceof Fehler ? e.message : 'server' }), { status: e.status || 500, headers: kopf });
    }
  },
};

async function bearbeite(req, db) {
  const weg = `${req.method} ${new URL(req.url).pathname.replace(/^.*\/api\//, '')}`;
  let body = {};
  if (req.method !== 'GET') {
    const text = await req.text();
    if (text.length > MAX) throw new Fehler(413, 'zu-gross');
    try { body = JSON.parse(text || '{}'); } catch { throw new Fehler(400, 'eingabe'); }
    if (!body || typeof body !== 'object') throw new Fehler(400, 'eingabe');
  }
  const ip = await sha('ip:' + (req.headers.get('CF-Connecting-IP') || 'lokal'));

  if (weg === 'POST registrieren') {
    const { name, passwort } = pruefe(body);
    // Celá škola může mít jednu společnou adresu, proto je limit vysoký.
    await bremse(db, 'neu:' + ip, 200);
    await zaehle(db, 'neu:' + ip, 3600);
    const salz = zufall(16);
    const r = await db.prepare('INSERT INTO konten (schluessel, name, salz, hash, erstellt) VALUES (?, ?, ?, ?, ?) ON CONFLICT (schluessel) DO NOTHING')
      .bind(schluessel(name), name, salz, await sha(salz + passwort), jetzt()).run();
    if (!r.meta.changes) throw new Fehler(409, 'vergeben');
    return anmelden(db, await finde(db, name));
  }
  if (weg === 'POST anmelden') {
    const { name, passwort } = pruefe(body), k = await finde(db, name);
    await passt(db, k, passwort, schluessel(name), ip);
    return anmelden(db, k);
  }

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const sitzung = token && await sha(token);
  const ich = sitzung && await db.prepare('SELECT k.* FROM sitzungen s JOIN konten k ON k.id = s.konto WHERE s.token = ?').bind(sitzung).first();
  if (!ich) throw new Fehler(401, 'abgemeldet');

  if (weg === 'POST abmelden') { await db.prepare('DELETE FROM sitzungen WHERE token = ?').bind(sitzung).run(); return {}; }
  if (weg === 'POST passwort') {
    if (!KLIC.test(body.alt) || !KLIC.test(body.neu)) throw new Fehler(400, 'eingabe');
    await passt(db, ich, body.alt, ich.schluessel, ip);
    if (body.alt === body.neu) throw new Fehler(400, 'gleich');
    await neuesPasswort(db, ich.id, body.neu, 0);
    return anmelden(db, ich); // ostatní zařízení se odhlásí, tohle dostane nový klíč
  }
  if (ich.neues_passwort) throw new Fehler(403, 'neues-passwort');

  if (weg === 'GET daten') return { name: ich.name, admin: !!ich.admin, version: ich.version, daten: JSON.parse(ich.daten) };
  if (weg === 'PUT daten') {
    if (!body.daten || typeof body.daten !== 'object' || Array.isArray(body.daten) || !Number.isInteger(body.version)) throw new Fehler(400, 'eingabe');
    // Uloží se jen tehdy, když mezitím nezapsalo jiné zařízení.
    const r = await db.prepare('UPDATE konten SET daten = ?, version = version + 1 WHERE id = ? AND version = ?').bind(JSON.stringify(body.daten), ich.id, body.version).run();
    if (!r.meta.changes) throw new Fehler(409, 'veraltet');
    return { version: body.version + 1 };
  }
  if (weg === 'POST loeschen') {
    if (!KLIC.test(body.passwort)) throw new Fehler(400, 'eingabe');
    await passt(db, ich, body.passwort, ich.schluessel, ip);
    await db.batch([
      db.prepare('DELETE FROM sitzungen WHERE konto = ?').bind(ich.id),
      db.prepare('DELETE FROM konten WHERE id = ?').bind(ich.id),
    ]);
    return {};
  }

  // Admin vidí jen jména a umí jen vyměnit heslo. Data ani mazání účtů tu schválně nejsou.
  if (weg.includes(' admin/') && !ich.admin) throw new Fehler(403, 'kein-admin');
  if (weg === 'GET admin/konten') return { konten: (await db.prepare('SELECT name, neues_passwort AS reset FROM konten WHERE admin = 0 ORDER BY schluessel').all()).results };
  if (weg === 'POST admin/reset') {
    const { name, passwort } = pruefe(body), k = await finde(db, name);
    if (!k || k.admin) throw new Fehler(404, 'unbekannt');
    await neuesPasswort(db, k.id, passwort, 1);
    await db.prepare('DELETE FROM versuche WHERE wer LIKE ?').bind(`login:${k.id}:%`).run();
    return {};
  }
  throw new Fehler(404, 'unbekannt');
}

function pruefe({ name, passwort }) {
  if (typeof name !== 'string' || !JMENO.test(name.normalize('NFKC')) || !KLIC.test(passwort)) throw new Fehler(400, 'eingabe');
  return { name: name.normalize('NFKC'), passwort };
}
const finde = (db, name) => db.prepare('SELECT * FROM konten WHERE schluessel = ?').bind(schluessel(name)).first();

async function anmelden(db, k) {
  const token = zufall(32);
  await db.prepare('INSERT INTO sitzungen (token, konto) VALUES (?, ?)').bind(await sha(token), k.id).run();
  const neu = await db.prepare('SELECT neues_passwort FROM konten WHERE id = ?').bind(k.id).first();
  return { token, name: k.name, admin: !!k.admin, neuesPasswort: !!neu.neues_passwort };
}

async function neuesPasswort(db, id, passwort, reset) {
  const salz = zufall(16), hash = await sha(salz + passwort);
  await db.batch([
    db.prepare('UPDATE konten SET salz = ?, hash = ?, neues_passwort = ? WHERE id = ?').bind(salz, hash, reset, id),
    db.prepare('DELETE FROM sitzungen WHERE konto = ?').bind(id),
  ]);
}

// Proti hádání hesel: 10 chyb z jedné adresy nebo 60 celkem, pak 15 minut pauza.
async function passt(db, k, passwort, name, ip) {
  const einzeln = `login:${k ? k.id : name}:${ip}`, alle = `login:${k ? k.id : name}:alle`;
  await bremse(db, einzeln, 10);
  await bremse(db, alle, 60);
  if (k && stejne(k.hash, await sha(k.salz + passwort))) { await db.prepare('DELETE FROM versuche WHERE wer = ?').bind(einzeln).run(); return; }
  await zaehle(db, einzeln, 900);
  await zaehle(db, alle, 900);
  throw new Fehler(403, 'falsch');
}
async function bremse(db, wer, max) {
  const v = await db.prepare('SELECT anzahl FROM versuche WHERE wer = ? AND bis > ?').bind(wer, jetzt()).first();
  if (v && v.anzahl >= max) throw new Fehler(429, 'zu-oft');
}
async function zaehle(db, wer, sekunden) {
  const t = jetzt();
  await db.batch([
    db.prepare('DELETE FROM versuche WHERE bis <= ?').bind(t),
    db.prepare('INSERT INTO versuche (wer, anzahl, bis) VALUES (?, 1, ?) ON CONFLICT (wer) DO UPDATE SET anzahl = anzahl + 1').bind(wer, t + sekunden),
  ]);
}
