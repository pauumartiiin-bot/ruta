/**
 * Codigo.gs: la puerta entre la app y tus datos. Va en el Apps Script de la hoja, junto a Preparar.gs.
 *
 * Aquí solo se lee y se escribe. Las reglas (vencimientos, huecos, horas) están en la app, en reglas.js.
 * Permisos (appsscript.json): esta hoja y ningún otro archivo; ver tus calendarios y editar eventos.
 *
 * Petición (POST, text/plain): { "t": clave, "accion": "...", ...parámetros }
 * Respuesta: { "ok": true, ... } o { "ok": false, "error": "clave|entrada|rechazado|interno", "mensaje"?: "..." }
 */

const MADRID_ = 'Europe/Madrid';
const ESTADOS_ = ['Pendiente', 'En curso', 'Hecha', 'Aplazada', 'Descartada'];
const MAX_DIAS_ = 100;   // lo máximo de calendario que se lee de una vez

const SIN_TITULO_ = '(sin título)';
const SIN_CORREOS_ = { sendUpdates: 'none' };

const COL_TAREAS_ = {
  id: 'ID', tarea: 'Tarea', frente: 'Frente', fase: 'Fase', empieza: 'Empieza',
  limite: 'Fecha límite', horas: 'Horas previstas', enlace: 'Enlace', estado: 'Estado', nota: 'Nota',
};
const COL_HITOS_ = { hito: 'Hito', fecha: 'Fecha', nota: 'Nota' };
const COL_HORARIO_ = {
  dia: 'Día', jornada: 'Jornada', entrada: 'Entrada', salida: 'Salida', entradaTarde: 'Entrada tarde',
  salidaTarde: 'Salida tarde', horasEstudio: 'Horas de estudio', tope: 'Hora tope', vuelta: 'Minutos hasta casa',
};
const COL_FRENTES_ = { frente: 'Frente', bolsa: 'Bolsa', palabras: 'Palabras' };
const COL_ETAPAS_ = { desde: 'Desde el día', tarea: 'Desde la tarea', estado: 'En estado' };
const COL_SESIONES_ = { id: 'ID', fecha: 'Fecha', frente: 'Frente', minutos: 'Minutos', tarea: 'Tarea' };

const ACCIONES_ = {
  leer: leer_,
  eventos: eventos_,
  estado: cambiarEstado_,
  sesion: apuntarSesion_,
  borrar_sesion: borrarSesion_,
  crear_evento: crearEvento_,
  cambiar_evento: cambiarEvento_,
  borrar_evento: borrarEvento_,
  restaurar_evento: restaurarEvento_,
  dictar: (p) => dictar_(p),   // en Voz.gs
};

function doPost(e) {
  try {
    let p;
    try {
      p = JSON.parse(e.postData.contents);
    } catch (err) {
      return responder_({ ok: false, error: 'entrada' });
    }
    if (!p || !claveValida_(p.t)) return responder_({ ok: false, error: 'clave' });   // antes que nada
    if (!Object.prototype.hasOwnProperty.call(ACCIONES_, p.accion)) return responder_({ ok: false, error: 'entrada' });
    return responder_(Object.assign({ ok: true }, ACCIONES_[p.accion](p)));
  } catch (err) {
    if (err && err.name === 'Rechazo') return responder_({ ok: false, error: 'rechazado', mensaje: err.message });
    console.error(err);   // el detalle queda en el registro de ejecuciones, no viaja al móvil
    return responder_({ ok: false, error: 'interno' });
  }
}

/* ---------- Leer ---------- */

