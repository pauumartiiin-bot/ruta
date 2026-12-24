// Pregunta a Claude de verdad, con el prompt y la petición de backend/Voz.gs. La clave, en .env (fuera de Git).
import { montar } from '../google.js';

const clave = process.env.ANTHROPIC_API_KEY;
if (!clave) { console.error('Falta ANTHROPIC_API_KEY en .env'); process.exit(1); }
const { ctx } = montar('2026-12-23');
const PRECIO = { entrada: 0.10 / 1e6, salida: 0.50 / 1e6 };   // claude-haiku-5-5, en dólares por token

export async function preguntar(frase, hoy, frentes) {
  const t0 = performance.now();
  const peticion = ctx.peticionVoz_(frase, hoy, frentes);
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'x-api-key': clave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify(peticion), signal: AbortSignal.timeout(20000),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`error ${res.status}: ${json.error?.message}`);
  return { datos: ctx.leerRespuesta_(json), modelo: peticion.model, ms: performance.now() - t0, coste: json.usage.input_tokens * PRECIO.entrada + json.usage.output_tokens * PRECIO.salida };
}
