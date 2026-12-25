// Datos inventados. Febrero de 2030: el día 4 es lunes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../reglas.js';

const plano = (x) => JSON.parse(JSON.stringify(x));   // copia simple para comparar

const t = (id, limite, extra = {}) => ({ id, tarea: id, frente: 'Temario', empieza: '2030-01-01', limite, estado: 'Pendiente', ...extra });
const continua = (dia, horasEstudio, tope) => ({ dia, jornada: 'Continua', entrada: '08:00', salida: '16:00', horasEstudio, tope, vuelta: '60' });
// Tres frentes con bolsa y «margen», que es una bolsa sin frente. Gana la primera fila que encaja.
const FRENTES = [
  { frente: '', bolsa: 'Margen', palabras: [] }, { frente: 'Supuestos', bolsa: 'Práctica', palabras: ['supuesto', 'caso práctico'] },
  { frente: 'Temario', bolsa: 'Temario', palabras: ['tema'] }, { frente: 'Test', bolsa: 'Test', palabras: [] }, { frente: 'Casa', bolsa: '', palabras: ['maleta'] },
];
const HORARIO = [
  continua('Lunes', 2, '21:00'), continua('Martes', 1, '22:00'), continua('Miércoles', 1, '22:00'), continua('Jueves', 2, '21:00'),
  continua('Viernes', 0, ''),
  { dia: 'Sábado', jornada: 'Libre', horasEstudio: 5, tope: '', vuelta: '60' }, { dia: 'Domingo', jornada: 'Libre', horasEstudio: 5, tope: '', vuelta: '60' },
];
const ev = (fecha, titulo, inicio, fin, extra = {}) => ({ fecha, titulo, inicio, fin, todoElDia: !inicio, ...extra });
const dia = (fecha, eventos = [], horario = HORARIO, festivos = []) => plano(R.dia(fecha, horario, eventos, festivos, FRENTES));
const con = (nombre, cambios) => HORARIO.map((f) => (f.dia === nombre ? { ...f, ...cambios } : f));

// ---------- Fechas ----------
test('fechas: lunes de la semana, cambio de año, bisiesto y cambio de hora', () => {
  assert.equal(R.lunesDe('2030-02-10'), '2030-02-04');
  assert.equal(R.lunesDe('2030-02-04'), '2030-02-04');
  assert.equal(R.diasEntre('2029-12-31', '2030-01-01'), 1);
  assert.equal(R.sumarDias('2028-02-28', 1), '2028-02-29');
  assert.equal(R.diasEntre('2030-03-30', '2030-04-01'), 2);
});
test('fechas y horas que no existen no se aceptan', () => {
  for (const f of ['2030-02-30', '01/02/2030', '', null]) assert.equal(R.aDia(f), null);
  for (const h of ['25:00', '17.30', '', null]) assert.equal(R.aMinutos(h), null);
  assert.equal(R.aMinutos('9:05'), 545);
});

