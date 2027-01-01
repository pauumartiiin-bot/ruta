// Casos límite elegidos a propósito. Todos los datos son inventados. Se ejecutan con: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as r from '../reglas.js';
import { datosDemo } from '../datos_demo.js';

const HOY = '2026-12-22';   // martes; el domingo es el 27
const t = (id, limite, mas = {}) => ({ id, tarea: 'Tarea ' + id, frente: 'F', fase: '1. Uno', empieza: null, limite, horas: null, enlace: '', estado: 'Pendiente', nota: '', ...mas });
const hoyCon = (tareas, hitos = []) => r.vistaHoy({ tareas, hitos }, HOY);
const ids = (l) => l.map((x) => x.id);

test('hoy se calcula en Madrid, también cerca de medianoche y en verano', () => {
  assert.equal(r.hoyEnMadrid(new Date('2026-12-22T22:59:00Z')), '2026-12-22');
  assert.equal(r.hoyEnMadrid(new Date('2026-12-22T23:01:00Z')), '2026-12-23');
  assert.equal(r.hoyEnMadrid(new Date('2027-07-01T22:01:00Z')), '2027-07-02');
});

test('los días no fallan con el cambio de hora', () => {
  assert.equal(r.diasEntre('2027-03-27', '2027-03-29'), 2);
  assert.equal(r.diasEntre('2026-12-22', '2027-01-03'), 12);
});

test('hoy: venció ayer = atrasada; vence hoy = hoy; mañana solo sale como lo siguiente', () => {
  const v = hoyCon([t('A', '2026-12-21'), t('B', HOY), t('C', '2026-12-23'), t('D', null, { estado: 'En curso' })]);
  assert.deepEqual([ids(v.atrasadas), ids(v.vencenHoy), v.siguiente.id], [['A'], ['B'], 'C']);
});

test('hechas y aplazadas no salen en «Hoy» aunque estén vencidas', () => {
  const v = hoyCon([t('A', '2026-12-01', { estado: 'Hecha' }), t('B', '2026-12-01', { estado: 'Aplazada' })]);
  assert.deepEqual(v, { atrasadas: [], vencenHoy: [], siguiente: null });
});

test('una descartada se trata como una aplazada: ni pendiente, ni en el avance, ni en el camino, ni en su frente', () => {
  const con = (estado) => ({ tareas: [t('A', '2026-12-01', { estado }), t('B', '2027-01-05', { estado: 'Hecha' })], hitos: [] });
  const ver = (d) => JSON.stringify([r.vistaHoy(d, HOY), r.vistaFrentes(d, HOY), r.camino(d, HOY)]).replaceAll('Descartada', 'Aplazada');
  assert.deepEqual(ver(con('Descartada')), ver(con('Aplazada')));
  assert.deepEqual(r.avance(con('Descartada').tareas), { hechas: 1, total: 1 });
  assert.deepEqual(r.vistaHoy(con('Descartada'), HOY).atrasadas, []);
});
test('el avance no cuenta las aplazadas y no divide por cero', () => {
  assert.deepEqual(r.avance([t('A', null, { estado: 'Hecha' }), t('B', null), t('C', null, { estado: 'Aplazada' })]), { hechas: 1, total: 2 });
  assert.deepEqual(r.avance([]), { hechas: 0, total: 0 });
});

test('fases por número (10 después de 2) y tareas sin fecha al final', () => {
  const v = r.fases({ tareas: [t('A', null, { fase: '10. Diez' }), t('B', null, { fase: '2. Dos' }), t('C', '2027-02-01', { fase: '2. Dos' })] });
  assert.deepEqual(v.map((f) => f.nombre), ['Dos', 'Diez']);
  assert.deepEqual(ids(v[0].abiertas), ['C', 'B']);
});

