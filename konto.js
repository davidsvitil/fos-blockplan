// Přihlášení a přenos dat mezi telefonem a serverem.
import { API } from './config.js';

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const nameOk = n => /^[\p{L}\p{N}._-]{3,20}$/u.test(n.normalize('NFKC'));

// Z hesla se už v telefonu spočítá klíč. Schválně je to pomalé, aby se hesla nedala hromadně hádat.
export async function ableiten(name, passwort) {
  const text = new TextEncoder(), k = await crypto.subtle.importKey('raw', text.encode(passwort.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: text.encode('fos-blockplan:' + name.normalize('NFKC').toLowerCase()) }, k, 256));
}

// Dočasné heslo pro reset, bez znaků, které se pletou (0 a o, 1 a l).
export function zufallsPasswort() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789', p = [];
  while (p.length < 10) { const [b] = crypto.getRandomValues(new Uint8Array(1)); if (b < 248) p.push(abc[b % 31]); }
  return p.join('');
}

export async function api(methode, weg, { token, body } = {}) {
  let r;
  try {
    r = await fetch(`${API || '.'}/api/${weg}`, { method: methode, cache: 'no-store', signal: AbortSignal.timeout(15000),
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) }, body: body && JSON.stringify(body) });
  } catch { throw Object.assign(new Error('offline'), { status: 0 }); }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Object.assign(new Error(j?.fehler || 'server'), { status: r.ok ? 500 : r.status });
  return j;
}

const text = v => JSON.stringify(v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
const gleich = (a, b) => text(a) === text(b);

// Spojí změny ze dvou zařízení. basis = stav při posledním spojení, hier = tenhle telefon, dort = server.
// Co se tady nezměnilo, to se vezme ze serveru. Při změně na obou místech platí tenhle telefon.
export function abgleich(basis, hier, dort) {
  const wert = (b, h, d) => gleich(h, b) ? d : h;
  const liste = (b = [], h = [], d = []) => {
    const mit = (l, id) => l.find(x => x.id === id);
    return [...new Set([...d, ...h].map(x => x.id))].map(id => {
      const x = mit(b, id), l = mit(h, id), s = mit(d, id);
      return !l && x ? (gleich(s, x) ? undefined : s) : wert(x, l, s);
    }).filter(Boolean);
  };
  const menge = (b = [], h = [], d = []) => [...new Set([...d, ...h])].filter(x => wert(b.includes(x), h.includes(x), d.includes(x)));
  const neu = {};
  for (const f of ['name', 'klasse', 'fertig', 'zweig', 'hj']) {
    const w = basis ? wert(basis[f], hier[f], dort[f]) : dort[f] ?? hier[f];
    if (w !== undefined) neu[f] = w;
  }
  const b = basis || {};
  for (const f of ['tests', 'noten']) neu[f] = liste(b[f], hier[f], dort[f]);
  neu.faecher = { plus: menge(b.faecher?.plus, hier.faecher?.plus, dort.faecher?.plus), weg: menge(b.faecher?.weg, hier.faecher?.weg, dort.faecher?.weg) };
  return neu;
}
export { gleich };
