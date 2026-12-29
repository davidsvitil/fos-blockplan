// Adresa, na kterou chodí hlášení chyb.
export const FEHLER_MAIL = 'davidsvitil20@gmail.com';

// Adresa serveru s účty. Na localhostu se používá místní zkušební server, na internetu Cloudflare.
// Když se adresa změní, uprav ji i v connect-src v index.html.
const lokal = ['localhost', '127.0.0.1', undefined].includes(globalThis.location?.hostname);
export const API = lokal ? '' : 'https://fos-blockplan-api.davidsvitil19.workers.dev';
