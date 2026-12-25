// Reglas de «Ruta»: fechas, listas y horas, sin pantalla, sin red y sin IA. Se prueban en tests/.
// Las fechas son textos 'aaaa-mm-dd': se comparan como textos y no dependen de la hora ni de la zona horaria.

const DIA = 86400000;
const ms = (f) => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10));

/** La clave son 64 letras (a-f) y números. Se aceptan espacios, mayúsculas o la frase entera del registro; si no está, null. */
export function limpiarClave(texto) {
  const entera = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i.exec(texto) || /^[0-9a-f]{64}$/i.exec(texto.replace(/\s/g, ''));
  return entera ? entera[0].toLowerCase() : null;
}

/** La dirección de una aplicación web de Apps Script, o null. Solo esa: la clave no puede acabar en otro sitio. */
export function limpiarDireccion(texto) {
  const m = /https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,200}\/exec(?=\s|$)/.exec(String(texto || ''));
  return m ? m[0] : null;
}

/** El día de hoy en Madrid, esté donde esté el móvil. */
export function hoyEnMadrid(ahora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(ahora).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export const diasEntre = (desde, hasta) => Math.round((ms(hasta) - ms(desde)) / DIA);

export const abierta = (t) => t.estado === 'Pendiente' || t.estado === 'En curso';
/** Aplazada (quizá más adelante) o descartada (ya no se hará): no está pendiente ni cuenta en el avance. */
export const apartada = (t) => t.estado === 'Aplazada' || t.estado === 'Descartada';

// Por fecha límite; las que no tienen, al final; a igualdad, por ID.
const porLimite = (a, b) =>
  (a.limite || '9999').localeCompare(b.limite || '9999') || a.id.localeCompare(b.id, 'es', { numeric: true });

/** Hechas sobre el total. Las aplazadas y las descartadas no cuentan en el total. */
export function avance(tareas) {
  const cuentan = tareas.filter((t) => !apartada(t));
  return { hechas: cuentan.filter((t) => t.estado === 'Hecha').length, total: cuentan.length };
}

/** Pantalla «Hoy»: solo lo atrasado y lo que vence hoy. Si no hay nada, lo próximo que vence. */
export function vistaHoy({ tareas }, hoy) {
  const abiertas = tareas.filter(abierta).sort(porLimite);
  return {
    atrasadas: abiertas.filter((t) => t.limite && t.limite < hoy),
    vencenHoy: abiertas.filter((t) => t.limite === hoy),
    siguiente: abiertas.find((t) => t.limite && t.limite > hoy) || null,
  };
}

/** Las fases en orden de su número, con sus tareas. */
export function fases({ tareas }) {
  const nombres = [...new Set(tareas.map((t) => t.fase))]
    .sort((a, b) => (parseInt(a, 10) || 999) - (parseInt(b, 10) || 999) || a.localeCompare(b, 'es'));
  return nombres.map((fase) => {
    const suyas = tareas.filter((t) => t.fase === fase);
    return {
      fase, nombre: fase.replace(/^\d+\.\s*/, ''), avance: avance(suyas),
      empieza: suyas.flatMap((t) => [t.empieza, t.limite]).filter(Boolean).sort()[0] || null,
      abiertas: suyas.filter(abierta).sort(porLimite), cerradas: suyas.filter((t) => !abierta(t)).sort(porLimite),
    };
  });
}

/**
 * Pantalla «Ruta»: el camino en orden de fechas. Tres tipos de parada: el comienzo de cada fase, los hitos y «hoy».
 * Cada tarea con fecha es una piedra del tramo que le toca. Las que quedan detrás de «hoy» sin hacer son las que te has dejado.
 * Las fases sin ninguna fecha van al final; las tareas sin fecha solo salen dentro de su fase.
 */
export function camino({ tareas, hitos }, hoy) {
  const orden = (fecha, n) => aDia(fecha) * 4 + n;   // el mismo día: empieza la fase, hoy, las tareas y el hito
  const conFecha = hitos.filter((h) => h.fecha).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const proximo = conFecha.find((h) => h.fecha >= hoy) || null;
  const datadas = tareas.filter((t) => t.limite && !apartada(t)).sort(porLimite);
  const paradas = [
    ...fases({ tareas }).map((f) => ({ tipo: 'fase', clave: f.empieza ? orden(f.empieza, 0) : Infinity, ...f })),
    { tipo: 'hoy', clave: orden(hoy, 1), fecha: hoy },
    ...conFecha.map((h, i) => ({
      tipo: 'hito', clave: orden(h.fecha, 3), ...h, pasado: h.fecha < hoy, proximo: h === proximo, ultimo: i === conFecha.length - 1,
      tareas: datadas.filter((t) => t.limite <= h.fecha && (!i || t.limite > conFecha[i - 1].fecha || (h === proximo && abierta(t)))),
    })),
  ].sort((a, b) => (a.clave === b.clave ? 0 : a.clave - b.clave));
  paradas.forEach((p, i) => {
    const desde = i ? p.clave : -Infinity, hasta = i < paradas.length - 1 ? paradas[i + 1].clave : Infinity;
    p.piedras = datadas.filter((t) => { const c = orden(t.limite, 2); return c > desde && c <= hasta; });
  });
  return { paradas, proximo, avance: avance(tareas) };
}

const ORDEN_ESTADO = ['retraso', 'marcha', 'espera', 'conseguido'];

/**
 * Pantalla «Frentes»: en qué punto está cada uno. La hoja no tiene una columna «objetivo»: la meta es su última tarea con fecha
 * (ninguna, si lo que queda abierto no tiene fecha).
 *  retraso: alguna tarea vencida · marcha: ya empezado y al día · espera: aún no ha empezado · conseguido: no queda nada abierto
 */
export function vistaFrentes({ tareas }, hoy) {
  return [...new Set(tareas.map((t) => t.frente))].map((frente) => {
    const suyas = tareas.filter((t) => t.frente === frente && !apartada(t));
    const abiertas = suyas.filter(abierta).sort(porLimite), cerradas = suyas.filter((t) => !abierta(t)).sort(porLimite);
    const atrasadas = abiertas.filter((t) => t.limite && t.limite < hoy).length;
    const empieza = abiertas.map((t) => t.empieza).filter(Boolean).sort()[0] || null;
    const empezado = cerradas.length > 0 || abiertas.some((t) => t.estado === 'En curso' || (t.empieza && t.empieza <= hoy));
    return {
      frente, avance: avance(suyas), abiertas, cerradas, atrasadas, empieza, siguiente: abiertas[0] || null,
      meta: (abiertas.length && !abiertas.some((t) => t.limite) ? null : suyas.filter((t) => t.limite).sort(porLimite).pop()) || null,
      estado: !abiertas.length ? 'conseguido' : atrasadas ? 'retraso' : empezado ? 'marcha' : 'espera',
    };
  }).filter((f) => f.avance.total).sort((a, b) => ORDEN_ESTADO.indexOf(a.estado) - ORDEN_ESTADO.indexOf(b.estado)
    || (a.siguiente && a.siguiente.limite || '9999').localeCompare(b.siguiente && b.siguiente.limite || '9999')
    || a.frente.localeCompare(b.frente, 'es'));
}

/* ---------- Textos de fechas ---------- */

/** Cerca: «jueves 24 dic». A más de un mes: «18 abr». A más de medio año: «30 abr 2028». */
export function fechaCorta(f, hoy) {
  const d = Math.abs(diasEntre(hoy, f));
  const o = { timeZone: 'UTC', day: 'numeric', month: 'short' };
  if (d <= 31) o.weekday = 'long';
  if (d > 183) o.year = 'numeric';
  return new Intl.DateTimeFormat('es-ES', o).format(new Date(ms(f))).replace(',', '');
}

/** «1 h 20 min», «45 min», «2 h». */
export function duracionLarga(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? h + ' h' : '', m || !h ? m + ' min' : ''].filter(Boolean).join(' ');
}