// ---------- Huecos ----------
test('día normal: de casa a la hora tope, y caben las horas de estudio', () => {
  const d = dia('2030-02-04');
  assert.deepEqual(d.huecos, [['17:00', '21:00']]);
  assert.equal(d.cabe, 120);
});
test('una cita parte el hueco, y los trozos de menos de 30 minutos no cuentan', () => {
  const d = dia('2030-02-04', [ev('2030-02-04', 'Cita', '17:20', '20:00')]);
  assert.deepEqual(d.huecos, [['20:00', '21:00']]);
  assert.equal(d.cabe, 60);
});
test('citas que se pisan no se restan dos veces', () => {
  const d = dia('2030-02-04', [ev('2030-02-04', 'A', '17:00', '19:00'), ev('2030-02-04', 'B', '18:00', '20:00')]);
  assert.equal(d.cabe, 60);
});
test('LABORABLE sustituye a la semana normal, también con turno de mañana y tarde', () => {
  assert.equal(dia('2030-02-04', [ev('2030-02-04', 'LABORABLE', '10:00', '20:30')]).cabe, 0);
  const d = dia('2030-02-04', [ev('2030-02-04', 'LABORABLE TARDE', '16:00', '18:30'), ev('2030-02-04', 'LABORABLE', '10:00', '14:00')]);
  assert.deepEqual(d.trabajo, [['10:00', '14:00'], ['16:00', '18:30']]);
  assert.deepEqual(d.huecos, [['19:30', '21:00']]);
});
test('jornada partida: cuenta el descanso, menos una hora para comer', () => {
  const partida = (cambios) => con('Lunes', { jornada: 'Partida', entrada: '08:00', salida: '12:00', entradaTarde: '15:00', salidaTarde: '18:00', horasEstudio: '2', vuelta: '30', tope: '20:00', ...cambios });
  const d = dia('2030-02-04', [], partida());
  assert.deepEqual(d.huecos, [['13:00', '15:00'], ['18:30', '20:00']]);
  assert.equal(d.cabe, 120);
  assert.equal(dia('2030-02-04', [ev('2030-02-04', 'Estudio: test', '13:00', '15:00')], partida()).noCabe, false);
  assert.deepEqual(dia('2030-02-04', [ev('2030-02-04', 'Médico', '13:00', '14:30')], partida()).huecos, [['14:30', '15:00'], ['18:30', '20:00']]);
  assert.deepEqual(dia('2030-02-04', [], partida({ entradaTarde: '13:00' })).huecos, [['18:30', '20:00']]);   // solo da para comer
  assert.deepEqual(dia('2030-02-04', [], partida({ tope: '18:30' })).huecos, [['13:00', '15:00']]);
  assert.match(R.porQue({ ...d, hecho: 0, propuesta: [{}] }), /una hora para comer.*13:00 a 15:00 y de 18:30 a 20:00/);
  assert.doesNotMatch(R.porQue({ ...dia('2030-02-04'), hecho: 0, propuesta: [{}] }), /comer/);
});
test('festivo: no se trabaja, salvo que haya LABORABLE', () => {
  assert.deepEqual(dia('2030-02-04', [], HORARIO, [{ fecha: '2030-02-04', nombre: 'Fiesta' }]).trabajo, []);
  assert.equal(dia('2030-02-04', [ev('2030-02-04', 'LABORABLE', '10:00', '14:00')], HORARIO, [{ fecha: '2030-02-04', nombre: 'Fiesta' }]).trabajo.length, 1);
});
test('día libre: sin reloj, cuentan sus horas de estudio', () => {
  const d = dia('2030-02-09', [ev('2030-02-09', 'Gimnasio', '11:00', '12:00')]);
  assert.equal(d.huecos, null);
  assert.equal(d.cabe, 300);
});
test('viernes con 0 horas de estudio: no pide la hora tope', () => {
  const d = dia('2030-02-08');
  assert.equal(d.falta, null);
  assert.equal(d.cabe, 0);
});
test('si falta un dato lo dice y no calcula el hueco', () => {
  assert.match(dia('2030-02-04', [], con('Lunes', { jornada: '' })).falta, /jornada/);
  assert.match(dia('2030-02-04', [], con('Lunes', { salida: '' })).falta, /entrada o de salida/);
  assert.match(dia('2030-02-04', [], con('Lunes', { salida: '07:00' })).falta, /ordenar/);
  assert.match(dia('2030-02-04', [], con('Lunes', { jornada: 'Partida' })).falta, /entrada o de salida/);
  assert.match(dia('2030-02-04', [], con('Lunes', { horasEstudio: '' })).falta, /horas de estudio/);
  assert.match(dia('2030-02-04', [], con('Lunes', { tope: '' })).falta, /hora tope/);
  assert.match(dia('2030-02-09', [ev('2030-02-09', 'LABORABLE', '10:00', '14:00')]).falta, /hora tope/);
  assert.match(dia('2030-02-04', [], con('Lunes', { vuelta: '' })).falta, /minutos hasta casa/);
  assert.equal(dia('2030-02-04', [], con('Lunes', { salida: '' })).cabe, null);
});
test('una cita hasta medianoche resta hasta la hora tope', () => {
  const d = dia('2030-02-04', [ev('2030-02-04', 'Cena', '20:00', '24:00')]);
  assert.deepEqual(d.huecos, [['17:00', '20:00']]);
});
test('las citas salen por orden de hora y se sabe si el turno es especial', () => {
  const d = dia('2030-02-04', [ev('2030-02-04', 'B', '20:00', '20:30'), ev('2030-02-04', 'A', '18:00', '18:30'), ev('2030-02-04', 'LABORABLE', '10:00', '14:00')]);
  assert.deepEqual(d.citas.map((x) => x.titulo), ['A', 'B']);
  assert.equal(d.turnoEspecial, true);
  assert.equal(dia('2030-02-05').turnoEspecial, false);
});
test('los eventos de varios días y los marcados como libre se ven, pero no restan horas', () => {
  const d = dia('2030-02-05', [ev('2030-02-04', 'Feria', '10:00', '20:00', { fechaFin: '2030-02-05' }), ev('2030-02-05', 'Nota', '17:00', '22:00', { libre: true })]);
  assert.equal(d.citas.length, 2);
  assert.equal(d.cabe, 60);
});