/** Todo lo que necesita la app. El calendario, solo entre «desde» y «hasta» (incluidos). */
function leer_(p) {
  const calendario = eventos_(p);
  const avisos = [];
  const tareas = filas_('Tareas', COL_TAREAS_).filter((f) => texto_(f.tarea)).map((f) => {
    const quien = texto_(f.id) || texto_(f.tarea);
    let estado = texto_(f.estado);
    if (ESTADOS_.indexOf(estado) < 0) {
      avisos.push(quien + ': estado «' + (estado || 'vacío') + '» no reconocido; se trata como pendiente');
      estado = 'Pendiente';
    }
    return {
      id: texto_(f.id), tarea: texto_(f.tarea), frente: texto_(f.frente) || 'Sin frente', fase: texto_(f.fase) || 'Sin fase',
      empieza: fecha_(f.empieza, quien + ': «Empieza»', avisos), limite: fecha_(f.limite, quien + ': «Fecha límite»', avisos),
      horas: typeof f.horas === 'number' ? f.horas : null, enlace: texto_(f.enlace), estado: estado, nota: texto_(f.nota),
    };
  });
  const repetidos = tareas.map((t) => t.id).filter((id, i, ids) => id && ids.indexOf(id) !== i);
  if (repetidos.length) avisos.push('ID repetidos en Tareas: ' + repetidos.join(', '));

  const hitos = filas_('Hitos', COL_HITOS_).filter((f) => texto_(f.hito))
    .map((f) => ({ hito: texto_(f.hito), fecha: fecha_(f.fecha, texto_(f.hito) + ': fecha', avisos), nota: texto_(f.nota) }));
  const horario = filas_('Horario', COL_HORARIO_, true).filter((f) => texto_(f.dia) && texto_(f.dia).length < 12)   // la nota de abajo no es un día
    .map((f) => Object.keys(f).reduce((o, k) => { o[k] = texto_(f[k]).replace(',', '.'); return o; }, {}));
  const sesiones = filas_('Sesiones', COL_SESIONES_).filter((f) => texto_(f.id))
    .map((f) => ({
      id: texto_(f.id), fecha: fecha_(f.fecha, 'Sesión ' + texto_(f.id), avisos), frente: texto_(f.frente),
      minutos: Number(f.minutos) || 0, tarea: texto_(f.tarea),
    }));

  const etapas = etapas_(tareas, avisos);
  return Object.assign({
    leido: new Date().toISOString(), tareas: tareas, hitos: hitos, frentes: frentes_(etapas, avisos), etapas: etapas.lista, horario: horario, sesiones: sesiones, avisos: avisos,
  }, calendario);
}

/**
 * La pestaña Horas: cada columna es una bolsa de horas, menos la primera (la etapa), el total y las tres que dicen cuándo empieza.
 * Devuelve las etapas y los nombres de las bolsas. Lo que no se entiende se avisa, no se adivina.
 */
function etapas_(tareas, avisos) {
  const valores = pestana_('Horas').getDataRange().getValues();
  const titulos = valores[0].map(texto_);
  const donde = {};
  Object.keys(COL_ETAPAS_).forEach((k) => {
    donde[k] = titulos.indexOf(COL_ETAPAS_[k]);
    if (donde[k] < 0) throw rechazo_('En «Horas» falta la columna «' + COL_ETAPAS_[k] + '». Ejecuta prepararHoja.');
  });
  const cuando = Object.keys(donde).map((k) => donde[k]);
  const esBolsa = (t, i) => i > 0 && !!t && !/^total/i.test(t) && cuando.indexOf(i) < 0;
  const lista = valores.slice(1).filter((fila) => texto_(fila[0]) && fila.some((v, i) => esBolsa(titulos[i], i) && typeof v === 'number')).map((fila, n) => {
    const horas = {};
    titulos.forEach((t, i) => { if (esBolsa(t, i)) horas[t] = typeof fila[i] === 'number' ? fila[i] : 0; });
    const quien = 'Etapa «' + texto_(fila[0]) + '»';
    const e = { etapa: texto_(fila[0]), horas: horas, desde: fecha_(fila[donde.desde], quien + ': «Desde el día»', avisos), tarea: texto_(fila[donde.tarea]), estado: texto_(fila[donde.estado]) };
    if (e.tarea && !tareas.some((t) => t.id === e.tarea)) avisos.push(quien + ': no hay ninguna tarea con el ID «' + e.tarea + '»');
    if (e.tarea && ESTADOS_.indexOf(e.estado) < 0) avisos.push(quien + ': falta en qué estado tiene que estar ' + e.tarea);
    if (n > 0 && !e.tarea && !e.desde) avisos.push(quien + ': no dice cuándo empieza, así que no se usa');
    return e;
  });
  return { lista: lista, bolsas: titulos.filter(esBolsa) };
}

