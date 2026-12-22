// Malý server jen pro zkoušení na počítači: node nastroje/server.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const koren = path.resolve(fileURLToPath(new URL('../', import.meta.url))), port = Number(process.argv[2]) || 5318;
const typy = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.ics': 'text/calendar; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2' };

http.createServer((req, res) => {
  let cesta;
  try { cesta = path.join(koren, decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { cesta = ''; }
  if (cesta.endsWith(path.sep)) cesta += 'index.html';
  if (!cesta.startsWith(koren + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(cesta, (chyba, obsah) => {
    if (chyba) { res.writeHead(404).end('404'); return; }
    res.writeHead(200, { 'Content-Type': typy[path.extname(cesta)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(obsah);
  });
}).listen(port, '127.0.0.1', () => console.log(`Blockplan běží na http://localhost:${port}/`));
