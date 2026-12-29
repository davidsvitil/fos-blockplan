-- Tabulky pro účty. Hesla se tu neukládají, jen jejich otisk.
CREATE TABLE IF NOT EXISTS konten (
  id INTEGER PRIMARY KEY,
  schluessel TEXT NOT NULL UNIQUE,      -- uživatelské jméno malými písmeny
  name TEXT NOT NULL,                   -- jméno tak, jak ho žák napsal
  salz TEXT NOT NULL,
  hash TEXT NOT NULL,
  admin INTEGER NOT NULL DEFAULT 0,
  neues_passwort INTEGER NOT NULL DEFAULT 0, -- 1 = po resetu si musí zvolit nové heslo
  daten TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 0,
  erstellt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sitzungen (
  token TEXT PRIMARY KEY,               -- otisk přihlašovacího klíče, ne klíč sám
  konto INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sitzungen_konto ON sitzungen (konto);
-- Kopie veřejného rozvrhu z WebUntis, bez učitelů.
CREATE TABLE IF NOT EXISTS stundenplan (
  klasse TEXT NOT NULL,
  montag TEXT NOT NULL,
  stand INTEGER NOT NULL DEFAULT 0,     -- kdy se rozvrh naposled povedlo stáhnout
  naechster INTEGER NOT NULL,           -- dřív se na Untis znovu neptat
  tage TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (klasse, montag)
);
CREATE TABLE IF NOT EXISTS versuche (
  wer TEXT PRIMARY KEY,
  anzahl INTEGER NOT NULL,
  bis INTEGER NOT NULL
);
