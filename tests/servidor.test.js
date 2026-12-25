import test from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './google.js';
import { hoyEnMadrid, limpiarClave, sumarDias } from '../reglas.js';

const HOY = hoyEnMadrid();
const ID = 'S-prueba-0001';
const leer = (m) => m.pedir('leer', { desde: m.d.desde, hasta: m.d.hasta });
const foto = (m) => JSON.stringify(Object.values(m.pestanas).map((p) => p.filas));

test('lo que sale del servidor es lo que hay en la hoja y en el calendario', () => {
  const m = montar(HOY);
  const r = leer(m);
  assert.equal(r.ok, true);
  for (const k of ['tareas', 'hitos', 'frentes', 'etapas', 'horario', 'sesiones', 'festivos', 'avisos']) assert.deepEqual(r[k], m.d[k], k);
  const orden = (l) => [...l].sort((a, b) => (a.id + a.fecha).localeCompare(b.id + b.fecha));
  assert.deepEqual(orden(r.eventos), orden(m.d.eventos));
});
test('sin clave, con otra o tras renovarla no lee ni escribe; la clave no se guarda', () => {
  const m = montar(HOY);
  const antes = foto(m);
  assert.equal(m.crudo('{"accion":"leer"}').error, 'clave');
  for (const t of ['', 'corta', 'x'.repeat(64), 5, null]) {
    for (const a of ['leer', 'estado', 'sesion']) assert.deepEqual(m.pedir(a, { id: 'X05', estado: 'Hecha', antes: 'En curso' }, t), { ok: false, error: 'clave' });
  }
  assert.equal(foto(m), antes);
  assert.ok(!JSON.stringify(m.props).includes(m.clave));
  m.ctx.crearClave();
  assert.equal(leer(m).error, 'clave');
});
test('la clave que crea el servidor tiene la forma que espera la app', () => {
  const m = montar(HOY);
  assert.equal(limpiarClave(m.clave), m.clave);
});
test('peticiones raras: error de entrada y sin romperse', () => {
  const m = montar(HOY);
  assert.equal(m.crudo('no es json').error, 'entrada');
  assert.equal(m.crudo('null').error, 'clave');
  for (const a of ['borrar', 'constructor', '__proto__', undefined]) assert.equal(m.pedir(a).error, 'entrada');
  for (const [desde, hasta] of [['ayer', HOY], [HOY, '2030-02-31'], [HOY, sumarDias(HOY, -1)], [HOY, sumarDias(HOY, 400)]]) assert.equal(m.pedir('eventos', { desde, hasta }).error, 'rechazado');
  assert.equal(m.errores.length, 0);
});
test('una invitación rechazada no sale; una con invitados sale, pero no se puede cambiar', () => {
  const m = montar(HOY, (d) => {
    const base = { titulo: 'x', lugar: '', todoElDia: false, libre: false, fecha: HOY, fechaFin: HOY, inicio: '10:00', fin: '11:00' };
    d.eventos = [{ ...base, id: 'rechazada', asistentes: [{ self: true, responseStatus: 'declined' }, { email: 'a@example.com' }] },
      { ...base, id: 'aceptada', asistentes: [{ self: true, responseStatus: 'accepted' }, { email: 'a@example.com' }] }, { ...base, id: 'solo-yo', asistentes: [{ self: true }] }];
  });
  assert.deepEqual(m.pedir('eventos', { desde: HOY, hasta: HOY }).eventos.map((e) => [e.id, e.fijo]), [['aceptada', 'Tiene invitados.'], ['solo-yo', '']]);
});
test('lo que no se entiende de la hoja se avisa, no se adivina', () => {
  const m = montar(HOY, (d) => { d.tareas[4].limiteCrudo = 'pronto'; d.tareas[5].estado = 'Casi'; d.tareas[7].id = 'X07'; });
  const r = leer(m);
  assert.equal(r.tareas[4].limite, null);
  assert.equal(r.avisos.length, 3);
});
test('etapas y frentes: una bolsa que no existe, una tarea que no está o una etapa sin principio se avisan', () => {
  const m = montar(HOY, (d) => { d.frentes[0].bolsa = 'Temaro'; d.etapas[1].tarea = 'X99'; Object.assign(d.etapas[2], { tarea: '', estado: '' }); });
  const r = leer(m);
  assert.deepEqual(r.avisos.map((a) => a.match(/X99|Temaro|no dice cuándo/)[0]), ['X99', 'no dice cuándo', 'Temaro']);
});
test('si a la hoja le falta la pestaña o las columnas nuevas, dice qué hacer y no inventa', () => {
  const m = montar(HOY);
  m.pestanas.Horas.filas[0].splice(5, 1);
  assert.match(leer(m).mensaje, /«Desde el día». Ejecuta prepararHoja/);
  const n = montar(HOY);
  delete n.pestanas.Frentes;
  assert.match(leer(n).mensaje, /falta la pestaña «Frentes»/);
});
test('el Google simulado devuelve la misma hora en cualquier zona horaria', () => {
  const m = montar(HOY);
  const r = m.pedir('crear_evento', NUEVO).evento;
  assert.deepEqual([r.inicio, r.fin], ['19:00', '20:00']);
  assert.match(uno(m, NUEVO.id).start.dateTime, /Z$/);
});
test('marcar una tarea cambia solo esa celda, y se puede deshacer y repetir', () => {
  const m = montar(HOY);
  const antes = foto(m);
  const p = { id: 'X05', estado: 'Hecha', antes: 'En curso' };
  assert.deepEqual(m.pedir('estado', p), { ok: true, id: 'X05', estado: 'Hecha' });
  assert.equal(m.pestanas.Tareas.filas[5][8], 'Hecha');
  assert.equal(m.pedir('estado', p).ok, true);
  m.pedir('estado', { id: 'X05', estado: 'En curso', antes: 'Hecha' });
  assert.equal(foto(m), antes);
  assert.equal(m.cerrojo.abierto, 0);
});
test('el servidor lee cada estado como está en la hoja, sin avisos, y avisa de los que no conoce', () => {
  const leer = (estado) => montar(HOY, (d) => { d.tareas[4].estado = estado; }).pedir('leer', { desde: HOY, hasta: HOY });
  for (const estado of ['Pendiente', 'En curso', 'Hecha', 'Aplazada', 'Descartada']) {
    const v = leer(estado);
    assert.deepEqual([v.tareas[4].estado, v.avisos], [estado, []], estado);
  }
  assert.match(leer('Cancelada').avisos.join(), /no reconocido/);
});
test('marcar: no pisa un cambio hecho en la hoja ni escribe si el ID no está o se repite', () => {
  const m = montar(HOY, (d) => { d.tareas[7].id = 'X07'; });
  const antes = foto(m);
  assert.match(m.pedir('estado', { id: 'X05', estado: 'Hecha', antes: 'Pendiente' }).mensaje, /En curso/);
  for (const id of ['X99', 'ID', '', 'X07', 3]) assert.equal(m.pedir('estado', { id, estado: 'Hecha', antes: 'Pendiente' }).error, 'rechazado');
  assert.equal(m.pedir('estado', { id: 'X06', estado: '=1+1', antes: 'Pendiente' }).error, 'rechazado');
  assert.equal(foto(m), antes);
});
test('apuntar horas: una fila, sin duplicar si se repite, y se borra', () => {
  const m = montar(HOY);
  const antes = foto(m);
  const p = { id: ID, fecha: HOY, frente: 'Test', minutos: 30 };
  m.pedir('sesion', p); m.pedir('sesion', p);
  assert.equal(m.pestanas.Sesiones.filas.length, 3);
  assert.deepEqual(leer(m).sesiones[1], { id: ID, fecha: HOY, frente: 'Test', minutos: 30, tarea: '' });
  assert.equal(m.pedir('borrar_sesion', { id: ID }).ok, true);
  assert.equal(m.pedir('borrar_sesion', { id: ID }).ok, true);
  assert.equal(foto(m), antes);
});
test('apuntar horas: datos que no valen no llegan a la hoja', () => {
  const m = montar(HOY);
  const antes = foto(m);
  const bien = { id: ID, fecha: HOY, frente: 'Test', minutos: 30 };
  for (const mal of [{ id: 'X05' }, { id: '=A1' }, { minutos: 0 }, { minutos: 9999 }, { minutos: '30' }, { frente: 'Otro' }, { fecha: sumarDias(HOY, 1) }, { fecha: '2020-01-01' }, { fecha: null }]) {
    assert.equal(m.pedir('sesion', { ...bien, ...mal }).error, 'rechazado', JSON.stringify(mal));
  }
  assert.equal(foto(m), antes);
});
test('el registro de prueba solo enseña recuentos, y no hay errores internos', () => {
  const m = montar(HOY);
  m.ctx.probarLectura();
  assert.match(m.registro[0], /^24 tareas, 7 hitos, 7 frentes, 3 etapas, 7 días de horario/);
  assert.ok(!m.registro.join().includes('Repasar'));
  assert.equal(m.errores.length, 0);
});