export function cuandoVence(t, hoy) {
  if (!t.limite) return 'Sin fecha';
  const d = diasEntre(hoy, t.limite);
  if (d === 0) return 'Vence hoy';
  if (d === 1) return 'Vence mañana';
  if (d === -1) return 'Venció ayer';
  if (d < 0) return `Venció hace ${-d} días`;
  return `Vence el ${fechaCorta(t.limite, hoy)}`;
}

export function haceCuanto(iso, ahora = Date.now()) {
  const min = Math.floor((ahora - Date.parse(iso)) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hace 1 día' : `hace ${d} días`;
}

/* =====================================================================
 * Calendario y horas: turno, huecos y reparto de la semana.
 * Horas como '17:30' y duraciones en minutos. Si falta un dato no se inventa: el día sale con «falta».
 * ===================================================================== */

const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const MIN_HUECO = 30;         // un hueco más corto no cuenta
const MIN_COMIDA = 60;        // lo que se deja para comer entre los dos turnos de una jornada partida
const MIN_PROPUESTA = 60;     // no se propone nada más corto que esto
const MAX_SEGUIDO = 180;      // lo máximo que se propone seguido de lo mismo
/**
 * Los frentes y sus bolsas de horas salen de la pestaña Frentes: [{ frente, bolsa, palabras: [] }].
 * Una bolsa es una columna de la pestaña Horas y puede reunir varios frentes. Sin bolsa, en ese frente no se cuentan horas.
 */
export function bolsaDe(frentes, frente) {
  const f = frente && frentes.find((x) => x.frente === frente);
  return (f && f.bolsa) || null;
}

// ---------- Fechas y horas ----------

export function aDia(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha || '');
  if (!m) return null;
  const ms = Date.UTC(+m[1], m[2] - 1, +m[3]);   // en UTC para que el cambio de hora no mueva un día
  return new Date(ms).toISOString().slice(0, 10) === fecha ? ms / 86400000 : null;
}
function deDia(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
export function sumarDias(fecha, n) { return deDia(aDia(fecha) + n); }
export function diaSemana(fecha) { return (aDia(fecha) + 3) % 7; }   // 0 = lunes (el 1-1-1970 fue jueves)
export function lunesDe(fecha) { return sumarDias(fecha, -diaSemana(fecha)); }

export function aMinutos(hora) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$|^(24):(00)$/.exec(String(hora == null ? '' : hora).trim());
  return m ? (m[1] || m[3]) * 60 + Number(m[2] || m[4]) : null;
}
export function aHora(min) { return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }

// ---------- Bloques de estudio ----------

/** «¡Test, tema 2!» → « test tema 2 »: así se busca por palabras enteras, sin tildes ni signos. */
const enPalabras = (t) => ' ' + String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';

/** En qué bolsa cuenta el texto de un bloque «Estudio: …»: la primera fila de Frentes cuyo nombre, bolsa o palabras aparezcan. Si ninguna, null. */
export function bolsaDeTexto(texto, frentes) {
  const t = enPalabras(texto);
  const f = frentes.find((x) => x.bolsa && [x.frente, x.bolsa, ...x.palabras].map(enPalabras).some((p) => p.trim() && t.includes(p)));
  return f ? f.bolsa : null;
}

function esEstudio(e) { return /^\s*estudio:/i.test(e.titulo); }
function esTurno(e) { return !e.todoElDia && /^\s*laborable( tarde)?\s*$/i.test(e.titulo); }

/** «Estudio: temario 2 h · test 1 h» → dos partes. Sin horas en el título, dura lo que dura el evento. */
function partesDeEstudio(e, frentes) {
  const duracion = e.todoElDia ? null : aMinutos(e.fin) - aMinutos(e.inicio);
  const trozos = e.titulo.replace(/^\s*estudio:/i, '').split('·').map((t) => t.trim()).filter(Boolean);
  return trozos.map((trozo) => {
    const m = /^(.*?)\s+(\d+(?:[.,]\d+)?)\s*h\b/i.exec(trozo);
    const texto = m ? m[1] : trozo;
    const minutos = m ? Math.round(Number(m[2].replace(',', '.')) * 60) : (trozos.length === 1 ? duracion : null);
    return { texto: texto, minutos: minutos, bolsa: bolsaDeTexto(texto, frentes) };
  });
}

// ---------- Eventos ----------

/** El evento que cruza la medianoche se parte en dos: cada día, sus horas. Los de más de un día se quedan enteros. */
export function partir(e) {
  if (e.todoElDia || !e.fechaFin || e.fechaFin === e.fecha || e.fechaFin !== sumarDias(e.fecha, 1)) return [e];
  const noche = { ...e, fechaFin: e.fecha, fin: '24:00' };
  return aMinutos(e.fin) === 0 ? [noche] : [noche, { ...e, fecha: e.fechaFin, inicio: '00:00' }];
}

/** Un evento de todo el día que empieza por «Vacaciones» o «Festivo» es un día sin trabajo. */
const esDescanso = (e) => e.todoElDia && /^\s*(vacaciones|festivo)\b/i.test(e.titulo);

/** Con qué coincide un evento con hora: tu turno, otras citas o bloques de estudio. Solo avisa; no impide nada. */
export function choques(evento, horario, eventos, festivos) {
  if (evento.todoElDia) return [];
  const otros = eventos.filter((e) => e.id !== evento.id);
  const lista = partir(evento).flatMap((t) => {
    const [a, b] = [aMinutos(t.inicio), aMinutos(t.fin)];
    const pisa = (x, y) => aMinutos(x) < b && a < aMinutos(y);
    const d = dia(t.fecha, horario, otros, festivos);
    return [
      ...(esTurno(evento) && !d.turnoEspecial ? [] : d.trabajo.filter(([x, y]) => pisa(x, y)).map(([x, y]) => ['tu turno', x, y])),
      ...d.citas.filter((c) => c.inicio && c.fecha === c.fechaFin && !c.libre && pisa(c.inicio, c.fin)).map((c) => [`«${c.titulo}»`, c.inicio, c.fin]),
      ...d.plan.filter((p) => p.inicio && pisa(p.inicio, p.fin)).map((p) => [`«Estudio: ${p.texto}»`, p.inicio, p.fin]),
    ];
  });
  return lista.map(([que, x, y]) => `${que} (${x.replace(/^0/, '')} – ${y.replace(/^0/, '')})`);
}

// ---------- Huecos de un día ----------

/** Quita a un tramo [desde, hasta] los tramos ocupados y devuelve lo que queda libre. */
function restarTramos(tramo, ocupados) {
  return ocupados.reduce((libres, [a, b]) => libres.flatMap(([x, y]) => (
    b <= x || a >= y ? [[x, y]] : [[x, Math.min(a, y)], [Math.max(b, x), y]].filter(([p, q]) => q > p)
  )), [tramo]);
}

/** Tramos de trabajo de la semana normal, o qué falta para saberlos. */
function trabajoNormal(fila) {
  if (fila.jornada === 'Libre') return { tramos: [] };
  if (fila.jornada !== 'Continua' && fila.jornada !== 'Partida') return { falta: 'el tipo de jornada' };
  const pares = [[fila.entrada, fila.salida]];
  if (fila.jornada === 'Partida') pares.push([fila.entradaTarde, fila.salidaTarde]);
  const tramos = pares.map((par) => par.map(aMinutos));
  if (tramos.some((t) => t.includes(null))) return { falta: 'una hora de entrada o de salida' };
  const seguidas = tramos.flat();
  if (seguidas.some((h, i) => i > 0 && h <= seguidas[i - 1])) return { falta: 'ordenar las horas de entrada y salida' };
  return { tramos: tramos };
}