/** La pestaña Frentes: en qué bolsa cuenta cada uno y con qué palabras se reconoce en «Estudio: …». */
function frentes_(etapas, avisos) {
  return filas_('Frentes', COL_FRENTES_).map((f) => ({
    frente: texto_(f.frente), bolsa: texto_(f.bolsa), palabras: texto_(f.palabras).split(',').map((p) => p.trim()).filter(Boolean),
  })).filter((f) => {
    // Una bolsa sin frente (por ejemplo, un margen) puede no tener columna en Horas. La de un frente, sí debe tenerla.
    if (f.frente && f.bolsa && etapas.bolsas.indexOf(f.bolsa) < 0) avisos.push('Frente «' + f.frente + '»: la bolsa «' + f.bolsa + '» no es una columna de Horas');
    return f.frente || f.bolsa;
  });
}

/** Eventos de tu calendario y festivos, entre dos fechas incluidas. */
function eventos_(p) {
  const desde = diaValido_(p.desde), hasta = diaValido_(p.hasta);
  const inicio = instante_(desde), fin = instante_(sumarDias_(hasta, 1));
  const dias = Math.round((fin - inicio) / 86400000);
  if (dias < 1 || dias > MAX_DIAS_) throw rechazo_('Ese tramo del calendario no se puede leer.');

  // singleEvents: cada día de un evento que se repite llega suelto y con su propio ID.
  const pedir = (id) => Calendar.Events.list(id, {
    timeMin: inicio.toISOString(), timeMax: fin.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 2500,
  }).items || [];
  const eventos = pedir('primary').filter((ev) => ev.status !== 'cancelled' && ev.eventType !== 'workingLocation'
    && !(ev.attendees || []).some((a) => a.self && a.responseStatus === 'declined')).map(evento_);
  const festivos = [];
  (Calendar.CalendarList.list({ maxResults: 250 }).items || []).filter((c) => c.id.indexOf('#holiday@') >= 0).forEach((c) => {
    pedir(c.id).forEach((ev) => { if (ev.start.date) festivos.push({ fecha: ev.start.date, nombre: ev.summary || 'Festivo' }); });
  });
  return { desde: desde, hasta: hasta, eventos: eventos, festivos: festivos };
}

/** Un evento de Google, como lo entiende la app. «fijo» dice por qué no se puede cambiar desde aquí; vacío, sí se puede. */
function evento_(ev) {
  const todoElDia = !!ev.start.date;
  const a = todoElDia ? null : new Date(ev.start.dateTime), b = todoElDia ? null : new Date(ev.end.dateTime);
  return {
    id: ev.id, titulo: ev.summary || SIN_TITULO_, lugar: ev.location || '',
    fecha: todoElDia ? ev.start.date : ver_(a, 'yyyy-MM-dd'),
    fechaFin: todoElDia ? sumarDias_(ev.end.date, -1) : ver_(b, 'yyyy-MM-dd'),   // Google da el día siguiente al último
    inicio: todoElDia ? null : ver_(a, 'HH:mm'), fin: todoElDia ? null : ver_(b, 'HH:mm'), todoElDia: todoElDia,
    libre: ev.transparency === 'transparent', serie: !!ev.recurringEventId, fijo: motivoFijo_(ev),
  };
}