// ---------- Editar el calendario ----------
const NUEVO = { id: 'r' + '0123456789abcdefghijklmnop'.slice(0, 25), titulo: 'Dentista de prueba', fecha: sumarDias(HOY, 3), fechaFin: sumarDias(HOY, 3), inicio: '19:00', fin: '20:00', todoElDia: false };
const vista = ({ id, titulo, fecha, fechaFin, inicio, fin }) => ({ id, titulo, fecha, fechaFin, inicio, fin });
// Todo menos el número de versión, que Google sube en cada cambio. Los campos, siempre en el mismo orden.
const calendario = (m) => JSON.stringify(m.cal.todos.primary.map((e) => Object.entries({ ...e, sequence: 0, etag: 0 }).sort(([x], [y]) => x.localeCompare(y))));
const uno = (m, id) => m.cal.todos.primary.find((e) => e.id === id);

test('crear: un evento, sin duplicar si se repite, y se puede deshacer', () => {
  const m = montar(HOY);
  const n = m.cal.todos.primary.length;
  const r = m.pedir('crear_evento', NUEVO);
  assert.deepEqual(vista(r.evento), vista(NUEVO));
  assert.equal(m.pedir('crear_evento', NUEVO).ok, true);
  assert.equal(m.cal.todos.primary.length, n + 1);
  assert.equal(m.pedir('borrar_evento', { id: NUEVO.id, antes: vista(NUEVO) }).ok, true);
  assert.ok(!leer(m).eventos.some((e) => e.id === NUEVO.id));
});
test('crear: de todo el día, de varios días y pasada la medianoche', () => {
  const m = montar(HOY);
  const fin = sumarDias(NUEVO.fecha, 4);
  const dias = m.pedir('crear_evento', { ...NUEVO, titulo: 'Vacaciones', todoElDia: true, fechaFin: fin, inicio: null, fin: null }).evento;
  assert.deepEqual([dias.todoElDia, dias.fecha, dias.fechaFin, dias.inicio, dias.libre], [true, NUEVO.fecha, fin, null, true]);
  assert.equal(uno(m, NUEVO.id).end.date, sumarDias(fin, 1));
  const noche = m.pedir('crear_evento', { ...NUEVO, id: NUEVO.id + 'x', inicio: '22:30', fin: '01:00', fechaFin: sumarDias(NUEVO.fecha, 1) });
  assert.equal(noche.error, 'rechazado');   // la «x» no vale en un ID de Google
  assert.equal(m.pedir('crear_evento', { ...NUEVO, id: NUEVO.id + 'v', inicio: '22:30', fin: '01:00', fechaFin: sumarDias(NUEVO.fecha, 1) }).evento.fin, '01:00');
});
test('mover: cambia día y hora, conserva lo demás y no toca otros días de la serie', () => {
  const m = montar(HOY);
  const e = leer(m).eventos.find((x) => x.serie);
  const otros = () => JSON.stringify(m.cal.todos.primary.filter((x) => x.id !== e.id));
  const antes = otros();
  const r = m.pedir('cambiar_evento', { ...vista(e), inicio: '20:00', fin: '21:15', todoElDia: false, antes: vista(e) });
  assert.deepEqual([r.evento.inicio, r.evento.fin, r.evento.lugar, r.evento.serie], ['20:00', '21:15', 'Polideportivo', true]);
  assert.equal(uno(m, e.id).description, 'nota de ' + e.id);
  assert.equal(otros(), antes);
});
test('pasar de hora a todo el día y volver', () => {
  const m = montar(HOY);
  const e = leer(m).eventos.find((x) => x.titulo === 'Revisión del coche');
  const r = m.pedir('cambiar_evento', { ...vista(e), todoElDia: true, inicio: null, fin: null, antes: vista(e) }).evento;
  assert.equal(r.todoElDia, true);
  assert.deepEqual(vista(m.pedir('cambiar_evento', { ...vista(e), todoElDia: false, antes: vista(r) }).evento), vista(e));
});
test('borrar y deshacer deja el evento igual, también un día suelto de una serie', () => {
  for (const cual of ['Revisión del coche', 'Piscina']) {
    const m = montar(HOY);
    const antes = calendario(m);
    const e = leer(m).eventos.find((x) => x.titulo === cual);
    m.pedir('borrar_evento', { id: e.id, antes: vista(e) });
    assert.equal(uno(m, e.id).status, 'cancelled');
    assert.equal(m.pedir('borrar_evento', { id: e.id, antes: vista(e) }).ok, true);
    assert.deepEqual(m.pedir('restaurar_evento', { id: e.id }).evento, e);
    assert.equal(calendario(m), antes);
  }
});
test('no cambia ni borra: con invitados, series enteras, cambiado en Google o que ya no está', () => {
  const m = montar(HOY);
  const ev = leer(m).eventos;
  const fijo = ev.find((x) => x.fijo), normal = ev.find((x) => x.titulo === 'Revisión del coche');
  m.cal.todos.primary.push({ ...uno(m, normal.id), id: 'serie-entera', recurrence: ['RRULE:FREQ=DAILY'] });
  const antes = calendario(m);
  const intentos = [[fijo, vista(fijo), /invitados/], [{ ...normal, id: 'serie-entera' }, vista(normal), /Google no deja/],
    [normal, { ...vista(normal), inicio: '09:00' }, /ha cambiado/], [normal, undefined, /ha cambiado/], [{ ...normal, id: 'no-existe' }, vista(normal), /ya no está/]];
  for (const [e, visto, texto] of intentos) assert.match(m.pedir('cambiar_evento', { ...vista(e), todoElDia: false, inicio: '08:00', fin: '09:00', fechaFin: e.fecha, antes: visto }).mensaje, texto);
  for (const [e, visto, texto] of intentos.slice(0, 4)) assert.match(m.pedir('borrar_evento', { id: e.id, antes: visto }).mensaje, texto);
  assert.equal(calendario(m), antes);
  assert.equal(m.pedir('restaurar_evento', { id: 'no-existe' }).error, 'rechazado');
});
test('datos que no valen no llegan al calendario', () => {
  const m = montar(HOY);
  const antes = calendario(m);
  for (const mal of [{ id: 'corto' }, { id: null }, { titulo: '  ' }, { titulo: 'x'.repeat(201) }, { fecha: '2030-02-31' }, { fechaFin: sumarDias(HOY, 2) }, { inicio: '25:00' }, { fin: null },
    { fin: '19:00' }, { fin: '18:00' }, { fecha: '2000-01-01', fechaFin: '2000-01-01' }, { fechaFin: sumarDias(HOY, 200), todoElDia: true }]) {
    assert.equal(m.pedir('crear_evento', { ...NUEVO, ...mal }).error, 'rechazado', JSON.stringify(mal));
  }
  assert.equal(calendario(m), antes);
  assert.equal(m.errores.length, 0);
});
test('sin la clave tampoco se toca el calendario', () => {
  const m = montar(HOY);
  const antes = calendario(m);
  for (const a of ['crear_evento', 'cambiar_evento', 'borrar_evento', 'restaurar_evento']) assert.equal(m.pedir(a, NUEVO, 'f'.repeat(64)).error, 'clave');
  assert.equal(calendario(m), antes);
});
test('la prueba que se ejecuta a mano pasa entera y no deja nada', () => {
  const m = montar(HOY);
  m.cal.Events.insert = ((insertar) => (r, cal) => {   // Google reparte la serie en días sueltos
    if (!r.recurrence) return insertar(r, cal);
    const { recurrence, ...base } = r;
    [0, 1].forEach((n) => {
      const mover = (x) => ({ ...x, dateTime: sumarDias(x.dateTime.slice(0, 10), n) + x.dateTime.slice(10) });
      insertar({ ...base, id: r.id + '_' + n, recurringEventId: r.id, start: mover(r.start), end: mover(r.end) }, cal);
    });
    return insertar({ ...r, status: 'maestra' }, cal);
  })(m.cal.Events.insert);
  const lista = m.cal.Events.list, quitar = m.cal.Events.remove;
  m.cal.Events.list = (c, o) => ({ items: lista(c, o).items.filter((e) => e.status !== 'maestra') });
  m.cal.Events.remove = (c, id) => { quitar(c, id); m.cal.todos.primary = m.cal.todos.primary.filter((e) => e.recurringEventId !== id); };
  m.ctx.probarEdicion();
  assert.equal(m.registro.filter((x) => x.startsWith('✅')).length, 10);
  assert.ok(!m.cal.todos.primary.some((e) => e.status !== 'cancelled' && /^Prueba/.test(e.summary)));
});