/**
 * Un día: turno, citas, huecos y cuánto cabe.
 * El turno sale del calendario si hay «LABORABLE»; si no, de la semana normal, salvo que sea festivo.
 * Los días de trabajo, los huecos van desde que llegas a casa (salida más los minutos de vuelta) hasta tu hora tope. Los días libres no llevan
 * reloj: cuentan las horas de estudio de ese día.
 * Con jornada partida en el Horario cuenta también el descanso, quitando una hora para comer. Con «LABORABLE», no.
 */
export function dia(fecha, horario, eventos, festivos, frentes = []) {
  const nombre = DIAS_SEMANA[diaSemana(fecha)];
  const delDia = eventos.flatMap(partir).filter((e) => e.fecha <= fecha && fecha <= (e.fechaFin || e.fecha));
  const variosDias = (e) => !!e.fechaFin && e.fechaFin !== e.fecha;
  const citas = delDia.filter((e) => !esEstudio(e) && !esTurno(e))
    .sort((a, b) => (a.inicio || '').localeCompare(b.inicio || ''));   // las de todo el día, primero
  const plan = delDia.filter(esEstudio).flatMap((e) => partesDeEstudio(e, frentes)
    .map((p) => Object.assign(p, { id: e.id, inicio: e.todoElDia ? null : e.inicio, fin: e.todoElDia ? null : e.fin })));
  const d = {
    fecha: fecha, nombre: nombre, festivo: (festivos.find((f) => f.fecha === fecha) || {}).nombre || null, trabajo: [], turnoEspecial: false, turnos: [], descanso: delDia.some(esDescanso), citas: citas, plan: plan,
    previsto: plan.reduce((s, p) => s + (p.minutos || 0), 0), huecos: null, cabe: null, noCabe: false, falta: null, estudio: null, cuenta: null,
  };

  const fila = horario.find((f) => f.dia === nombre);
  if (!fila) { d.falta = 'el ' + nombre.toLowerCase() + ' en el Horario'; return d; }

  d.turnos = delDia.filter((e) => esTurno(e) && !variosDias(e)).sort((a, b) => aMinutos(a.inicio) - aMinutos(b.inicio));
  const turnos = d.turnos.map((e) => [aMinutos(e.inicio), aMinutos(e.fin)]);
  d.turnoEspecial = turnos.length > 0;
  const normal = turnos.length ? { tramos: turnos } : (d.festivo || d.descanso ? { tramos: [] } : trabajoNormal(fila));
  if (normal.falta) { d.falta = normal.falta; return d; }
  d.trabajo = normal.tramos.map((t) => t.map(aHora));

  const vacias = fila.horasEstudio === '' || fila.horasEstudio == null;
  const estudio = Number(fila.horasEstudio) * 60;
  if (vacias || !(estudio >= 0)) { d.falta = 'las horas de estudio'; return d; }
  d.estudio = estudio;

  if (estudio === 0) {
    d.huecos = [];
    d.cabe = 0;
  } else if (!normal.tramos.length) {
    d.cabe = estudio;   // día libre: sin reloj
  } else {
    const tope = aMinutos(fila.tope);
    if (tope === null) { d.falta = 'la hora tope'; return d; }
    const vuelta = String(fila.vuelta == null ? '' : fila.vuelta).trim();
    if (!/^\d{1,3}$/.test(vuelta)) { d.falta = 'los minutos hasta casa'; return d; }
    const salida = Math.max(...normal.tramos.map((t) => t[1])), casa = salida + Number(vuelta);
    const [uno, dos] = turnos.length ? [] : normal.tramos;
    const descanso = dos ? [uno[1] + MIN_COMIDA, dos[0]] : [0, 0];
    d.cuenta = { salida: aHora(salida), vuelta: Number(vuelta), tope: aHora(tope), comida: descanso[1] - descanso[0] >= MIN_HUECO };
    const ocupados = citas.filter((e) => !e.todoElDia && !variosDias(e) && !e.libre).map((e) => [aMinutos(e.inicio), aMinutos(e.fin)]);
    const huecos = [descanso, [casa, tope]].filter(([a, b]) => a < b).flatMap((t) => restarTramos(t, ocupados)).filter(([a, b]) => b - a >= MIN_HUECO);
    d.huecos = huecos.map((h) => h.map(aHora));
    d.cabe = Math.min(estudio, huecos.reduce((s, [a, b]) => s + b - a, 0));
  }
  d.noCabe = d.previsto > d.cabe;
  return d;
}

// ---------- El día, por tramos ----------

/** Lo que tiene hora en un día, en orden: trabajo, citas y estudio. */
export function tramosDe(d) {
  return [
    ...d.trabajo.map(([a, b], i) => ({ tipo: 'trabajo', a, b, titulo: 'Trabajo', lugar: '', id: d.turnos[i] ? d.turnos[i].id : null })),
    ...d.citas.filter((c) => c.inicio && c.fecha === c.fechaFin).map((c) => ({ tipo: 'cita', a: c.inicio, b: c.fin, titulo: c.titulo, lugar: c.lugar || '', id: c.id })),
    ...d.plan.filter((p) => p.inicio).map((p) => ({ tipo: 'estudio', a: p.inicio, b: p.fin, titulo: p.texto, lugar: '', id: p.id, bolsa: p.bolsa })),
  ].map((t) => ({ ...t, de: aMinutos(t.a), hasta: aMinutos(t.b) })).sort((x, y) => x.de - y.de || y.hasta - x.hasta);
}

