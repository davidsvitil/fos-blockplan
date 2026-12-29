// Udělá z existujícího účtu admina (jen v místní databázi): node nastroje/admin.mjs jmeno
import { otevri } from './databaze.mjs';

const jmeno = (process.argv[2] || '').normalize('NFKC').toLowerCase();
const r = await otevri().prepare('UPDATE konten SET admin = 1 WHERE schluessel = ?').bind(jmeno).run();
console.log(r.meta.changes ? `${jmeno} je teď admin. V appce otevři Mehr.` : `Účet „${jmeno}“ neexistuje. Nejdřív se v appce zaregistruj.`);
