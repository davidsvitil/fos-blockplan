// Malý server jen pro zkoušení na počítači: node nastroje/server.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../server/worker.js';
import { otevri } from './databaze.mjs';

const koren = path.resolve(fileURLToPath(new URL('../', import.meta.url))), port = Number(process.argv[2]) || 5318;
const typy = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.ics': 'text/calendar; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2' };

const env = { DB: otevri(), UNTIS: process.env.FOS_UNTIS };
async function api(req, res) {
  const casti = [];
  let velikost = 0;
  for await (const c of req) { if ((velikost += c.length) > 1e6) { res.writeHead(413).end(); return; } casti.push(c); }
  const odpoved = await worker.fetch(new Request('http://localhost' + req.url, { method: req.method, headers: req.headers, body: casti.length ? Buffer.concat(casti) : undefined }), env);
  res.writeHead(odpoved.status, Object.fromEntries(odpoved.headers)).end(Buffer.from(await odpoved.arrayBuffer()));
}

http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) { api(req, res).catch(e => { console.error(e); res.writeHead(500).end(); }); return; }
  let cesta;
  try { cesta = path.join(koren, decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { cesta = ''; }
  if (cesta.endsWith(path.sep)) cesta += 'index.html';
  // Databáze a skryté složky se ven nedávají.
  if (!cesta.startsWith(koren + path.sep) || /^(lokal|\.[^\\/]*)([\\/]|$)/i.test(path.relative(koren, cesta))) { res.writeHead(403).end(); return; }
  fs.readFile(cesta, (chyba, obsah) => {
    if (chyba) { res.writeHead(404).end('404'); return; }
    res.writeHead(200, { 'Content-Type': typy[path.extname(cesta)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(obsah);
  });
}).listen(port, '127.0.0.1', () => console.log(`Blockplan běží na http://localhost:${port}/`));