/** Los mismos tramos con los ratos libres de después del trabajo en medio. */
export function lineaDelDia(d) {
  const tramos = tramosDe(d);
  const libres = (d.huecos || []).map((h) => h.map(aMinutos))
    .flatMap((h) => restarTramos(h, tramos.map((t) => [t.de, t.hasta]))).filter(([a, b]) => b - a >= MIN_HUECO)
    .map(([a, b]) => ({ tipo: 'libre', titulo: 'Libre', a: aHora(a), b: aHora(b), de: a, hasta: b, id: null, lugar: '' }));
  return [...tramos, ...libres].sort((x, y) => x.de - y.de || y.hasta - x.hasta);
}

/** En qué estás ahora y cuánto queda: dentro de algo, antes de lo siguiente o sin nada más. Si dos cosas coinciden, la que empezó después. */
export function ahora(tramos, min) {
  const dentro = tramos.filter((t) => t.de <= min && min < t.hasta).sort((x, y) => y.de - x.de)[0];
  const despues = tramos.find((t) => t.de > min && t !== dentro) || null;
  if (dentro) return { tipo: 'dentro', tramo: dentro, minutos: dentro.hasta - min, despues };
  return despues ? { tipo: 'antes', tramo: despues, minutos: despues.de - min, despues: null } : { tipo: 'nada', tramo: null, minutos: 0, despues: null };
}

/** Qué cielo toca a esa hora: mañana desde las 6:00, día desde las 11:00, tarde desde las 17:00 y noche desde las 20:30. */
export function cieloDe(min) {
  return min < 360 || min >= 1230 ? 'noche' : min < 660 ? 'manana' : min < 1020 ? 'dia' : 'tarde';
}

/** Las semanas que hay que enseñar para ver un mes entero: el primer lunes y cuántas son. */
export function rejillaDelMes(fecha) {
  const primero = fecha.slice(0, 8) + '01';
  const [a, m] = [+fecha.slice(0, 4), +fecha.slice(5, 7)];
  const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { lunes: lunesDe(primero), semanas: Math.ceil((diaSemana(primero) + dias) / 7) };
}

/** El mismo día de otro mes; si no existe (31 de febrero), el último. */
export function sumarMeses(fecha, n) {
  const total = +fecha.slice(0, 4) * 12 + (+fecha.slice(5, 7) - 1) + n;
  const a = Math.floor(total / 12), m = total % 12;
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return `${a}-${String(m + 1).padStart(2, '0')}-${String(Math.min(+fecha.slice(8), ultimo)).padStart(2, '0')}`;
}

// ---------- Reparto de la semana ----------

/**
 * La etapa de la pestaña Horas que toca: la última fila que ya ha empezado. Cada fila dice cuándo empieza:
 * un día («Desde el día»), una tarea que llega a un estado («Desde la tarea» y «En estado») o las dos cosas a la vez.
 * La primera fila puede no decir nada: vale desde el principio. En las demás, sin condición no se adivina y no cuenta.
 */
export function etapaActual(etapas, tareas, hoy) {
  const llega = ({ tarea, estado }) => {
    const t = tareas.find((x) => x.id === tarea);
    return !!t && (t.estado === estado || (estado === 'En curso' && t.estado === 'Hecha'));   // lo hecho también se empezó
  };
  const vale = (e, i) => (e.desde || e.tarea ? (!e.desde || e.desde <= hoy) && (!e.tarea || llega(e)) : i === 0);
  return etapas.filter(vale).pop() || null;
}

/** La tarea abierta y ya empezada de una bolsa que antes vence, o null. */
export function tareaPara(tareas, bolsa, fecha, frentes) {
  return tareas
    .filter((t) => abierta(t) && bolsaDe(frentes, t.frente) === bolsa
      && aDia(t.limite) !== null && aDia(t.empieza) !== null && t.empieza <= fecha)
    .sort((a, b) => diasEntre(b.limite, a.limite))[0] || null;
}

/**
 * La semana de «hoy»: los siete días y, por bolsa, objetivo, hecho y previsto (los bloques de hoy en adelante).
 * Solo propone en los días sin bloques «Estudio:» en el calendario, y nunca en festivo.
 * Sin etapa no hay objetivos ni propuestas: solo lo hecho y lo previsto.
 * «min» es la hora que es, en minutos: de hoy solo cuenta lo que queda.
 * datos: { tareas, frentes, etapas, horario, sesiones, eventos, festivos }
 */
