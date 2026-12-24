// Mide a la IA con las 45 frases y el prompt real de Voz.gs. Llama a Claude de verdad: algo más de 1 céntimo cada vez.
// Uso: npm run evaluar, con ANTHROPIC_API_KEY en el archivo .env (fuera de Git).
import { preguntar } from './modelo.js';
import { FRASES, FRENTES, HOY, NUEVAS } from './frases.js';

const CAMPOS = { accion: '', titulo: '', busca: '', busca_fecha: '', fecha: '', fecha_fin: '', inicio: '', fin: '', minutos: 0, mueve_minutos: 0, todo_el_dia: false, frente: '' };

/** Un dato de más que lleva a la misma propuesta no es un fallo: la duración junto a las dos horas, el final junto a la duración, u «hoy» al apuntar horas. */
function igualDeBien(k, datos, espera) {
  const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
  if (k === 'minutos' && espera.fin && espera.inicio) return datos.minutos === min(espera.fin) - min(espera.inicio);
  if (k === 'fin' && espera.minutos && espera.inicio && datos.fin) return min(datos.fin) === min(espera.inicio) + espera.minutos;
  return k === 'fecha' && espera.accion === 'horas' && datos.fecha === HOY;
}

async function probar({ frase, espera }) {
  const { datos, ms, coste } = await preguntar(frase, HOY, FRENTES);
  const mal = Object.keys(CAMPOS).filter((k) => {
    const e = espera[k] ?? CAMPOS[k];
    if (espera.accion === 'nada' && k !== 'accion') return false;   // si no es nada, lo demás no se usa
    if (espera[k] === undefined && igualDeBien(k, datos, espera)) return false;
    return e instanceof RegExp ? !e.test(datos[k]) : datos[k] !== e;
  }).map((k) => `${k}: «${datos[k]}», y no ${espera[k] ?? 'vacío'}`);
  return { frase, mal, ms, coste };
}

const todas = [...FRASES, ...NUEVAS];
const r = new Array(todas.length);
let siguiente = 0;
const turno = async () => {   // 4 a la vez: con más, la API tarda más en contestar
  while (siguiente < todas.length) { const i = siguiente++; r[i] = await probar(todas[i]).catch((e) => ({ frase: todas[i].frase, mal: [e.message], ms: 0, coste: 0 })); }
};
await Promise.all(Array.from({ length: 4 }, turno));
r.filter((x) => x.mal.length).forEach((x) => console.log(`❌ ${x.frase}\n   ${x.mal.join('\n   ')}`));
const bien = (l) => `${l.filter((x) => !x.mal.length).length} de ${l.length}`;
const ms = r.map((x) => x.ms).sort((a, b) => a - b);
console.log(`Frases: ${bien(r.slice(0, FRASES.length))} · nuevas: ${bien(r.slice(FRASES.length))} · mediana ${Math.round(ms[ms.length >> 1])} ms · ${r.reduce((s, x) => s + x.coste, 0).toFixed(4)} $`);