// ---------- Bloques de estudio ----------
test('título con varias partes: texto, minutos y bolsa', () => {
  const p = dia('2030-02-09', [ev('2030-02-09', 'Estudio: Temario tema 1 2 h · caso práctico de test 1,5 h (fin) · test 1 h · margen 0.5 h')]).plan;
  assert.deepEqual(p.map((x) => [x.texto, x.minutos, x.bolsa]), [
    ['Temario tema 1', 120, 'Temario'], ['caso práctico de test', 90, 'Práctica'], ['test', 60, 'Test'], ['margen', 30, 'Margen']]);
});
test('un bloque con hora no se resta a sí mismo, y avisa si ya no cabe', () => {
  const bloque = ev('2030-02-04', 'Estudio: Temario', '18:00', '20:00');
  const bien = dia('2030-02-04', [bloque]);
  assert.deepEqual([bien.previsto, bien.cabe, bien.noCabe], [120, 120, false]);
  assert.equal(dia('2030-02-04', [bloque, ev('2030-02-04', 'Cita', '18:00', '20:30')]).noCabe, true);
});
test('texto que no se reconoce: sin bolsa, no se adivina', () => {
  assert.equal(R.bolsaDeTexto('lectura', FRENTES), null);
  assert.equal(R.bolsaDeTexto('hacer la maleta', FRENTES), null);   // el frente está, pero no tiene bolsa
  assert.equal(R.bolsaDeTexto('sistema de fichas', FRENTES), null);   // «tema» solo vale como palabra entera
  assert.equal(R.bolsaDeTexto('', FRENTES), null);
});

// ---------- Reparto ----------
const etapa = (nombre, horas, cuando = {}) => ({ etapa: nombre, horas, desde: null, tarea: '', estado: '', ...cuando });
const ETAPAS = [
  etapa('Base', { 'Temario': 6, 'Práctica': 5, 'Test': 3, 'Ofimática': '-' }, { desde: '2030-02-01' }),
  etapa('Con simulacros', { 'Temario': 4, 'Ofimática': 5 }, { tarea: 'SIM', estado: 'En curso' }),
  etapa('Repaso', { 'Temario': 7 }, { tarea: 'SIM', estado: 'Hecha' }), etapa('Después del examen', { 'Test': 6 }, { tarea: 'EX', estado: 'Hecha' }),
];
const datos = (extra = {}) => ({ tareas: [], frentes: FRENTES, etapas: ETAPAS, horario: HORARIO, sesiones: [], eventos: [], festivos: [], ...extra });
const semana = (extra, hoy = '2030-02-04') => plano(R.semana(datos(extra), hoy));
const total = (s, bolsa) => s.dias.flatMap((d) => d.propuesta).filter((p) => p.bolsa === bolsa).reduce((a, p) => a + p.minutos, 0);