export function semana(datos, hoy, min = 0) {
  const lunes = lunesDe(hoy);
  const dias = DIAS_SEMANA.map((_, i) => dia(sumarDias(lunes, i), datos.horario, datos.eventos, datos.festivos, datos.frentes));
  const etapa = etapaActual(datos.etapas, datos.tareas, hoy);
  const sesiones = datos.sesiones.filter((s) => s.fecha >= lunes && s.fecha <= dias[6].fecha && s.minutos > 0);
  const sumar = (lista) => lista.reduce((s, x) => s + (x.minutos || 0), 0);
  const futuros = dias.filter((d) => d.fecha >= hoy).flatMap((d) => d.plan);

  const nombres = [...new Set(datos.etapas.flatMap((e) => Object.keys(e.horas)))];
  const bolsas = nombres.map((nombre) => {
    const objetivo = etapa ? Math.round((Number(etapa.horas[nombre]) || 0) * 60) : 0;
    const hecho = sumar(sesiones.filter((s) => bolsaDe(datos.frentes, s.frente) === nombre));
    const previsto = sumar(futuros.filter((p) => p.bolsa === nombre));
    return { nombre: nombre, objetivo: objetivo, hecho: hecho, previsto: previsto, falta: Math.max(0, objetivo - hecho - previsto) };
  }).filter((b) => b.objetivo || b.hecho || b.previsto);

  const quedan = bolsas.map((b) => ({ nombre: b.nombre, minutos: b.falta }));
  dias.forEach((d) => {
    d.propuesta = [];
    d.hecho = sumar(sesiones.filter((s) => s.fecha === d.fecha));
    if (d.fecha === hoy && min && d.cabe) {
      if (d.huecos) d.huecos = d.huecos.map(([a, b]) => [aHora(Math.max(aMinutos(a), min)), b]).filter(([a, b]) => aMinutos(b) - aMinutos(a) >= MIN_HUECO);
      d.cabe = Math.min(d.estudio, d.huecos ? d.huecos.reduce((s, [a, b]) => s + aMinutos(b) - aMinutos(a), 0) : 1440 - min);
    }
    if (d.fecha < hoy || d.festivo || d.descanso || d.plan.length || !d.cabe) return;
    let libre = Math.min(d.cabe, d.estudio - d.hecho);
    while (libre >= MIN_PROPUESTA) {
      const mayor = quedan.reduce((a, b) => (b.minutos > a.minutos ? b : a), { minutos: 0 });
      const minutos = Math.min(libre, mayor.minutos, MAX_SEGUIDO);
      if (minutos < MIN_PROPUESTA) break;
      const tarea = tareaPara(datos.tareas, mayor.nombre, d.fecha, datos.frentes);
      d.propuesta.push({ bolsa: mayor.nombre, minutos: minutos, tarea: tarea ? tarea.id : null });
      mayor.minutos -= minutos;
      libre -= minutos;
    }
  });

  return {
    lunes: lunes, etapa: etapa ? etapa.etapa : null, dias: dias, bolsas: bolsas,
    sinBolsa: futuros.filter((p) => p.bolsa === null || p.minutos === null).map((p) => p.texto),
  };
}

/** De dónde sale lo que se propone para un día de semana(), o por qué no se propone nada. */
export function porQue(d) {
  const h = (x) => x.replace(/^0/, '');
  if (d.festivo || d.descanso) return 'Es festivo o vacaciones: no se propone nada.';
  if (d.plan.length) return 'Ya tiene estudio en el calendario: no se propone más.';
  if (d.falta) return `Falta ${d.falta} en la hoja, así que no se calcula.`;
  if (!d.estudio) return 'Tu Horario pone 0 horas de estudio este día.';
  const maximo = `tu Horario pone ${duracionLarga(d.estudio)} de estudio`;
  const partes = [];
  if (!d.huecos) partes.push(`Día sin trabajo: ${maximo}.`);
  else {
    partes.push(`Sales a las ${h(d.cuenta.salida)}, tardas ${duracionLarga(d.cuenta.vuelta)} en llegar a casa y paras a las ${h(d.cuenta.tope)}.`);
    if (d.cuenta.comida) partes.push('Del descanso entre turnos se quita una hora para comer.');
    partes.push(d.huecos.length ? `Quitando las citas, queda libre de ${d.huecos.map(([a, b]) => `${h(a)} a ${h(b)}`).join(' y de ')}, y ${maximo}.` : 'No queda ningún hueco de media hora o más.');
  }
  if (d.hecho) partes.push(`Ya has apuntado ${duracionLarga(d.hecho)}.`);
  if (!d.propuesta.length && d.cabe) partes.push(Math.min(d.cabe, d.estudio - d.hecho) < MIN_PROPUESTA ? 'Queda menos de una hora: no se propone nada.' : 'No falta una hora de nada: el objetivo está repartido.');
  return partes.join(' ');
}

/* =====================================================================
 * Voz: de los datos que devuelve el modelo a algo que se pueda confirmar.
 * El modelo solo entiende la frase. Aquí se comprueba todo, se busca de qué evento hablas y, si falta algo, se deja vacío.
 * ===================================================================== */

const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'mi', 'mis', 'con', 'en', 'al', 'lo', 'que', 'por', 'para']);
const palabras = (t) => sinTildes(t).split(/[^a-z0-9]+/).filter((x) => x && !VACIAS.has(x));

/** Todas las palabras buscadas tienen que estar en el texto; vale que cambie el final («reunión», «reuniones»). */
function coincide(busca, texto) {
  const de = palabras(texto);
  const que = palabras(busca);
  return que.length > 0 && que.every((q) => de.some((t) => t === q || (q.length >= 4 && t.length >= 4 && (t.startsWith(q.slice(0, 6)) || q.startsWith(t.slice(0, 6))))));
}

const horaValida = (h) => (aMinutos(h) !== null && aMinutos(h) < 1440 ? aHora(aMinutos(h)) : '');
const fechaValida = (f) => (aDia(f) !== null ? f : '');
const enUnDia = (min) => aHora(((min % 1440) + 1440) % 1440);