function motivoFijo_(ev) {
  if ((ev.attendees || []).some((a) => !a.self)) return 'Tiene invitados.';
  if (ev.organizer && !ev.organizer.self) return 'Lo organiza otra persona.';
  if ((ev.eventType && ev.eventType !== 'default') || ev.locked || ev.recurrence) return 'Google no deja cambiarlo desde aquí.';
  return '';
}

/* ---------- Escribir en el calendario: de uno en uno, sin invitados y nunca una serie entera ---------- */

/** El ID lo pone el móvil: si la petición se repite por un corte de red, no se crea dos veces. */
function crearEvento_(p) {
  if (!/^[a-v0-9]{20,64}$/.test(p.id || '')) throw rechazo_('Ese evento no es válido.');
  const datos = datosEvento_(p);
  return conCerrojo_(() => {
    const ya = traer_(p.id);
    if (ya && ya.status !== 'cancelled') return { evento: evento_(ya) };
    if (ya) throw rechazo_('Ese evento ya se borró.');
    const nuevo = Object.assign({ id: p.id, transparency: p.todoElDia ? 'transparent' : 'opaque' }, datos);
    return { evento: evento_(Calendar.Events.insert(nuevo, 'primary', SIN_CORREOS_)) };
  });
}

function cambiarEvento_(p) {
  const datos = datosEvento_(p);
  return conCerrojo_(() => {
    const ev = editable_(p);
    // Se manda el evento entero con lo nuevo encima: así conserva avisos, color y descripción.
    return { evento: evento_(Calendar.Events.update(Object.assign(ev, datos), 'primary', ev.id, SIN_CORREOS_)) };
  });
}

/** Antes de borrar se guarda una copia 6 horas: de un día suelto de una serie, Google puede perder el título y la hora. */
function borrarEvento_(p) {
  return conCerrojo_(() => {
    const ya = traer_(p.id);
    if (!ya || ya.status === 'cancelled') return { id: p.id };   // repetido: ya está borrado
    const ev = editable_(p);
    CacheService.getScriptCache().put('borrado_' + hash_(ev.id), JSON.stringify(ev), 21600);
    Calendar.Events.remove('primary', ev.id, SIN_CORREOS_);
    return { id: ev.id };
  });
}

function restaurarEvento_(p) {
  return conCerrojo_(() => {
    const ahora = traer_(p.id);
    if (ahora && ahora.status !== 'cancelled') return { evento: evento_(ahora) };
    const copia = CacheService.getScriptCache().get('borrado_' + hash_(String(p.id)));
    if (!ahora || !copia) throw rechazo_('Ya no se puede recuperar desde aquí. Mira en la papelera de Google Calendar.');
    const ev = Object.assign(JSON.parse(copia), { status: 'confirmed', sequence: ahora.sequence });
    delete ev.etag;
    return { evento: evento_(Calendar.Events.update(ev, 'primary', ev.id, SIN_CORREOS_)) };
  });
}

/** El evento, si se puede cambiar y sigue como se veía en el móvil («antes»). */
function editable_(p) {
  const ev = traer_(p.id);
  if (!ev || ev.status === 'cancelled') throw rechazo_('Ese evento ya no está en tu calendario.');
  const fijo = motivoFijo_(ev);
  if (fijo) throw rechazo_(fijo + ' Cámbialo en Google Calendar.');
  const visto = evento_(ev), antes = p.antes || {};
  if (['titulo', 'fecha', 'fechaFin', 'inicio', 'fin'].some((k) => visto[k] !== antes[k])) {
    throw rechazo_('El evento ha cambiado en Google Calendar. Mira cómo está ahora y prueba otra vez.');
  }
  return ev;
}

function traer_(id) {
  if (typeof id !== 'string' || !/^[\w@.-]{5,1024}$/.test(id)) throw rechazo_('Ese evento no es válido.');
  try {
    return Calendar.Events.get('primary', id);
  } catch (err) {
    const codigo = err && err.details && err.details.code;
    if (codigo === 404 || codigo === 410 || /not found/i.test(String(err && err.message))) return null;
    throw err;
  }
}