test('la etapa: la última que ya ha empezado, por fecha o por el estado de una tarea', () => {
  const con = (sim, ex, hoy = '2030-02-04') => (R.etapaActual(ETAPAS, [t('SIM', '', { estado: sim }), t('EX', '', { estado: ex })], hoy) || {}).etapa;
  assert.equal(con('Pendiente', 'Pendiente', '2030-01-31'), undefined);
  assert.equal(con('Pendiente', 'Pendiente'), 'Base');
  assert.equal(con('En curso', 'Pendiente'), 'Con simulacros');
  assert.equal(con('Hecha', 'Pendiente'), 'Repaso');
  assert.equal(con('Hecha', 'Hecha'), 'Después del examen');
});
test('la etapa: sin condición solo vale la primera; con fecha y tarea hacen falta las dos; una tarea que no está no cuenta', () => {
  const cual = (...l) => (R.etapaActual(l, [t('A', '', { estado: 'Hecha' })], '2030-02-04') || {}).etapa;
  assert.equal(cual(etapa('1', {}), etapa('2', {})), '1');
  assert.equal(cual(etapa('1', {}), etapa('2', {}, { tarea: 'A', estado: 'En curso' })), '2');
  assert.equal(cual(etapa('1', {}), etapa('2', {}, { tarea: 'A', estado: 'Hecha', desde: '2030-02-05' })), '1');
  assert.equal(cual(etapa('1', {}), etapa('2', {}, { tarea: 'Z', estado: 'Hecha' })), '1');
});
test('semana sin bloques: propone los objetivos exactos y nunca más de lo que cabe', () => {
  const s = semana();
  assert.deepEqual([total(s, 'Temario'), total(s, 'Práctica'), total(s, 'Test')], [360, 300, 180]);
  s.dias.forEach((d) => assert.ok(d.propuesta.reduce((a, p) => a + p.minutos, 0) <= d.cabe));
});
test('lo hecho y los bloques del calendario se descuentan; en un día con bloques no propone', () => {
  const s = semana({
    sesiones: [{ fecha: '2030-02-04', frente: 'Temario', minutos: 60 }, { fecha: '2030-02-03', frente: 'Temario', minutos: 500 }, { fecha: '2030-02-04', frente: 'Trabajo', minutos: 90 }],
    eventos: [ev('2030-02-07', 'Estudio: Temario', '18:00', '20:00')],
  }, '2030-02-05');
  assert.deepEqual(s.bolsas[0], { nombre: 'Temario', objetivo: 360, hecho: 60, previsto: 120, falta: 180 });
  assert.deepEqual(s.dias[0].propuesta, []);
  assert.deepEqual(s.dias[3].propuesta, []);
  assert.equal(total(s, 'Temario'), 180);
});
test('un bloque ya pasado no cuenta como previsto: si no se apuntó, sigue faltando', () => {
  const s = semana({ eventos: [ev('2030-02-04', 'Estudio: Temario', '18:00', '20:00')] }, '2030-02-05');
  assert.equal(s.bolsas[0].previsto, 0);
  assert.equal(s.bolsas[0].falta, 360);
});
test('la tarea propuesta es la abierta que antes vence y ya ha empezado', () => {
  const s = semana({ tareas: [t('B', '2030-03-01'), t('A', '2030-02-15'), t('futura', '2030-02-12', { empieza: '2030-02-11' }), t('hecha', '2030-02-05', { estado: 'Hecha' })] });
  assert.equal(s.dias[0].propuesta[0].tarea, 'A');
});
test('un día con datos que faltan no recibe propuesta, y lo no clasificado se avisa', () => {
  const s = semana({ horario: con('Lunes', { tope: '' }), eventos: [ev('2030-02-09', 'Estudio: lectura 1 h')] });
  assert.deepEqual(s.dias[0].propuesta, []);
  assert.deepEqual(s.sinBolsa, ['lectura']);
});
test('antes de la primera etapa no hay objetivos ni propuestas, pero sí lo previsto', () => {
  const etapas = [etapa('Base', { 'Temario': 6 }, { desde: '2030-02-11' })];
  const antes = semana({ etapas, eventos: [ev('2030-02-09', 'Estudio: Temario 2 h')] });
  assert.equal(antes.etapa, null);
  assert.ok(antes.dias.every((d) => d.propuesta.length === 0));
  assert.deepEqual(antes.bolsas, [{ nombre: 'Temario', objetivo: 0, hecho: 0, previsto: 120, falta: 0 }]);
  assert.equal(semana({ etapas }, '2030-02-11').etapa, 'Base');
});
test('con frentes de cualquier nombre se cuentan y se dictan horas', () => {
  const frentes = [{ frente: 'Piano', bolsa: 'Música', palabras: ['escalas'] }];
  const s = semana({ frentes, etapas: [etapa('Única', { 'Música': 3 })], sesiones: [{ fecha: '2030-02-04', frente: 'Piano', minutos: 60 }], eventos: [ev('2030-02-05', 'Estudio: escalas', '18:00', '19:00')] });
  assert.deepEqual(s.bolsas, [{ nombre: 'Música', objetivo: 180, hecho: 60, previsto: 60, falta: 60 }]);
  assert.equal(voz({ accion: 'horas', frente: 'Piano', minutos: 30 }, '', { frentes }).frente, 'Piano');
  assert.match(voz({ accion: 'horas', frente: '', minutos: 30 }, '', { frentes }).mensaje, /una hora de Piano/);
});
test('no propone en festivo ni en huecos de menos de una hora', () => {
  assert.deepEqual(semana({ festivos: [{ fecha: '2030-02-04', nombre: 'Fiesta' }] }).dias[0].propuesta, []);
  const s = semana({ eventos: [ev('2030-02-04', 'LABORABLE', '10:00', '19:20')] });
  assert.equal(s.dias[0].cabe, 40);
  assert.deepEqual(s.dias[0].propuesta, []);
});