// ---------- Voz ----------
const AUDIO = { audio: Buffer.from('audio inventado').toString('base64'), mime: 'audio/mp4', frentes: ['Temario', 'Test'] };
const DATOS = { accion: 'crear', titulo: 'Dentista', busca: '', busca_fecha: '', fecha: '2030-02-07', fecha_fin: '', inicio: '19:00', fin: '', minutos: 0, mueve_minutos: 0, todo_el_dia: false, frente: '' };
const conVoz = (groq, claude) => {
  const m = montar(HOY);
  Object.assign(m.props, { GROQ_API_KEY: 'clave-groq', ANTHROPIC_API_KEY: ' clave-claude ' });
  m.red.contestar = (url) => (url.includes('groq') ? groq : claude);
  return m;
};
const OIDO = [200, { text: 'x', segments: [{ text: ' Dentista el jueves', no_speech_prob: 0.02 }, { text: ' Gracias por ver el vídeo.', no_speech_prob: 0.5 }] }];
const ENTENDIDO = [200, { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(DATOS) }] }];

test('dictar: del audio a los datos, sin guardar nada y sin mandar la agenda ni las tareas', () => {
  const m = conVoz(OIDO, ENTENDIDO);
  const antes = foto(m) + calendario(m);
  assert.deepEqual(m.pedir('dictar', AUDIO), { ok: true, texto: 'Dentista el jueves', datos: DATOS });
  assert.equal(foto(m) + calendario(m), antes);
  const [groq, claude] = m.red.pedidas;
  assert.equal(groq.headers.Authorization, 'Bearer clave-groq');
  assert.equal(claude.headers['x-api-key'], 'clave-claude');
  const p = JSON.parse(claude.payload);
  assert.equal(p.model, 'claude-haiku-5-5');
  for (const privado of ['Piscina', 'Revisión del coche', 'matrícula', 'Polideportivo']) assert.ok(!p.messages[0].content.includes(privado), privado);
  assert.deepEqual([...p.output_config.format.schema.properties.frente.enum], ['Temario', 'Test', '']);
});
test('dictar: la tabla de días lleva el nombre correcto, también en el cambio de hora y de año', () => {
  const m = montar(HOY);
  const tabla = m.ctx.tablaDias_('2026-12-22').split('\n');
  assert.equal(tabla.filter((x) => /\d{4}/.test(x)).length, 29);
  assert.equal(tabla[tabla.indexOf('HOY') + 1], 'martes 2026-12-22');
  assert.ok(tabla.indexOf('sábado 2026-12-19') < tabla.indexOf('HOY') && tabla.indexOf('sábado 2026-12-26') > tabla.indexOf('DÍAS QUE VIENEN'));
  assert.ok( tabla.includes('miércoles 2026-12-23 (mañana)') && tabla.includes('viernes 2027-01-01') && tabla.includes('lunes 2026-12-21 (ayer)'));
  assert.ok(m.ctx.tablaDias_('2027-03-27').includes('domingo 2027-03-28 (mañana)'));
});
test('dictar: silencio, claves que faltan o fallos de fuera se explican, sin enseñar detalles', () => {
  const mudo = [200, { text: 'Gracias', segments: [{ text: 'Gracias', no_speech_prob: 0.6 }] }];
  assert.match(conVoz(mudo, ENTENDIDO).pedir('dictar', AUDIO).mensaje, /No he oído nada/);
  assert.match(montar(HOY).pedir('dictar', AUDIO).mensaje, /Falta GROQ_API_KEY/);
  assert.match(conVoz([401, 'secreto'], ENTENDIDO).pedir('dictar', AUDIO).mensaje, /clave de Groq no es válida/);
  assert.match(conVoz(OIDO, [429, 'secreto']).pedir('dictar', AUDIO).mensaje, /esperar/);
  assert.match(conVoz(OIDO, [200, { stop_reason: 'refusal', content: [] }]).pedir('dictar', AUDIO).mensaje, /No he podido interpretar/);
  assert.match(conVoz(OIDO, [200, { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{' }] }]).pedir('dictar', AUDIO).mensaje, /No he podido interpretar/);
  const m = conVoz(OIDO, [500, 'secreto']);
  assert.ok(!JSON.stringify(m.pedir('dictar', AUDIO)).includes('secreto') && !m.errores.join().includes('secreto'));
});
test('dictar: sin clave, con audio que no vale o pasado el tope diario no se gasta nada', () => {
  const m = conVoz(OIDO, ENTENDIDO);
  assert.equal(m.pedir('dictar', AUDIO, 'f'.repeat(64)).error, 'clave');
  for (const mal of [{ mime: 'audio/x' }, { audio: '' }, { audio: 5 }, { audio: 'A'.repeat(3 * 1024 * 1024 + 1) }]) assert.equal(m.pedir('dictar', { ...AUDIO, ...mal }).error, 'rechazado');
  assert.equal(m.red.pedidas.length, 0);
  m.props.DICTADOS = HOY + ' 149';
  assert.equal(m.pedir('dictar', AUDIO).ok, true);
  assert.match(m.pedir('dictar', AUDIO).mensaje, /tope/);
  m.props.DICTADOS = sumarDias(HOY, -1) + ' 150';
  assert.equal(m.pedir('dictar', AUDIO).ok, true);
});
