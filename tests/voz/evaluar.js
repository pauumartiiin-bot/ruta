// Mide a la IA con las 75 frases y el prompt real de Voz.gs. Llama a Claude de verdad: unos 2 céntimos cada vez.
// Uso: npm run evaluar (o npm run evaluar -- confirmar, solo el tercer grupo), con ANTHROPIC_API_KEY en el archivo .env (fuera de Git).
import { corregirDias } from '../../reglas.js';
import { preguntar } from './modelo.js';
import { CONFIRMAR, FRASES, FRENTES, HOY, HOY_CONFIRMAR, NUEVAS } from './frases.js';

const CAMPOS = { accion: '', titulo: '', busca: '', busca_fecha: '', fecha: '', fecha_fin: '', inicio: '', fin: '', minutos: 0, mueve_minutos: 0, todo_el_dia: false, frente: '' };

/** Un dato de más que lleva a la misma propuesta no es un fallo: la duración junto a las dos horas, el final junto a la duración, u «hoy» al apuntar horas. */
function igualDeBien(k, datos, espera, hoy) {
  const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
  if (k === 'minutos' && espera.fin && espera.inicio) return datos.minutos === min(espera.fin) - min(espera.inicio);
  if (k === 'fin' && espera.minutos && espera.inicio && datos.fin) return min(datos.fin) === min(espera.inicio) + espera.minutos;
  return k === 'fecha' && espera.accion === 'horas' && datos.fecha === hoy;
}

/** Mide dos cosas: lo que contesta la IA sola y lo que queda después de la regla de los días, que es lo que ve la persona. */
async function probar({ frase, espera, hoy }) {
  const { datos, ms, coste } = await preguntar(frase, hoy, FRENTES);
  return { frase, mal: fallos(datos, espera, hoy), conRegla: fallos(corregirDias(datos, frase, hoy), espera, hoy), ms, coste };
}

function fallos(datos, espera, hoy) {
  return Object.keys(CAMPOS).filter((k) => {
    const e = espera[k] ?? CAMPOS[k];
    if (espera.accion === 'nada' && k !== 'accion') return false;   // si no es nada, lo demás no se usa
    if (espera[k] === undefined && igualDeBien(k, datos, espera, hoy)) return false;
    return e instanceof RegExp ? !e.test(datos[k]) : datos[k] !== e;
  }).map((k) => `${k}: «${datos[k]}», y no ${espera[k] ?? 'vacío'}`);
}

const grupos = { Frases: [FRASES, HOY], nuevas: [NUEVAS, HOY], confirmar: [CONFIRMAR, HOY_CONFIRMAR] };
const solo = process.argv[2];
if (solo && !grupos[solo]) { console.error(`No hay ningún grupo «${solo}»`); process.exit(1); }
const todas = Object.entries(grupos).filter(([g]) => !solo || g === solo).flatMap(([grupo, [frases, hoy]]) => frases.map((f) => ({ ...f, grupo, hoy })));
const r = new Array(todas.length);
let siguiente = 0;
const turno = async () => {   // 4 a la vez: con más, la API tarda más en contestar
  while (siguiente < todas.length) { const i = siguiente++; r[i] = { grupo: todas[i].grupo, ...await probar(todas[i]).catch((e) => ({ frase: todas[i].frase, mal: [e.message], conRegla: [e.message], ms: 0, coste: 0 })) }; }
};
await Promise.all(Array.from({ length: 4 }, turno));
r.filter((x) => x.mal.length).forEach((x) => console.log(`❌ ${x.frase}${x.conRegla.length ? '' : ' (lo arregla la regla)'}\n   ${x.mal.join('\n   ')}`));
const bien = (l) => `${l.filter((x) => !x.mal.length).length} de ${l.length}, y ${l.filter((x) => !x.conRegla.length).length} con la regla`;
const ms = r.map((x) => x.ms).sort((a, b) => a - b);
console.log(`${[...new Set(r.map((x) => x.grupo))].map((g) => `${g}: ${bien(r.filter((x) => x.grupo === g))}`).join(' · ')} · mediana ${Math.round(ms[ms.length >> 1])} ms · ${r.reduce((s, x) => s + x.coste, 0).toFixed(4)} $`);