test('de hoy solo cuenta lo que queda, y lo ya apuntado se descuenta de las horas de estudio', () => {
  const hoy = (min, extra) => plano(R.semana(datos(extra), '2030-02-04', min)).dias[0];
  assert.equal(hoy(600).propuesta[0].minutos, 120);
  assert.deepEqual([hoy(R.aMinutos('19:30')).huecos, hoy(R.aMinutos('19:30')).propuesta[0].minutos], [[['19:30', '21:00']], 90]);
  assert.deepEqual(hoy(R.aMinutos('20:30')).propuesta, []);
  assert.deepEqual(hoy(R.aMinutos('23:00')).propuesta, []);
  assert.equal(hoy(1000, { sesiones: [{ fecha: '2030-02-04', frente: 'Temario', minutos: 60 }] }).propuesta[0].minutos, 60);
});
test('cada día explica de dónde sale su hueco o por qué no se propone nada', () => {
  const s = semana({ eventos: [ev('2030-02-04', 'Cita', '18:00', '19:00'), ev('2030-02-05', 'Estudio: Temario', '18:00', '19:00')], horario: con('Miércoles', { tope: '' }), festivos: [{ fecha: '2030-02-07', nombre: 'Fiesta' }] });
  const [l, m, x, j, v, sab] = s.dias.map(R.porQue);
  assert.equal(l, 'Sales a las 16:00, tardas 1 h en llegar a casa y paras a las 21:00. Quitando las citas, queda libre de 17:00 a 18:00 y de 19:00 a 21:00, y tu Horario pone 2 h de estudio.');
  [[m, /Ya tiene estudio/], [x, /Falta la hora tope/], [j, /festivo/], [v, /0 horas/], [sab, /Día sin trabajo: tu Horario pone 5 h/]].forEach(([texto, patron]) => assert.match(texto, patron));
  const lleno = semana({ etapas: [etapa('Única', { 'Temario': 0.5 })] });
  assert.match(R.porQue(lleno.dias[0]), /No falta una hora de nada/);
  assert.match(R.porQue(plano(R.semana(datos(), '2030-02-04', 1230)).dias[0]), /Queda menos de una hora/);
});
test('voz: un día de la semana que ya pasó es el próximo, salvo que la frase hable del pasado', () => {
  const sabado = '2030-02-02', proximo = '2030-02-09';   // hoy es lunes 4
  const dia = (x, frase) => { const r = R.corregirDias(dicho(x), frase, HOY_VOZ); return [r.busca_fecha, r.fecha]; };
  assert.deepEqual(dia({ accion: 'borrar', busca_fecha: sabado }, 'Borra la cena del sábado'), [proximo, '']);
  assert.deepEqual(dia({ accion: 'cambiar', busca_fecha: '2030-02-03', fecha: '2030-01-28' }, 'Pasa el gimnasio del domingo al lunes'), ['2030-02-10', HOY_VOZ]);
  assert.deepEqual(dia({ accion: 'crear', fecha: sabado }, 'Pasado mañana no, mejor el sábado'), ['', proximo]);
  for (const f of ['Borra la cena del sábado pasado', 'Borra la cena de ayer sábado', 'Borra la cena del día 2']) assert.deepEqual(dia({ accion: 'borrar', busca_fecha: sabado }, f), [sabado, ''], f);
  for (const accion of ['horas', 'tarea']) assert.deepEqual(dia({ accion, fecha: sabado }, 'El sábado estudié una hora'), ['', sabado]);
  assert.deepEqual(dia({ accion: 'borrar', busca_fecha: proximo }, 'Borra la cena del sábado'), [proximo, '']);
  assert.equal(voz({ accion: 'borrar', busca: 'cena', busca_fecha: sabado }, 'borra la cena del sábado').evento.id, 'c1');
});
test('voz: la regla de los días arregla los tres fallos medidos y no estropea ninguna respuesta correcta', async () => {
  const { CONFIRMAR, FRASES, HOY_CONFIRMAR, NUEVAS, HOY } = await import('./voz/frases.js');
  for (const [frases, hoy] of [[[...FRASES, ...NUEVAS], HOY], [CONFIRMAR, HOY_CONFIRMAR]]) {
    for (const { frase, espera } of frases) { const e = dicho(espera); assert.deepEqual(R.corregirDias(e, frase, hoy), e, frase); }
  }
  const medidos = [['Mueve el estudio del temario del domingo al lunes a las siete de la tarde', '2026-12-20', '2026-12-21', '2026-12-27', '2026-12-28'],
    ['Borra la cena del sábado', '2026-12-19', '', '2026-12-26', ''], ['El taller del martes mejor a las cinco', '2026-12-22', '', '2026-12-29', '']];
  for (const [frase, busca_fecha, fecha, a, b] of medidos) { const r = R.corregirDias(dicho({ accion: 'cambiar', busca_fecha, fecha }), frase, HOY); assert.deepEqual([r.busca_fecha, r.fecha], [a, b], frase); }
});
test('una respuesta grabada se mueve al mismo día de otra semana, y lo vacío sigue vacío', () => {
  assert.deepEqual(R.moverRespuesta({ fecha: '2027-01-14', fecha_fin: '', busca_fecha: 'ayer', titulo: 'x' }, '2027-01-11', '2030-02-04'), { fecha: '2030-02-07', fecha_fin: '', busca_fecha: 'ayer', titulo: 'x' });
});