/** Título, principio y fin, comprobados y como los quiere Google. */
function datosEvento_(p) {
  const titulo = texto_(p.titulo);
  if (!titulo || titulo.length > 200) throw rechazo_('Escribe un título de hasta 200 letras.');
  const fecha = diaValido_(p.fecha), fechaFin = diaValido_(p.fechaFin);
  const dias = Math.round((Date.parse(fechaFin) - Date.parse(fecha)) / 86400000);
  const lejos = Math.abs(Date.parse(fecha) - Date.now()) / 86400000;
  if (dias < 0 || dias > 60 || lejos > 800) throw rechazo_('Revisa las fechas.');
  if (p.todoElDia === true) return { summary: titulo, start: { date: fecha }, end: { date: sumarDias_(fechaFin, 1) } };
  const hora = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!hora.test(p.inicio || '') || !hora.test(p.fin || '')) throw rechazo_('Revisa las horas.');
  if (fechaFin + p.fin <= fecha + p.inicio) throw rechazo_('Tiene que acabar después de empezar.');
  return {
    summary: titulo, start: { dateTime: fecha + 'T' + p.inicio + ':00', timeZone: MADRID_ },
    end: { dateTime: fechaFin + 'T' + p.fin + ':00', timeZone: MADRID_ },
  };
}

/* ---------- Escribir en la hoja: solo Estado de Tareas y la pestaña Sesiones ---------- */

/** «antes» es el estado que se veía en el móvil: si la hoja ya dice otra cosa, no se pisa. */
function cambiarEstado_(p) {
  if (ESTADOS_.indexOf(p.estado) < 0 || typeof p.id !== 'string' || !p.id) throw rechazo_('Ese cambio no es válido.');
  return conCerrojo_(() => {
    const pestana = pestana_('Tareas');
    const fila = filaDe_(pestana, p.id);
    const celda = pestana.getRange(fila, columna_(pestana, COL_TAREAS_.estado));
    const ahora = texto_(celda.getValue());
    if (ahora === p.estado) return { id: p.id, estado: ahora };   // repetido: ya está hecho
    if (ahora !== p.antes) throw rechazo_('La tarea ha cambiado en la hoja (ahora está «' + ahora + '»). Actualiza y prueba otra vez.');
    celda.setValue(p.estado);
    SpreadsheetApp.flush();
    return { id: p.id, estado: texto_(celda.getValue()) };
  });
}

/** El ID lo pone el móvil: si la petición se repite por un corte de red, no se apunta dos veces. */
function apuntarSesion_(p) {
  const hoy = ver_(new Date(), 'yyyy-MM-dd');
  if (!/^S-[a-z0-9-]{8,40}$/.test(p.id || '')) throw rechazo_('Esa sesión no es válida.');
  if (!(Number.isInteger(p.minutos) && p.minutos >= 5 && p.minutos <= 720)) throw rechazo_('Los minutos no son válidos.');
  const fecha = diaValido_(p.fecha);
  if (fecha > hoy || fecha < sumarDias_(hoy, -31)) throw rechazo_('Solo se apuntan horas de hoy o del último mes.');
  return conCerrojo_(() => {
    if (!filas_('Tareas', COL_TAREAS_).some((f) => texto_(f.frente) === p.frente)) throw rechazo_('Ese frente no está en Tareas.');
    const pestana = pestana_('Sesiones');
    if (filas_('Sesiones', COL_SESIONES_).some((f) => texto_(f.id) === p.id)) return { id: p.id };
    pestana.getRange(pestana.getLastRow() + 1, 1, 1, 7)
      .setValues([[p.id, instante_(fecha), p.frente, p.minutos, '', '', new Date()]]);
    SpreadsheetApp.flush();
    filaDe_(pestana, p.id);   // si no se ha escrito, falla aquí y no en silencio
    return { id: p.id };
  });
}