const hito = (nombre, fecha) => ({ hito: nombre, fecha, nota: '' });
const nombres = (c) => c.paradas.map((p) => p.hito || p.nombre || p.tipo);
test('ruta: paradas en orden de fecha, con «hoy» en su sitio y las fases sin fecha al final', () => {
  const c = r.camino({
    tareas: [t('A', '2026-12-10', { empieza: '2026-12-01' }), t('B', '2027-02-01', { fase: '2. Dos', empieza: '2027-01-04' }), t('C', null, { fase: '3. Tres' })],
    hitos: [hito('Lejos', '2027-03-01'), hito('Pasado', '2026-12-10'), hito('Cerca', '2027-01-10'), hito('Sin fecha', null)],
  }, HOY);
  assert.deepEqual(nombres(c), ['Uno', 'Pasado', 'hoy', 'Dos', 'Cerca', 'Lejos', 'Tres']);
  assert.equal(c.proximo.hito, 'Cerca');
  assert.deepEqual(c.paradas.filter((p) => p.ultimo).map((p) => p.hito), ['Lejos']);
});
test('ruta: el hito de hoy es el próximo y va después de «hoy»; el de ayer ya pasó', () => {
  const c = r.camino({ tareas: [], hitos: [hito('Ayer', '2026-12-21'), hito('Hoy', HOY)] }, HOY);
  assert.deepEqual(nombres(c), ['Ayer', 'hoy', 'Hoy']);
  assert.deepEqual([c.proximo.hito, c.paradas[0].pasado, c.paradas[2].pasado], ['Hoy', true, false]);
});
test('ruta: cada tarea con fecha es una piedra y sale una sola vez, detrás o delante de «hoy»', () => {
  const d = datosDemo(HOY), c = r.camino(d, HOY);
  const piedras = c.paradas.flatMap((p) => p.piedras);
  assert.deepEqual(ids(piedras).sort(), ids(d.tareas.filter((x) => x.limite && x.estado !== 'Aplazada')).sort());
  const i = c.paradas.findIndex((p) => p.tipo === 'hoy');
  assert.ok(c.paradas.slice(0, i).every((p) => p.piedras.every((x) => x.limite < HOY)));
  assert.ok(c.paradas.slice(i).every((p) => p.piedras.every((x) => x.limite >= HOY)));
});
test('ruta: para llegar a un hito cuentan sus tareas; al próximo, también las que te has dejado atrás', () => {
  const c = r.camino({ tareas: [t('Vieja', '2026-12-01'), t('Hecha', '2026-12-02', { estado: 'Hecha' }), t('A', '2027-01-05'), t('B', '2027-02-05')],
    hitos: [hito('Antes', '2026-12-10'), hito('Uno', '2027-01-05'), hito('Dos', '2027-02-10')] }, HOY);
  const de = (n) => ids(c.paradas.find((p) => p.hito === n).tareas);
  assert.deepEqual([de('Antes'), de('Uno'), de('Dos')], [['Vieja', 'Hecha'], ['Vieja', 'A'], ['B']]);
});

test('hoja sin tareas: ninguna pantalla se rompe', () => {
  const nada = { tareas: [], hitos: [] };
  assert.equal(r.vistaHoy(nada, HOY).siguiente, null);
  assert.deepEqual(r.vistaFrentes(nada, HOY), []);
  assert.deepEqual(nombres(r.camino(nada, HOY)), ['hoy']);
});

test('frentes: primero lo que va con retraso y al final lo conseguido', () => {
  const f = (id, frente, limite, mas) => t(id, limite, { frente, ...mas });
  const v = r.vistaFrentes({ tareas: [
    f('A', 'Acabado', '2026-12-01', { estado: 'Hecha' }), f('B', 'Espera', '2027-02-01', { empieza: '2027-01-04' }), f('C', 'Al día', '2027-01-03', { empieza: HOY }),
    f('D', 'Tarde', '2026-12-21'), f('E', 'Tarde', '2027-05-01'), f('F', 'Solo aplazada', null, { estado: 'Aplazada' }), f('G', 'Sin fecha', null),
  ] }, HOY);
  assert.deepEqual(v.map((x) => [x.frente, x.estado]), [['Tarde', 'retraso'], ['Al día', 'marcha'], ['Espera', 'espera'], ['Sin fecha', 'espera'], ['Acabado', 'conseguido']]);
  const casa = r.vistaFrentes({ tareas: [f('H', 'Casa', '2026-12-01', { estado: 'Hecha' }), f('I', 'Casa', null)] }, HOY)[0];
  assert.deepEqual([casa.estado, casa.meta], ['marcha', null]);   // lo ya hecho no es la meta si queda algo sin fecha
  assert.deepEqual([v[0].atrasadas, v[0].meta.id, v[2].empieza, v[3].meta], [1, 'E', '2027-01-04', null]);
});

test('textos de fechas', () => {
  assert.equal(r.cuandoVence(t('A', '2026-12-21'), HOY), 'Venció ayer');
  assert.equal(r.cuandoVence(t('A', '2026-12-12'), HOY), 'Venció hace 10 días');
  assert.equal(r.cuandoVence(t('A', HOY), HOY), 'Vence hoy');
  assert.equal(r.cuandoVence(t('A', '2026-12-24'), HOY), 'Vence el jueves 24 dic');
  assert.equal(r.cuandoVence(t('A', '2027-01-03'), HOY), 'Vence el domingo 3 ene');
  assert.equal(r.cuandoVence(t('A', '2028-04-30'), HOY), 'Vence el 30 abr 2028');
  assert.equal(r.cuandoVence(t('A', null), HOY), 'Sin fecha');
  assert.equal(r.haceCuanto('2026-12-22T10:00:00Z', Date.parse('2026-12-22T10:02:30Z')), 'hace 2 min');
});

