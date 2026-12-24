// Para probar en el ordenador: sirve la app y contesta en /api con el Codigo.gs real sobre un Google simulado.
// Datos inventados, nada sale de aquí. La clave de prueba son 64 ceros. Uso: npm run probar
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { montar } from './google.js';
import { hoyEnMadrid } from '../reglas.js';

const RAIZ = new URL('..', import.meta.url);
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const PUBLICOS = /^(index\.html|(app|reglas|datos_demo|voz_demo|tema|paisaje)\.js|estilos\.css|manifest\.webmanifest|iconos\/[\w-]+\.png)$/;
const google = montar(hoyEnMadrid());
// Voz de mentira: Groq y Claude contestan lo que se haya dejado antes en POST /dicho { texto, datos }.
let dicho = { texto: '', datos: {} };
Object.assign(google.props, { GROQ_API_KEY: 'x', ANTHROPIC_API_KEY: 'x' });
google.red.contestar = (url) => [200, url.includes('groq') ? { text: dicho.texto } : { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(dicho.datos) }] }];

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/dicho' && req.method === 'POST') {
    let cuerpo = '';
    for await (const x of req) cuerpo += x;
    dicho = JSON.parse(cuerpo);
    return res.writeHead(204).end();
  }
  if (url.pathname === '/api' && req.method === 'POST') {
    let cuerpo = '';
    for await (const x of req) cuerpo += x;
    const p = JSON.parse(cuerpo);
    if (p.t === '0'.repeat(64)) p.t = google.clave;
    const espera = Number(process.env.ESPERA || 400);   // Google tarda: conviene notarlo
    setTimeout(() => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(google.crudo(JSON.stringify(p)))), espera);
    return;
  }
  const ruta = normalize(url.pathname.slice(1) || 'index.html').replaceAll('\\', '/');
  if (!PUBLICOS.test(ruta)) return res.writeHead(404).end();
  try {
    res.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)], 'Cache-Control': 'no-store' }).end(await readFile(new URL(ruta, RAIZ)));
  } catch { res.writeHead(404).end(); }
}).listen(8020, '127.0.0.1', () => console.log('http://localhost:8020 · clave: 64 ceros'));