/** ¿La frase dice si es por la mañana o por la tarde? Si no, la hora es una suposición y hay que decirlo. */
export function horaDudosa(frase) {
  const t = sinTildes(frase);
  return !/\b(de|por) la (manana|tarde|noche|madrugada)\b|\bmediodia\b|\bmedianoche\b|\b(1[3-9]|2[0-3])([:.]\d\d)?\b|\b(trece|catorce|quince|dieciseis|diecisiete|dieciocho|diecinueve|veinte|veintiuna|veintidos|veintitres)\b/.test(t);
}

/** Eventos a los que puede referirse: por palabras y, si se ha dicho, por el día en el que están. */
function buscarEventos(busca, enFecha, eventos, hoy) {
  const esDeTrabajo = palabras(busca).some((x) => ['turno', 'trabajo', 'laborable', 'jornada'].includes(x));
  return eventos
    .filter((e) => (esDeTrabajo ? esTurno(e) || coincide(busca, e.titulo) : coincide(busca, e.titulo)))
    .filter((e) => (enFecha ? e.fecha <= enFecha && enFecha <= (e.fechaFin || e.fecha) : (e.fechaFin || e.fecha) >= hoy))
    .sort((a, b) => (a.fecha + (a.inicio || '')).localeCompare(b.fecha + (b.inicio || '')));
}

/** Lo que se ha dicho, aplicado sobre el evento que ya existe. Lo que no se ha dicho se queda como estaba. */
function conCambios(e, i) {
  const n = { ...e };
  const fecha = fechaValida(i.fecha), inicio = horaValida(i.inicio), fin = horaValida(i.fin);
  if (i.titulo) n.titulo = i.titulo;
  if (fecha) { n.fechaFin = sumarDias(fecha, diasEntre(e.fecha, e.fechaFin)); n.fecha = fecha; }
  if (i.todo_el_dia && !e.todoElDia) return { ...n, fechaFin: n.fecha, todoElDia: true, inicio: null, fin: null };
  if (e.todoElDia && !inicio) return fechaValida(i.fecha_fin) ? { ...n, fechaFin: i.fecha_fin } : n;
  if (!inicio && !fin && !i.minutos && !i.mueve_minutos) return n;
  const dura = i.minutos > 0 ? i.minutos : e.todoElDia ? 60 : (aMinutos(e.fin) - aMinutos(e.inicio) + 1440) % 1440;
  n.todoElDia = false;
  n.inicio = inicio || enUnDia(aMinutos(e.inicio) + (i.mueve_minutos || 0));
  n.fin = fin || enUnDia(aMinutos(n.inicio) + dura);
  n.fechaFin = n.fin < n.inicio ? sumarDias(n.fecha, 1) : n.fecha;
  return n;
}

const NOMBRES_DIA = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];

/**
 * «Borra la cena del sábado» es el sábado que viene, pero a veces el modelo contesta el que ya pasó. Al añadir, cambiar o borrar,
 * si la frase nombra ese día de la semana y no habla del pasado, la fecha pasa a la semana siguiente. Lo ya hecho (horas y tareas) no se toca.
 */
export function corregirDias(i, frase, hoy) {
  if (!['crear', 'turno', 'cambiar', 'borrar'].includes(i.accion)) return i;
  const t = sinTildes(frase).replace(/\bpasado manana\b/g, '');
  if (/\b(pasad[oa]|ultim[oa]|ayer|anteayer|anoche)\b/.test(t)) return i;
  const mover = (f) => {
    const n = fechaValida(f) ? diasEntre(f, hoy) : 0;
    return n >= 1 && n <= 7 && new RegExp(`\\b${NOMBRES_DIA[diaSemana(f)]}\\b`).test(t) ? sumarDias(f, 7) : f;
  };
  return { ...i, fecha: mover(i.fecha), fecha_fin: mover(i.fecha_fin), busca_fecha: mover(i.busca_fecha) };
}

/** Una respuesta grabada un día vale para otro igual de la semana: se mueven sus fechas las mismas semanas. Solo para la demostración. */
export function moverRespuesta(datos, grabada, hoy) {
  const n = diasEntre(grabada, hoy);
  const mover = (f) => (fechaValida(f) ? sumarDias(f, n) : f);
  return { ...datos, fecha: mover(datos.fecha), fecha_fin: mover(datos.fecha_fin), busca_fecha: mover(datos.busca_fecha) };
}

/**
 * Qué enseñar después de dictar. Nada se guarda aquí. Devuelve uno de estos:
 *  { tipo: 'ficha', antes: evento o null, evento, dudas }   abrir la ficha con la propuesta
 *  { tipo: 'borrar', evento } · { tipo: 'horas', frente, minutos, fecha } · { tipo: 'tarea', tarea }   pedir confirmación
 *  { tipo: 'elegir', opciones: [{ texto, propuesta }] }     hay varios parecidos: elige la persona
 *  { tipo: 'nada', mensaje }                                no se ha entendido o no se encuentra
 */