// ---------- Choques y días libres ----------
const choca = (e, eventos = [], festivos = []) => R.choques({ id: 'n', titulo: 'x', fecha: '2030-02-04', fechaFin: '2030-02-04', todoElDia: false, ...e }, HORARIO, eventos.map((x, i) => ({ id: 'v' + i, fechaFin: x.fecha, ...x })), festivos);
test('choques: con el turno, con citas y con estudio; tocarse no es chocar', () => {
  assert.deepEqual(choca({ inicio: '15:00', fin: '17:00' }), ['tu turno (8:00 – 16:00)']);
  assert.deepEqual(choca({ inicio: '16:00', fin: '17:00' }), []);
  const dos = [ev('2030-02-04', 'Cita', '18:00', '19:00'), ev('2030-02-04', 'Estudio: Temario', '18:30', '20:00'), ev('2030-02-04', 'Nota', '18:00', '19:00', { libre: true })];
  assert.deepEqual(choca({ inicio: '18:15', fin: '18:45' }, dos), ['«Cita» (18:00 – 19:00)', '«Estudio: Temario» (18:30 – 20:00)']);
});
test('choques: no consigo mismo, ni de todo el día, ni un turno especial con el turno normal', () => {
  assert.deepEqual(choca({ id: 'v0', inicio: '18:00', fin: '19:00' }, [ev('2030-02-04', 'x', '18:00', '19:00')]), []);
  assert.deepEqual(choca({ todoElDia: true, inicio: null, fin: null }), []);
  assert.deepEqual(choca({ titulo: 'LABORABLE', inicio: '10:00', fin: '14:00' }), []);
});
test('choques: pasada la medianoche mira también el día siguiente', () => {
  assert.deepEqual(choca({ inicio: '23:00', fin: '01:00', fechaFin: '2030-02-05' }, [ev('2030-02-05', 'Tren', '00:30', '02:00')]), ['«Tren» (00:30 – 2:00)'.replace('00:30', '0:30')]);
});
test('un evento que cruza la medianoche cuenta en cada día con sus horas', () => {
  const noche = ev('2030-02-04', 'Turno de noche', '20:00', '01:30', { fechaFin: '2030-02-05' });
  assert.deepEqual(R.partir(noche).map((e) => [e.fecha, e.inicio, e.fin]), [['2030-02-04', '20:00', '24:00'], ['2030-02-05', '00:00', '01:30']]);
  assert.equal(R.partir({ ...noche, fin: '00:00' }).length, 1);
  assert.deepEqual(dia('2030-02-04', [noche]).huecos, [['17:00', '20:00']]);
});
test('«Vacaciones» o «Festivo» de todo el día: no se trabaja; con hora o con otro nombre, sí', () => {
  const vac = ev('2030-02-04', 'Vacaciones', null, null, { fechaFin: '2030-02-08' });
  assert.deepEqual([dia('2030-02-06', [vac]).trabajo, dia('2030-02-06', [vac]).descanso], [[], true]);
  assert.equal(dia('2030-02-06', [ev('2030-02-06', 'Festivo local')]).trabajo.length, 0);
  assert.equal(dia('2030-02-06', [ev('2030-02-06', 'Vacaciones', '18:00', '19:00')]).trabajo.length, 1);
  assert.equal(dia('2030-02-06', [ev('2030-02-06', 'Mirar vacaciones')]).trabajo.length, 1);
  assert.deepEqual(dia('2030-02-06', [vac, ev('2030-02-06', 'LABORABLE', '10:00', '14:00')]).trabajo, [['10:00', '14:00']]);
});

// ---------- Voz: del dato del modelo a la propuesta. Hoy es lunes 4 de febrero de 2030 ----------
const HOY_VOZ = '2030-02-04';
const dicho = (x) => ({ accion: 'nada', titulo: '', busca: '', busca_fecha: '', fecha: '', fecha_fin: '', inicio: '', fin: '', minutos: 0, mueve_minutos: 0, todo_el_dia: false, frente: '', ...x });
const AGENDA = [
  { id: 'g1', fecha: '2030-02-05', titulo: 'Gimnasio', inicio: '19:00', fin: '20:30' }, { id: 'g2', fecha: '2030-02-07', titulo: 'Gimnasio', inicio: '19:00', fin: '20:30' },
  { id: 'c1', fecha: '2030-02-09', titulo: 'Cena de cumpleaños', inicio: '21:00', fin: '23:30' }, { id: 't1', fecha: '2030-02-09', titulo: 'LABORABLE', inicio: '10:00', fin: '14:00' },
  { id: 'v1', fecha: '2030-02-11', titulo: 'Feria', fechaFin: '2030-02-13', todoElDia: true, inicio: null, fin: null }, { id: 'p1', fecha: '2030-01-20', titulo: 'Dentista', inicio: '10:00', fin: '11:00' },
].map((e) => ({ fechaFin: e.fecha, todoElDia: false, libre: false, serie: false, fijo: '', ...e }));
const voz = (x, frase = 'por la tarde', extra = {}) => plano(R.propuestaDeVoz(dicho(x), frase, { horario: HORARIO, frentes: FRENTES, eventos: AGENDA, festivos: [], tareas: [], ...extra }, HOY_VOZ));