function borrarSesion_(p) {
  if (!/^S-[a-z0-9-]{8,40}$/.test(p.id || '')) throw rechazo_('Esa sesión no es válida.');
  return conCerrojo_(() => {
    const pestana = pestana_('Sesiones');
    if (!filas_('Sesiones', COL_SESIONES_).some((f) => texto_(f.id) === p.id)) return { id: p.id };   // ya no estaba
    pestana.deleteRow(filaDe_(pestana, p.id));
    return { id: p.id };
  });
}

/* ---------- Piezas ---------- */

function conCerrojo_(fn) {
  const cerrojo = LockService.getScriptLock();
  if (!cerrojo.tryLock(10000)) throw rechazo_('La hoja está ocupada. Prueba otra vez.');
  try { return fn(); } finally { cerrojo.releaseLock(); }
}

function pestana_(nombre) {
  const p = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!p) throw rechazo_('En la hoja falta la pestaña «' + nombre + '».');
  return p;
}

/** Filas como objetos, buscando cada columna por su título: da igual si se mueven de sitio. */
function filas_(nombre, columnas, comoSeVe) {
  const rango = pestana_(nombre).getDataRange();
  const valores = comoSeVe ? rango.getDisplayValues() : rango.getValues();   // las horas, tal como se ven: «17:30»
  const titulos = valores[0].map(texto_);
  const donde = {};
  Object.keys(columnas).forEach((k) => {
    donde[k] = titulos.indexOf(columnas[k]);
    if (donde[k] < 0) throw rechazo_('En «' + nombre + '» falta la columna «' + columnas[k] + '».');
  });
  return valores.slice(1).map((fila) => {
    const f = {};
    Object.keys(donde).forEach((k) => { f[k] = fila[donde[k]]; });
    return f;
  });
}

function columna_(pestana, titulo) {
  const i = pestana.getDataRange().getValues()[0].map(texto_).indexOf(titulo);
  if (i < 0) throw rechazo_('Falta la columna «' + titulo + '».');
  return i + 1;
}

/** Número de fila de un ID. Si no está, o está repetido, no se escribe nada. */
function filaDe_(pestana, id) {
  const col = columna_(pestana, 'ID') - 1;
  const ids = pestana.getDataRange().getValues().map((f) => texto_(f[col]));
  const i = ids.indexOf(id);
  if (i < 1) throw rechazo_(id + ' no está en la hoja.');
  if (ids.lastIndexOf(id) !== i) throw rechazo_(id + ' está repetido en la hoja. Corrígelo y prueba otra vez.');
  return i + 1;
}

function texto_(v) { return v === null || v === undefined ? '' : String(v).trim(); }

/** Celda → 'aaaa-mm-dd'. Lo que no sea una fecha: null y un aviso; nunca se adivina. */
function fecha_(v, donde, avisos) {
  if (Object.prototype.toString.call(v) === '[object Date]') return ver_(v, 'yyyy-MM-dd');
  if (texto_(v) !== '') avisos.push(donde + ' no es una fecha («' + texto_(v).slice(0, 30) + '»)');
  return null;
}

function ver_(instante, formato) { return Utilities.formatDate(instante, MADRID_, formato); }
function instante_(iso) { return Utilities.parseDate(iso + ' 00:00', MADRID_, 'yyyy-MM-dd HH:mm'); }
function sumarDias_(iso, n) { return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
function diaValido_(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || isNaN(Date.parse(v + 'T00:00:00Z')) || sumarDias_(v, 0) !== v) throw rechazo_('Esa fecha no es válida.');
  return v;
}

function rechazo_(mensaje) {
  const err = new Error(mensaje);
  err.name = 'Rechazo';
  return err;
}

function claveValida_(clave) {
  const huella = PropertiesService.getScriptProperties().getProperty('CLAVE_HASH');
  return !!huella && typeof clave === 'string' && clave.length >= 20 && hash_(clave) === huella;
}

function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map((b) => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}

function responder_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Para ejecutar a mano en el editor ---------- */

