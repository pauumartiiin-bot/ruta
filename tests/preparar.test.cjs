const test = require('node:test');
const assert = require('node:assert/strict');
const { Libro, Pestana, cargar } = require('./simulador.cjs');

const CAB = ['ID', 'Tarea', 'Frente', 'Fase', 'Empieza', 'Fecha límite', 'Horas previstas', 'Enlace', 'Estado', 'Nota', 'Orden (fórmula)'];
const nuevo = (cab = CAB, zona = 'America/Los_Angeles') => new Libro([
  new Pestana('Tareas', [cab, ['T01', 'Tarea inventada', 'Frente A', '1. Inicio', '01/02/2030', '03/02/2030', '2', '', 'Pendiente', '', '1'],
    ['T02', 'Otra', 'Frente B', '1. Inicio', '', '', '', '', 'Pendiente', '', '2'], ['T03', 'Otra más', 'Frente A', '1. Inicio', '', '', '', '', 'Pendiente', '', '3']]),
  new Pestana('Hitos', [['Hito', 'Fecha', 'Días que faltan'], ['Hito inventado', '05/02/2030', '4']]),
  new Pestana('Horas', [['Etapa', 'Frente A', 'Otra bolsa', 'Total'], ['Inicio', 3, 2, 5]]),
], zona);
const nombres = (l) => l.pestanas.map((p) => p.nombre);
const datos = (l, n) => JSON.stringify([...l.getSheetByName(n).celdas]);

test('crea las tres pestañas al final, corrige la zona y no toca lo que había', () => {
  const l = nuevo();
  const antes = datos(l, 'Tareas') + datos(l, 'Hitos');
  const { prepararHoja, cerrojo } = cargar(l);
  prepararHoja();
  assert.deepEqual(nombres(l), ['Tareas', 'Hitos', 'Horas', 'Horario', 'Sesiones', 'Frentes']);
  assert.equal(l.zona, 'Europe/Madrid');
  assert.equal(datos(l, 'Tareas') + datos(l, 'Hitos'), antes);
  assert.equal(cerrojo.abierto, 0);
});

test('Horario: siete días, fin de semana libre y ninguna hora inventada', () => {
  const l = nuevo();
  cargar(l).prepararHoja();
  const filas = l.getSheetByName('Horario').getRange(2, 1, 7, 10).getDisplayValues();
  assert.deepEqual(filas.map((f) => f[0]), ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']);
  assert.deepEqual(filas.map((f) => f[1]), ['', '', '', '', '', 'Libre', 'Libre']);
  assert.ok(filas.every((f) => f.slice(2).every((v) => v === '')));
});

test('Sesiones: los frentes se eligen de la columna Frente de Tareas', () => {
  const l = nuevo();
  cargar(l).prepararHoja();
  assert.deepEqual(l.getSheetByName('Sesiones').validaciones[0][4], { rango: ['Tareas', 2, 3], invalidos: false });
});

test('Frentes: uno por renglón, y la bolsa solo si se llama igual que una columna de Horas', () => {
  const l = nuevo();
  cargar(l).prepararHoja();
  assert.deepEqual(l.getSheetByName('Frentes').getRange(1, 1, 4, 3).getDisplayValues(), [['Frente', 'Bolsa', 'Palabras'], ['Frente A', 'Frente A', ''], ['Frente B', '', ''], ['', '', '']]);
});

test('en una hoja que ya se usaba, añade las columnas a la derecha y no toca lo que había', () => {
  const l = nuevo();
  l.pestanas.push(new Pestana('Horario', [['Día', 'Jornada', 'Nota'], ['Lunes', 'Libre', 'x']]));
  const antes = JSON.parse(datos(l, 'Horas')).concat(JSON.parse(datos(l, 'Horario')));
  cargar(l).prepararHoja();
  assert.deepEqual(l.getSheetByName('Horas').getRange(1, 1, 1, 7).getDisplayValues()[0], ['Etapa', 'Frente A', 'Otra bolsa', 'Total', 'Desde el día', 'Desde la tarea', 'En estado']);
  assert.deepEqual(l.getSheetByName('Horario').getRange(1, 1, 1, 4).getDisplayValues()[0], ['Día', 'Jornada', 'Nota', 'Minutos hasta casa']);
  const ahora = new Map([...JSON.parse(datos(l, 'Horas')), ...JSON.parse(datos(l, 'Horario'))].map((x) => [JSON.stringify(x), 1]));
  assert.ok(antes.every((x) => ahora.has(JSON.stringify(x))));
  assert.match(cargar(l).prepararHoja(), /Horas: ya tenía sus columnas/);
});

test('repetirla no duplica ni borra lo que hayas rellenado', () => {
  const l = nuevo();
  const { prepararHoja } = cargar(l);
  prepararHoja();
  l.getSheetByName('Horario').getRange(3, 4).setValue('16:00');
  const antes = datos(l, 'Horario');
  assert.match(prepararHoja(), /Horario: ya existía/);
  assert.equal(l.pestanas.length, 6);
  assert.equal(datos(l, 'Horario'), antes);
});

test('si una fecha cambia, lo deshace todo', () => {
  const l = nuevo();
  const { prepararHoja, cerrojo } = cargar(l, () => l.getSheetByName('Tareas').getRange(2, 6).setValue('02/02/2030'));
  assert.throws(prepararHoja, /No se ha cambiado nada/);
  assert.deepEqual(nombres(l), ['Tareas', 'Hitos', 'Horas']);
  assert.equal(l.getSheetByName('Horas').getLastColumn(), 4);   // también quita las columnas añadidas
  assert.equal(l.zona, 'America/Los_Angeles');
  assert.equal(cerrojo.abierto, 0);
});

test('si falla a medias al crear Sesiones, quita también Horario', () => {
  const l = nuevo();
  const original = l.insertSheet.bind(l);
  l.insertSheet = (n, i) => {
    const p = original(n, i);
    if (n === 'Sesiones') p.setFrozenRows = () => { throw new Error('fallo simulado'); };
    return p;
  };
  assert.throws(cargar(l).prepararHoja, /fallo simulado/);
  assert.deepEqual(nombres(l), ['Tareas', 'Hitos', 'Horas']);
});

test('en otra hoja, o con las columnas movidas, para antes de tocar nada', () => {
  const otra = new Libro([new Pestana('Otra cosa')], 'X');
  assert.throws(cargar(otra).prepararHoja, /no es la hoja/);
  const movida = nuevo(['ID', 'Frente', 'Tarea', ...CAB.slice(3)]);
  assert.throws(cargar(movida).prepararHoja, /columna 2/);
  assert.equal(movida.zona, 'America/Los_Angeles');
  assert.equal(movida.pestanas.length, 3);
});