test('la clave se limpia al pegarla; si no está entera, no vale', () => {
  const c = 'a1b2c3d4'.repeat(8);
  for (const x of [c, `  ${c}\n`, c.toUpperCase(), `Tu clave (guárdala, no la compartas): ${c}`, c.slice(0, 30) + ' ' + c.slice(30)]) assert.equal(r.limpiarClave(x), c);
  for (const x of ['', c.slice(1), c + 'a', 'z' + c.slice(1)]) assert.equal(r.limpiarClave(x), null);
});

test('la dirección solo puede ser la de una aplicación de Apps Script', () => {
  const d = 'https://script.google.com/macros/s/' + 'Ab_-1'.repeat(8) + '/exec';
  for (const x of [d, `  ${d}\n`]) assert.equal(r.limpiarDireccion(x), d);
  for (const x of ['', null, d.replace('https', 'http'), d.replace('google.com', 'google.com.example.com'), d + '.example.com', d.replace('/exec', '/dev')]) assert.equal(r.limpiarDireccion(x), null, x);
});

test('el cielo cambia justo a su hora, también a medianoche', () => {
  const a = (h) => r.cieloDe(r.aMinutos(h));
  assert.deepEqual(['00:00', '05:59', '06:00', '10:59', '11:00', '16:59', '17:00', '20:29', '20:30', '23:59'].map(a),
    ['noche', 'noche', 'manana', 'manana', 'dia', 'dia', 'tarde', 'tarde', 'noche', 'noche']);
});

test('los textos se leen sobre cualquier cielo, aunque no haya tarjeta debajo (contraste de 4,5 o más)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../estilos.css', import.meta.url), 'utf8');
  const luz = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const oscuro of [false, true]) {
    const raiz = css.match(oscuro ? /:root\[data-tema="oscuro"\] \{([^}]*)\}/ : /^:root \{([^}]*)\}/m)[1];
    const cielos = [...css.matchAll(oscuro ? /^:root\[data-tema="oscuro"\] body[^{]*\{([^}]*--c4[^}]*)\}/gm : /^body[^{]*\{([^}]*--c4[^}]*)\}/gm)].flatMap((m) => m[1].match(/#[0-9a-f]{6}/g));
    assert.equal(cielos.length, 16);
    for (const v of ['texto', 'segundo', 'acento', 'tarde']) {
      const color = raiz.match(new RegExp(`--${v}: (#[0-9a-f]{6})`))[1];
      for (const c of cielos) assert.ok(contraste(color, c) >= 4.5, `--${v} ${color} sobre ${c}: ${contraste(color, c).toFixed(2)}`);
    }
  }
});

test('todos los archivos llevan el mismo número de versión', async () => {
  const { readFileSync } = await import('node:fs');
  const leer = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const texto = leer('index.html') + leer('app.js');
  const con = [...texto.matchAll(/(estilos\.css|tema\.js|paisaje\.js|app\.js|reglas\.js|datos_demo\.js|voz_demo\.js)\?v=(\d+)/g)];
  assert.equal(con.length, 7);
  assert.equal(new Set(con.map((x) => x[2])).size, 1);
});

test('las frases de evaluación de la voz están bien escritas', async () => {
  const { FRASES, FRENTES } = await import('./voz/frases.js');
  assert.equal(FRASES.length, 30);
  assert.equal(new Set(FRASES.map((f) => f.frase)).size, 30);
  for (const f of FRENTES) assert.ok(r.bolsaDe(datosDemo(HOY).frentes, f), f);
  for (const { frase, espera } of FRASES) for (const k of ['fecha', 'fecha_fin', 'busca_fecha']) if (espera[k]) assert.notEqual(r.aDia(espera[k]), null, frase);
});

test('al compartir el enlace sale una imagen que existe, con el tamaño que dice', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const og = (n) => html.match(new RegExp(`property="og:${n}" content="([^"]+)"`))?.[1];
  assert.ok(og('title') && og('description'));
  assert.ok(og('image').startsWith(og('url')), 'la dirección va completa');
  const jpg = readFileSync(new URL('../' + og('image').slice(og('url').length), import.meta.url));
  let i = 2; while (jpg[i + 1] < 0xc0 || jpg[i + 1] > 0xc2) i += 2 + jpg.readUInt16BE(i + 2);
  assert.deepEqual([jpg.readUInt16BE(i + 7), jpg.readUInt16BE(i + 5)], [+og('image:width'), +og('image:height')]);
  assert.ok(jpg.length < 300_000, 'pesa poco');
});