/** Comprueba que se leen la hoja y el calendario. Solo escribe recuentos, no tus datos. */
function probarLectura() {
  const hoy = ver_(new Date(), 'yyyy-MM-dd');
  const r = leer_({ desde: hoy, hasta: sumarDias_(hoy, 30) });
  console.log(r.tareas.length + ' tareas, ' + r.hitos.length + ' hitos, ' + r.frentes.length + ' frentes, ' + r.etapas.length + ' etapas, ' + r.horario.length
    + ' días de horario, ' + r.eventos.length + ' eventos y ' + r.festivos.length + ' festivos en 30 días, ' + r.avisos.length + ' avisos');
  r.avisos.forEach((a) => console.log('Aviso: ' + a));
}

/** Crea la clave de acceso y la enseña UNA vez en el registro; aquí solo se guarda su huella. Repetirla anula la anterior. */
function crearClave() {
  const clave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('CLAVE_HASH', hash_(clave));
  console.log('Tu clave (guárdala en tu gestor de contraseñas, no la compartas): ' + clave);
}

/** Prueba de verdad en tu calendario, dentro de un año: crea dos eventos, los mueve, los borra, los recupera y no deja nada. */
function probarEdicion() {
  const dia = sumarDias_(ver_(new Date(), 'yyyy-MM-dd'), 365);
  const id = 'prueba' + Utilities.getUuid().replace(/-/g, '').replace(/[^a-v0-9]/g, '');
  const bien = (que, ok) => { if (!ok) throw new Error('❌ ' + que); console.log('✅ ' + que); };
  const como = (e) => ({ id: e.id, titulo: e.titulo, fecha: e.fecha, fechaFin: e.fechaFin, inicio: e.inicio, fin: e.fin, todoElDia: e.todoElDia });
  const probar = (nombre, e) => {
    const antes = como(e);
    const movido = cambiarEvento_(Object.assign({}, antes, { inicio: '12:00', fin: '13:30', antes: antes })).evento;
    bien(nombre + ': mover', movido.inicio === '12:00' && movido.fin === '13:30' && movido.titulo === e.titulo);
    borrarEvento_({ id: e.id, antes: como(movido) });
    bien(nombre + ': borrar', !eventos_({ desde: e.fecha, hasta: e.fecha }).eventos.some((x) => x.id === e.id));
    const vuelto = restaurarEvento_({ id: e.id }).evento;
    bien(nombre + ': deshacer el borrado', JSON.stringify(como(vuelto)) === JSON.stringify(como(movido)));
  };
  const serie = 'serie' + id;
  try {
    const e = crearEvento_({ id: id, titulo: 'Prueba de Ruta', fecha: dia, fechaFin: dia, inicio: '10:00', fin: '11:00', todoElDia: false }).evento;
    bien('Evento suelto: crear', e.inicio === '10:00' && e.fecha === dia);
    probar('Evento suelto', e);
    Calendar.Events.insert(Object.assign({ id: serie, recurrence: ['RRULE:FREQ=DAILY;COUNT=2'] },
      datosEvento_({ titulo: 'Prueba de serie', fecha: dia, fechaFin: dia, inicio: '15:00', fin: '16:00' })), 'primary');
    const dias = () => eventos_({ desde: dia, hasta: sumarDias_(dia, 1) }).eventos.filter((x) => x.id.indexOf(serie) === 0);
    bien('Serie: cada día llega suelto', dias().length === 2 && dias().every((x) => x.serie));
    probar('Un día de la serie', dias()[0]);
    bien('El otro día de la serie no cambia', dias()[1].inicio === '15:00');
  } finally {
    [id, serie].forEach((x) => { const ev = traer_(x); if (ev && ev.status !== 'cancelled') Calendar.Events.remove('primary', x); });
  }
  bien('No queda nada de la prueba', !eventos_({ desde: dia, hasta: sumarDias_(dia, 1) }).eventos.some((x) => /^Prueba de (Ruta|serie)$/.test(x.titulo)));
}
