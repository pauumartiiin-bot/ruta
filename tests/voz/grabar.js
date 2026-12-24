// Guarda en voz_demo.js lo que contesta el modelo a las frases de la demostración, tal cual llega.
// Cada frase se pregunta como si hoy fuera cada día de la semana: así la demostración vale cualquier día. Menos de 2 céntimos.
// Uso: npm run grabar, con ANTHROPIC_API_KEY en .env. Revisa el resumen que enseña: si algo está mal, se cuenta, no se retoca.
import { writeFileSync } from 'node:fs';
import { datosDemo } from '../../datos_demo.js';
import { bolsaDe, hoyEnMadrid, propuestaDeVoz, sumarDias } from '../../reglas.js';
import { preguntar } from './modelo.js';

const FRASES = ['Dentista el jueves a las siete', 'Borra la cena del viernes', 'Retrasa la piscina media hora', 'El lunes trabajo hasta las ocho',
  'Apunta una hora de temario', 'Ya he enviado la matrícula', 'Qué tiempo hace mañana'];
const LUNES = '2027-01-11';
const dias = Array.from({ length: 7 }, (_, n) => sumarDias(LUNES, n));

let modelo = '', coste = 0;
const frases = [];
for (const frase of FRASES) {
  const respuestas = [];
  for (const dia of dias) {
    const demo = datosDemo(dia);
    const r = await preguntar(frase, dia, demo.frentes.map((f) => f.frente).filter((f) => bolsaDe(demo.frentes, f)));
    ({ modelo } = r);
    coste += r.coste;
    respuestas.push(r.datos);
    const p = propuestaDeVoz(r.datos, frase, demo, dia);
    console.log(dia, frase, '→', p.tipo, p.mensaje || JSON.stringify(p.evento || p.opciones?.map((o) => o.texto) || p.tarea?.tarea || [p.frente, p.minutos]));
  }
  frases.push({ frase, respuestas });
}
const texto = JSON.stringify({ modelo, cuando: hoyEnMadrid(), dias, frases }, null, 1);
writeFileSync(new URL('../../voz_demo.js', import.meta.url), `// Lo escribe «npm run grabar» con respuestas reales del modelo. No se edita a mano.\nexport const GRABADAS = ${texto};\n`);
console.log(`Guardado en voz_demo.js. ${coste.toFixed(4)} $`);