test('voz, crear: completa, sin inventar lo que falta y avisando de lo que supone', () => {
  const v = voz({ accion: 'crear', titulo: 'Dentista', fecha: '2030-02-07', inicio: '19:00' }, 'dentista el jueves a las siete');
  assert.deepEqual([v.antes, v.evento.fin, v.dudas.length], [null, '20:00', 2]);
  assert.match(v.dudas[0], /19:00/);
  assert.deepEqual(voz({ accion: 'crear', titulo: 'Dentista', fecha: '2030-02-07', inicio: '19:00', minutos: 30 }, 'a las 7 de la tarde media hora').dudas, []);
  const falta = voz({ accion: 'crear', titulo: 'Dentista' }, 'dentista');
  assert.deepEqual([falta.evento.fecha, falta.evento.inicio, falta.evento.fin, falta.dudas.length], ['', '', '', 2]);
});
test('voz, crear: datos imposibles del modelo se tratan como no dichos', () => {
  const v = voz({ accion: 'crear', titulo: 'x', fecha: '2030-02-31', inicio: '25:00', fin: '24:00' });
  assert.deepEqual([v.evento.fecha, v.evento.inicio, v.evento.fin], ['', '', '']);
});
test('voz, crear: varios días y pasada la medianoche', () => {
  assert.equal(voz({ accion: 'crear', titulo: 'Vacaciones', fecha: '2030-02-18', fecha_fin: '2030-02-22', todo_el_dia: true }).evento.fechaFin, '2030-02-22');
  assert.equal(voz({ accion: 'crear', titulo: 'Fiesta', fecha: '2030-02-08', inicio: '23:00', fin: '02:00' }).evento.fechaFin, '2030-02-09');
});
test('voz: sabe si se ha dicho la parte del día', () => {
  for (const f of ['a las siete', 'mañana a las 7', 'a las 8 y media']) assert.equal(R.horaDudosa(f), true, f);
  for (const f of ['a las siete de la tarde', 'a las 8 de la mañana', 'a las 19:30', 'a las 20', 'por la noche a las diez', 'al mediodía', 'a las veintiuna']) assert.equal(R.horaDudosa(f), false, f);
});
test('voz, turno: completa con el horario normal, y cambia el especial si ya lo hay', () => {
  const v = voz({ accion: 'turno', fecha: '2030-02-05', fin: '20:00' });
  assert.deepEqual([v.antes, v.turno, v.evento.titulo, v.evento.inicio, v.evento.fin], [null, true, 'LABORABLE', '08:00', '20:00']);
  const e = voz({ accion: 'turno', fecha: '2030-02-09', fin: '15:00' });
  assert.deepEqual([e.antes.id, e.evento.inicio, e.evento.fin], ['t1', '10:00', '15:00']);
  assert.match(voz({ accion: 'turno', fecha: '2030-02-10', fin: '15:00' }).dudas[0], /falta una hora/);
  assert.equal(voz({ accion: 'turno', fin: '15:00' }).tipo, 'nada');
});
test('voz, cambiar: día nuevo con la misma hora, hora nueva con la misma duración, retrasar y alargar', () => {
  const g = { accion: 'cambiar', busca: 'gimnasio', busca_fecha: '2030-02-05' };
  const horas = (x) => { const v = voz({ ...g, ...x }); assert.equal(v.antes.id, 'g1'); return [v.evento.fecha, v.evento.inicio, v.evento.fin]; };
  assert.deepEqual(horas({ fecha: '2030-02-08' }), ['2030-02-08', '19:00', '20:30']);
  assert.deepEqual(horas({ inicio: '18:00' }), ['2030-02-05', '18:00', '19:30']);
  assert.deepEqual(horas({ mueve_minutos: 30 }), ['2030-02-05', '19:30', '21:00']);
  assert.deepEqual(horas({ minutos: 60 }), ['2030-02-05', '19:00', '20:00']);
  assert.deepEqual(horas({ fin: '21:00' }), ['2030-02-05', '19:00', '21:00']);
  assert.match(voz(g).dudas[0], /qué quieres cambiar/);
  assert.equal(voz({ accion: 'cambiar', busca: 'feria', fecha: '2030-02-18' }).evento.fechaFin, '2030-02-20');
});
test('voz: con varios parecidos pregunta; con ninguno lo dice; el pasado no cuenta salvo que se nombre el día', () => {
  const v = voz({ accion: 'borrar', busca: 'gimnasio' });
  assert.deepEqual([v.tipo, v.opciones.map((o) => o.propuesta.evento.id)], ['elegir', ['g1', 'g2']]);
  assert.match(v.opciones[0].texto, /Gimnasio, martes 5 feb, 19:00/);
  assert.match(voz({ accion: 'borrar', busca: 'dentista' }).mensaje, /No encuentro «dentista»/);
  assert.equal(voz({ accion: 'borrar', busca: 'dentista', busca_fecha: '2030-01-20' }).evento.id, 'p1');
  assert.match(voz({ accion: 'borrar', busca: 'gimnasio', busca_fecha: '2030-02-06' }).mensaje, /miércoles 6 feb/);
  assert.equal(voz({ accion: 'borrar', busca: '' }).tipo, 'nada');
});
test('voz: busca sin tildes, por varias palabras y entiende «el turno»', () => {
  assert.equal(voz({ accion: 'borrar', busca: 'Cena cumpleanos' }).evento.id, 'c1');
  assert.equal(voz({ accion: 'borrar', busca: 'turno', busca_fecha: '2030-02-09' }).evento.id, 't1');
  assert.equal(voz({ accion: 'borrar', busca: 'cena de empresa' }).tipo, 'nada');
  assert.equal(voz({ accion: 'borrar', busca: 'el de la' }).tipo, 'nada');
});
test('voz, horas: hoy por defecto; sin frente, sin tiempo o en el futuro no propone nada', () => {
  assert.deepEqual(voz({ accion: 'horas', frente: 'Temario', minutos: 60 }), { tipo: 'horas', frente: 'Temario', minutos: 60, fecha: HOY_VOZ });
  for (const mal of [{ frente: '' }, { frente: 'Otro' }, { minutos: 0 }, { minutos: 2000 }, { fecha: '2030-02-06' }]) assert.equal(voz({ accion: 'horas', frente: 'Temario', minutos: 60, ...mal }).tipo, 'nada');
});
test('voz, tarea: solo las pendientes, y si hay varias pregunta', () => {
  const tareas = [t('Enviar la matrícula', '2030-02-10'), t('Pagar la matrícula', '2030-02-08'), t('Repasar', '2030-02-10', { estado: 'Hecha' })];
  assert.equal(voz({ accion: 'tarea', busca: 'enviar matricula' }, '', { tareas }).tarea.id, 'Enviar la matrícula');
  assert.deepEqual(voz({ accion: 'tarea', busca: 'matrícula' }, '', { tareas }).opciones.map((o) => o.texto), ['Pagar la matrícula', 'Enviar la matrícula']);
  assert.equal(voz({ accion: 'tarea', busca: 'repasar' }, '', { tareas }).tipo, 'nada');
});

