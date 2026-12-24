// Google simulado: ejecuta el Codigo.gs real con una hoja y un calendario inventados (datos_demo.js).
// Un simulador solo prueba lo que imita: permisos, publicación y datos reales se comprueban en Apps Script.
import vm from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { datosDemo } from '../datos_demo.js';

const ZONA = 'Europe/Madrid';
const leerGs = (n) => readFileSync(new URL('../backend/' + n, import.meta.url), 'utf8');

function partes(d, zona = ZONA) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
}
const formatDate = (d, zona, f) => {
  const p = partes(d, zona);
  return f.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute);
};
/** 'aaaa-mm-dd hh:mm' en Madrid → instante, también en los cambios de hora. */
export function enMadrid(texto) {
  const ingenuo = Date.parse(texto.replace(' ', 'T') + ':00Z');
  let ms = ingenuo;
  for (let i = 0; i < 2; i++) ms -= Date.parse(formatDate(new Date(ms), ZONA, 'yyyy-MM-ddTHH:mm') + ':00Z') - ingenuo;
  return new Date(ms);
}
const siguiente = (iso) => new Date(Date.parse(iso + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
const hora0 = (iso) => (iso ? enMadrid(iso + ' 00:00') : '');

class Pestana {
  constructor(nombre, filas) { this.nombre = nombre; this.filas = filas; }
  getDataRange() { return this.getRange(1, 1, this.filas.length, this.filas[0].length); }
  getLastRow() { return this.filas.length; }
  deleteRow(n) { this.filas.splice(n - 1, 1); }
  getRange(f, c, nf = 1, nc = 1) {
    const ver = (fn) => Array.from({ length: nf }, (_, i) => Array.from({ length: nc }, (_, j) => fn(this.filas[f - 1 + i]?.[c - 1 + j] ?? '')));
    const poner = (v) => v.forEach((fila, i) => fila.forEach((x, j) => { (this.filas[f - 1 + i] ??= [])[c - 1 + j] = x; }));
    return {
      getValues: () => ver((x) => x), getDisplayValues: () => ver(String), getValue: () => ver((x) => x)[0][0],
      setValue: (x) => poner([[x]]), setValues: poner,
    };
  }
}

// Lo que hace la API de Calendar con los eventos, incluido perder los datos al borrar un día suelto de una serie.
function aGoogle(e) {
  const conHora = (f, h) => ({ dateTime: enMadrid(f + ' ' + h).toISOString(), timeZone: ZONA });
  return {
    id: e.id, status: 'confirmed', etag: '"1"', sequence: 0, eventType: 'default', summary: e.titulo, location: e.lugar || undefined, description: 'nota de ' + e.id,
    start: e.todoElDia ? { date: e.fecha } : conHora(e.fecha, e.inicio), end: e.todoElDia ? { date: siguiente(e.fechaFin) } : conHora(e.fechaFin, e.fin),
    transparency: e.libre ? 'transparent' : undefined, recurringEventId: e.serie ? e.id.split('_')[0] : undefined,
    organizer: { self: true }, attendees: e.asistentes || (e.fijo ? [{ self: true, responseStatus: 'accepted' }, { email: 'invitada@example.com' }] : undefined),
  };
}
const fallo = (code, message) => Object.assign(new Error('API call to calendar failed with error: ' + message), { details: { code, message } });
const copia = (x) => JSON.parse(JSON.stringify(x));
const cuando = (x) => (x.date ? hora0(x.date) : x.dateTime.length > 19 ? new Date(x.dateTime) : enMadrid(x.dateTime.slice(0, 16).replace('T', ' ')));

function calendarios(d) {
  const todos = { primary: d.eventos.map((e) => copia(aGoogle(e))), 'es#holiday@prueba': d.festivos.map((f, i) => aGoogle({ id: 'fiesta' + i, titulo: f.nombre, fecha: f.fecha, fechaFin: f.fecha, todoElDia: true, libre: true })) };
  const buscar = (cal, id) => { const e = todos[cal].find((x) => x.id === id); if (!e) throw fallo(404, 'Not Found'); return e; };
  // Google guarda el instante y lo devuelve con su desfase, venga como venga. Sin esto, new Date() lo leería en la zona de esta máquina.
  const conDesfase = (r) => { for (const t of [r.start, r.end]) if (t.dateTime) t.dateTime = cuando(t).toISOString(); return r; };
  const revisar = (r) => {
    if (!(cuando(r.end) > cuando(r.start))) throw fallo(400, 'The specified time range is empty.');
    for (const t of [r.start, r.end]) if (!!t.date === !!t.dateTime) throw fallo(400, 'Invalid start time.');
  };
  return {
    todos,
    CalendarList: { list: () => ({ items: Object.keys(todos).map((id) => ({ id })) }) },
    Events: {
      list: (cal, o) => ({
        items: copia(todos[cal].filter((e) => e.status !== 'cancelled' && cuando(e.start) < new Date(o.timeMax) && cuando(e.end) > new Date(o.timeMin))
          .sort((a, b) => cuando(a.start) - cuando(b.start))),
      }),
      get: (cal, id) => copia(buscar(cal, id)),
      insert: (r, cal) => {
        if (todos[cal].some((e) => e.id === r.id)) throw fallo(409, 'The requested identifier already exists.');
        revisar(r);
        const nuevo = { status: 'confirmed', etag: '"1"', sequence: 0, eventType: 'default', organizer: { self: true }, ...conDesfase(copia(r)) };
        todos[cal].push(nuevo);
        return copia(nuevo);
      },
      update: (r, cal, id) => {
        const e = buscar(cal, id);
        revisar(r);
        if ((r.sequence ?? e.sequence) < e.sequence) throw fallo(400, 'Invalid sequence value.');
        for (const k of Object.keys(e)) if (!['id', 'recurringEventId'].includes(k)) delete e[k];
        Object.assign(e, conDesfase(copia(r)), { sequence: (r.sequence || 0) + 1 });
        return copia(e);
      },
      remove: (cal, id) => {
        const e = buscar(cal, id);
        if (e.status === 'cancelled') throw fallo(410, 'Resource has been deleted');
        e.status = 'cancelled';
        e.sequence++;
        if (e.recurringEventId) for (const k of ['summary', 'start', 'end', 'location', 'description', 'transparency']) delete e[k];
      },
    },
  };
}

export function montar(hoy, cambiar = () => {}) {
  const d = datosDemo(hoy);
  cambiar(d);
  const etapas = Object.keys(d.etapas[0].horas);
  const hojas = {
    Tareas: [['ID', 'Tarea', 'Frente', 'Fase', 'Empieza', 'Fecha límite', 'Horas previstas', 'Enlace', 'Estado', 'Nota', 'Orden (fórmula)'],
      ...d.tareas.map((t, i) => [t.id, t.tarea, t.frente, t.fase, hora0(t.empieza), t.limiteCrudo ?? hora0(t.limite), t.horas ?? '', t.enlace, t.estado, t.nota, i])],
    Hitos: [['Hito', 'Fecha', 'Días que faltan', 'Nota'], ...d.hitos.map((h) => [h.hito, hora0(h.fecha), 1, h.nota])],
    Horas: [['Etapa', ...etapas, 'Total a la semana', 'Desde el día', 'Desde la tarea', 'En estado'],
      ...d.etapas.map((e) => [e.etapa, ...etapas.map((k) => e.horas[k] || '-'), 13, hora0(e.desde), e.tarea, e.estado])],
    Frentes: [['Frente', 'Bolsa', 'Palabras'], ...d.frentes.map((f) => [f.frente, f.bolsa, f.palabras.join(', ')])],
    Horario: [['Día', 'Jornada', 'Entrada', 'Salida', 'Entrada tarde', 'Salida tarde', 'Horas de estudio', 'Hora tope', 'Nota', 'Minutos hasta casa'],
      ...d.horario.map((h) => [h.dia, h.jornada, h.entrada, h.salida, h.entradaTarde, h.salidaTarde, h.horasEstudio, h.tope, '', h.vuelta]), [], ['Tu semana normal. Horas como 17:30.']],
    Sesiones: [['ID', 'Fecha', 'Frente', 'Minutos', 'Tarea', 'Nota', 'Apuntada el'], ...d.sesiones.map((s) => [s.id, hora0(s.fecha), s.frente, s.minutos, '', '', new Date()])],
  };
  const pestanas = Object.fromEntries(Object.entries(hojas).map(([k, v]) => [k, new Pestana(k, v)]));
  const props = {}, registro = [], errores = [], cache = {};
  const cal = calendarios(d);
  const red = { pedidas: [], contestar: () => [500, 'sin red'] };
  const cerrojo = { abierto: 0, tryLock() { this.abierto++; return true; }, releaseLock() { this.abierto--; } };
  const ctx = vm.createContext({
    console: { log: (x) => registro.push(x), error: (x) => errores.push(x) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: {
      base64Decode: (s) => [...Buffer.from(s, 'base64')], newBlob: (bytes, mime, nombre) => ({ bytes, mime, nombre }),
      DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, getUuid: () => randomUUID(), formatDate, parseDate: (s) => enMadrid(s),
      computeDigest: (_, s) => [...createHash('sha256').update(s, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),   // con signo, como Google
    },
    // Las llamadas a Groq y a Claude: cada prueba pone en «red.contestar» lo que responden.
    UrlFetchApp: {
      fetch: (url, o) => {
        red.pedidas.push({ url, ...o });
        const [codigo, cuerpo] = red.contestar(url, o);
        return { getResponseCode: () => codigo, getContentText: () => (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)) };
      },
    },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (s) => ({ texto: s, setMimeType() { return this; } }) },
    LockService: { getScriptLock: () => cerrojo },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => pestanas[n] || null }), flush() {} },
    Calendar: { Events: cal.Events, CalendarList: cal.CalendarList },
    CacheService: { getScriptCache: () => ({ put: (k, v) => { cache[k] = v; }, get: (k) => cache[k] ?? null }) },
  });
  vm.runInContext(leerGs('Preparar.gs'), ctx);   // en Apps Script conviven en el mismo espacio de nombres
  vm.runInContext(leerGs('Codigo.gs'), ctx);
  vm.runInContext(leerGs('Voz.gs'), ctx);
  ctx.crearClave();
  const clave = registro.pop().split(': ')[1];
  const crudo = (contenido) => JSON.parse(ctx.doPost({ postData: { contents: contenido } }).texto);
  const pedir = (accion, params = {}, t = clave) => crudo(JSON.stringify({ t, accion, ...params }));
  return { ctx, d, red, cal, cache, props, pestanas, registro, errores, cerrojo, clave, crudo, pedir };
}