export function propuestaDeVoz(dicho, frase, datos, hoy) {
  const i = corregirDias(dicho, frase, hoy);
  const nada = (mensaje) => ({ tipo: 'nada', mensaje });
  const dudas = [];
  const avisarHora = (h) => { if (h && horaDudosa(frase)) dudas.push(`He entendido las ${h.replace(/^0/, '')}. Cámbialo si no es esa hora.`); };
  const cuando = (e) => fechaCorta(e.fecha, hoy) + (e.inicio ? ', ' + e.inicio.replace(/^0/, '') : '');
  const unoOElegir = (lista, texto, hacer) => (lista.length === 1 ? hacer(lista[0])
    : { tipo: 'elegir', opciones: lista.slice(0, 6).map((x) => ({ texto: texto(x), propuesta: hacer(x) })) });
  const fecha = fechaValida(i.fecha), inicio = horaValida(i.inicio), fin = horaValida(i.fin);

  if (i.accion === 'crear') {
    const titulo = String(i.titulo || '').trim().slice(0, 200);
    if (!titulo) dudas.push('No he entendido qué es.');
    if (!fecha) dudas.push('No has dicho el día.');
    if (i.todo_el_dia) {
      const hasta = fechaValida(i.fecha_fin);
      return { tipo: 'ficha', antes: null, dudas, evento: { titulo, fecha, fechaFin: hasta > fecha ? hasta : fecha, todoElDia: true, inicio: null, fin: null } };
    }
    if (!inicio) dudas.push('No has dicho la hora.');
    avisarHora(inicio);
    const acaba = fin || (inicio ? enUnDia(aMinutos(inicio) + (i.minutos > 0 ? i.minutos : 60)) : '');
    if (inicio && !fin && !(i.minutos > 0)) dudas.push('No has dicho cuánto dura: he puesto 1 h.');
    return { tipo: 'ficha', antes: null, dudas, evento: { titulo, fecha, fechaFin: fecha && acaba < inicio ? sumarDias(fecha, 1) : fecha, todoElDia: false, inicio, fin: acaba } };
  }

  if (i.accion === 'turno') {
    if (!fecha) return nada('No he entendido de qué día es el turno.');
    if (!inicio && !fin) return nada('No he entendido las horas del turno.');
    const d = dia(fecha, datos.horario, datos.eventos, datos.festivos);
    avisarHora(fin || inicio);
    if (d.turnos.length) {
      return unoOElegir(d.turnos, (t) => `Turno de ${t.inicio} a ${t.fin}`, (t) => ({ tipo: 'ficha', antes: t, dudas, evento: { ...t, inicio: inicio || t.inicio, fin: fin || t.fin } }));
    }
    const normal = d.trabajo;
    const de = inicio || (normal.length ? normal[0][0] : ''), a = fin || (normal.length ? normal[normal.length - 1][1] : '');
    if (!de || !a) dudas.push('Ese día no tienes turno normal: falta una hora.');
    return { tipo: 'ficha', antes: null, dudas, turno: true, evento: { titulo: 'LABORABLE', fecha, fechaFin: fecha, todoElDia: false, inicio: de, fin: a } };
  }

  if (i.accion === 'cambiar' || i.accion === 'borrar') {
    const en = fechaValida(i.busca_fecha);
    const lista = buscarEventos(i.busca, en, datos.eventos, hoy);
    if (!lista.length) return nada(i.busca ? `No encuentro «${i.busca}»${en ? ' el ' + fechaCorta(en, hoy) : ' en las próximas semanas'}.` : 'No he entendido de qué evento hablas.');
    const texto = (e) => `${e.titulo}, ${cuando(e)}`;
    if (i.accion === 'borrar') return unoOElegir(lista, texto, (evento) => ({ tipo: 'borrar', evento }));
    avisarHora(inicio || fin);
    return unoOElegir(lista, texto, (antes) => {
      const evento = conCambios(antes, i);
      const igual = JSON.stringify(evento) === JSON.stringify(antes);
      return { tipo: 'ficha', antes, evento, dudas: igual ? ['No he entendido qué quieres cambiar.'] : dudas };
    });
  }

  if (i.accion === 'horas') {
    const el = fecha || hoy;
    if (!bolsaDe(datos.frentes, i.frente)) {
      const uno = datos.frentes.find((f) => f.frente && f.bolsa);
      return nada('No he entendido de qué son las horas.' + (uno ? ` Di, por ejemplo: «apunta una hora de ${uno.frente}».` : ' En la pestaña Frentes no hay ninguno con bolsa de horas.'));
    }
    if (!(Number.isInteger(i.minutos) && i.minutos >= 5 && i.minutos <= 720)) return nada('No he entendido cuánto tiempo ha sido.');
    if (el > hoy || el < sumarDias(hoy, -31)) return nada('Solo se apuntan horas de hoy o del último mes.');
    return { tipo: 'horas', frente: i.frente, minutos: i.minutos, fecha: el };
  }

  if (i.accion === 'tarea') {
    const lista = datos.tareas.filter((t) => t.id && abierta(t) && coincide(i.busca, t.tarea)).sort(porLimite);
    if (!lista.length) return nada(i.busca ? `No encuentro ninguna tarea pendiente con «${i.busca}».` : 'No he entendido qué tarea es.');
    return unoOElegir(lista, (t) => t.tarea, (tarea) => ({ tipo: 'tarea', tarea }));
  }
  return nada('No he entendido qué quieres hacer.');
}