// ---------- El día por tramos y el mes ----------
const tramo = (tipo, a, b) => ({ tipo, a, b, de: R.aMinutos(a), hasta: R.aMinutos(b) });
test('ahora: dentro de algo, antes de lo siguiente o sin nada más', () => {
  const dia1 = [tramo('trabajo', '08:00', '16:00'), tramo('cita', '12:00', '13:00'), tramo('estudio', '18:00', '19:00')];
  const en = (h) => { const x = R.ahora(dia1, R.aMinutos(h)); return [x.tipo, x.tramo && x.tramo.tipo, x.minutos]; };
  assert.deepEqual(en('07:30'), ['antes', 'trabajo', 30]);
  assert.deepEqual(en('08:00'), ['dentro', 'trabajo', 480]);
  assert.deepEqual(en('12:15'), ['dentro', 'cita', 45]);
  assert.deepEqual(en('16:00'), ['antes', 'estudio', 120]);
  assert.deepEqual(en('19:00'), ['nada', null, 0]);
  assert.deepEqual(plano(R.ahora([], 600)), { tipo: 'nada', tramo: null, minutos: 0, despues: null });
});
test('la línea del día mezcla trabajo, citas y estudio con los ratos libres, sin pisarse', () => {
  const l = R.lineaDelDia(dia('2030-02-04', [ev('2030-02-04', 'Cita', '18:00', '19:00', { fechaFin: '2030-02-04' }), ev('2030-02-04', 'Estudio: Temario', '19:00', '20:00')]));
  assert.deepEqual(plano(l.map((x) => [x.tipo, x.a, x.b])).slice(0, 4), [['trabajo', '08:00', '16:00'], ['libre', '17:00', '18:00'], ['cita', '18:00', '19:00'], ['estudio', '19:00', '20:00']]);
});
test('el mes empieza en lunes y ocupa las semanas justas', () => {
  assert.deepEqual(plano(R.rejillaDelMes('2026-12-23')), { lunes: '2026-11-30', semanas: 5 });
  assert.deepEqual(plano(R.rejillaDelMes('2027-02-10')), { lunes: '2027-02-01', semanas: 4 });
  assert.deepEqual(plano(R.rejillaDelMes('2027-08-31')), { lunes: '2027-07-26', semanas: 6 });
});
test('cambiar de mes no se sale del mes y cruza el año', () => {
  assert.equal(R.sumarMeses('2027-01-31', 1), '2027-02-28');
  assert.equal(R.sumarMeses('2026-12-15', 1), '2027-01-15');
  assert.equal(R.sumarMeses('2027-01-15', -1), '2026-12-15');
});
test('duraciones largas', () => {
  assert.deepEqual([80, 45, 120, 0].map(R.duracionLarga), ['1 h 20 min', '45 min', '2 h', '0 min']);
});
