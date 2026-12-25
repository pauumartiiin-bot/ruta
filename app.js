/* global tema */
// Pantallas de «Ruta». Las reglas están en reglas.js; aquí se pide, se guarda la última lectura, se pinta y se envían los cambios.
import * as R from './reglas.js?v=1';
import { paisaje } from './paisaje.js?v=1';

// En GitHub Pages todas las webs de una cuenta comparten almacenamiento: por eso las claves empiezan por «ruta_».
const CLAVE = 'ruta_clave';
const CACHE = 'ruta_datos';
const URL_API = 'ruta_url';
const consulta = new URLSearchParams(location.search);
// En el ordenador, la app habla con el Google simulado de tests/servidor.js y no hace falta la dirección.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const HORA = consulta.get('hora');   // solo con ?demo: ver la app como si fuera otra hora u otro día
const hoyMadrid = () => (DEMO && consulta.get('dia')) || R.hoyEnMadrid();
const FRENTE = 'ruta_frente';
const PANTALLAS = { hoy: pintarHoy, calendario: pintarCalendario, ruta: pintarRuta, frentes: pintarFrentes };
const MENSAJES = {
  clave: 'La clave está completa, pero no es la última que creaste. Si ejecutaste «crearClave» más de una vez, solo vale la última.',
  rechazado: '',
  entrada: 'La app y Apps Script no se entienden. Publica una versión nueva en Apps Script.',
  interno: 'Apps Script ha fallado. Prueba otra vez.'
};

const $ = (id) => document.getElementById(id);
let datos = null;
let pidiendo = false;
let fallo = '';
let diaPintado = '';
let otroTramo = null;          // calendario fuera de las semanas que ya se han leído
let cambios = 0;               // cuántos cambios se han enviado: una lectura empezada antes ya no vale
let enCola = 0;
let cola = Promise.resolve();  // los cambios van de uno en uno y en orden
const cal = { dia: '', vista: 'mes' };

/* ---------- Almacenamiento (puede fallar en modo privado) ---------- */

const memoria = {};
function leer(k) { try { return localStorage.getItem(k) ?? memoria[k] ?? null; } catch { return memoria[k] ?? null; } }
function escribir(k, v) {
  memoria[k] = v;
  try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* sigue solo en esta sesión */ }
}

/** Quien llega sin clave ve la demostración. «Usar mi hoja» lleva a ?entrar, donde se escriben la dirección y la clave. */
const DEMO = consulta.has('demo') || !(leer(CLAVE) || consulta.has('entrar'));

/* ---------- Datos ---------- */

async function pedir(accion, params = {}) {
  if (DEMO) {
    const d = (await import('./datos_demo.js?v=1')).datosDemo(hoyMadrid());
    return accion === 'leer' ? d : accion === 'eventos' ? { eventos: d.eventos, festivos: d.festivos, ...params } : {};
  }
  const direccion = LOCAL ? '/api' : leer(URL_API);
  if (!direccion) { const err = new Error('Falta la dirección de Apps Script. Escríbela otra vez.'); err.clave = true; throw err; }
  let r;
  try {
    // text/plain evita la consulta previa de CORS, que Apps Script no contesta.
    const res = await fetch(direccion, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ t: leer(CLAVE), accion, ...params }), signal: AbortSignal.timeout(30000)
    });
    r = await res.json();
  } catch {
    throw new Error('No hay respuesta de Google. Comprueba la conexión.');
  }
  if (!r.ok) {
    const err = new Error([MENSAJES[r.error] ?? MENSAJES.interno, r.mensaje].filter(Boolean).join(' '));
    err.clave = r.error === 'clave';
    throw err;
  }
  return r;
}

async function actualizar() {
  if (pidiendo) return;
  pidiendo = true;
  fallo = '';
  pintarEstado();
  try {
    let nuevos, version;
    do {   // si mientras se leía has cambiado algo, esa lectura ya es vieja: se repite
      await cola;
      version = cambios;
      const lunes = R.lunesDe(hoyMadrid());
      nuevos = await pedir('leer', { desde: R.sumarDias(lunes, -7), hasta: R.sumarDias(lunes, 41) });
    } while (version !== cambios);
    const iguales = datos && JSON.stringify({ ...datos, leido: 0 }) === JSON.stringify({ ...nuevos, leido: 0 });
    datos = nuevos;
    otroTramo = null;
    guardarLectura();
    if (!iguales) pintar();   // si no ha cambiado nada, no se cierra lo que tengas abierto
  } catch (err) {
    fallo = err.message;
    if (err.clave) olvidar();
  } finally {
    pidiendo = false;
    pintarEstado();
  }
}

function guardarLectura() { if (!DEMO) escribir(CACHE, JSON.stringify(datos)); }

/** Se ve al momento y se envía detrás. Si falla, se vuelve atrás y se lee otra vez la hoja: es ella la que manda. */
function cambiar({ accion, params, hacer, quitar, texto, deshacer }) {
  cambios++;
  enCola++;
  hacer();
  guardarLectura();
  pintar();
  avisar(texto, deshacer);
  cola = cola.then(() => pedir(accion, params)).then((r) => {
    if (!r.evento || enCola > 1) return;   // si hay otro cambio detrás, manda el último
    ponerEvento(r.evento);
    guardarLectura();
  }).catch((err) => {
    quitar();
    guardarLectura();
    pintar();
    avisar('No se ha guardado. ' + err.message, null, true);
    if (err.clave) olvidar(); else setTimeout(actualizar);
  }).finally(() => { enCola--; pintarEstado(); });
  pintarEstado();
}

function marcar(id, estado, conDeshacer = true) {
  const t = datos.tareas.find((x) => x.id === id);
  if (!t || t.estado === estado) return;
  const antes = t.estado;
  const poner = (e) => { const x = datos.tareas.find((y) => y.id === id); if (x) x.estado = e; };
  cambiar({
    accion: 'estado', params: { id, estado, antes }, hacer: () => poner(estado), quitar: () => poner(antes),
    texto: conDeshacer ? (estado === 'Hecha' ? 'Hecha: ' : estado + ': ') + t.tarea : 'Deshecho',
    deshacer: conDeshacer ? () => marcar(id, antes, false) : null
  });
}

function apuntar(frente, minutos, fecha = hoyMadrid()) {
  const s = { id: 'S-' + Date.now().toString(36) + '-' + crypto.randomUUID().slice(0, 8), fecha, frente, minutos, tarea: '' };
  const poner = () => datos.sesiones.push(s);
  const quitar = () => { datos.sesiones = datos.sesiones.filter((x) => x.id !== s.id); };
  cambiar({
    accion: 'sesion', params: s, hacer: poner, quitar, texto: `${duracion(minutos)} de ${frente}, apuntado`,
    deshacer: () => cambiar({ accion: 'borrar_sesion', params: { id: s.id }, hacer: quitar, quitar: poner, texto: 'Deshecho' })
  });
}

/* ---------- Cambios en el calendario ---------- */

const enTramos = (fn) => [datos, otroTramo].forEach((t) => { if (t) t.eventos = fn(t.eventos); });
const quitarEvento = (id) => enTramos((l) => l.filter((x) => x.id !== id));
const ponerEvento = (ev) => enTramos((l) => [...l.filter((x) => x.id !== ev.id), ev]);
const buscarEvento = (id) => [datos, otroTramo].flatMap((t) => (t ? t.eventos : [])).find((x) => x.id === id);
const loVisto = ({ id, titulo, fecha, fechaFin, inicio, fin, todoElDia }) => ({ id, titulo, fecha, fechaFin, inicio, fin, todoElDia });

function crearEvento(ev) {
  cambiar({
    accion: 'crear_evento', params: loVisto(ev), hacer: () => ponerEvento(ev), quitar: () => quitarEvento(ev.id), texto: 'Añadido: ' + ev.titulo,
    deshacer: () => cambiar({ accion: 'borrar_evento', params: { id: ev.id, antes: loVisto(ev) }, hacer: () => quitarEvento(ev.id), quitar: () => ponerEvento(ev), texto: 'Deshecho' })
  });
}

function cambiarEvento(antes, ev, conDeshacer = true) {
  cambiar({
    accion: 'cambiar_evento', params: { ...loVisto(ev), antes: loVisto(antes) }, hacer: () => ponerEvento(ev), quitar: () => ponerEvento(antes),
    texto: conDeshacer ? 'Cambiado: ' + ev.titulo : 'Deshecho', deshacer: conDeshacer ? () => cambiarEvento(ev, antes, false) : null
  });
}

function borrarEvento(ev) {
  cambiar({
    accion: 'borrar_evento', params: { id: ev.id, antes: loVisto(ev) }, hacer: () => quitarEvento(ev.id), quitar: () => ponerEvento(ev), texto: 'Borrado: ' + ev.titulo,
    deshacer: () => cambiar({ accion: 'restaurar_evento', params: { id: ev.id }, hacer: () => ponerEvento(ev), quitar: () => quitarEvento(ev.id), texto: 'Deshecho' })
  });
}

function olvidar() {
  escribir(CLAVE, null);
  escribir(CACHE, null);
  datos = null;
  otroTramo = null;
  pintar();
}

/* ---------- Piezas ---------- */

/** Crea un elemento. El texto entra siempre como texto, nunca como HTML: lo que haya en la hoja no puede ejecutarse. */
function el(etiqueta, clase, ...hijos) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  e.append(...hijos.filter((h) => h !== null && h !== undefined && h !== ''));
  return e;
}

/** Un desplegable que recuerda si estaba abierto cuando la pantalla se vuelve a pintar. */
function desplegable(clave, abierto, clase, ...hijos) {
  const d = el('details', clase, ...hijos);
  d.dataset.k = clave;
  d.open = abiertos.get(clave) ?? abierto;
  return d;
}
const abiertos = new Map();

/** Cada frente tiene su color, siempre el mismo: sale de su puesto en la hoja. El rojo queda libre para lo atrasado. */
const MATICES = [255, 62, 305, 160, 205, 95, 345, 130, 230, 280];
const frentesDe = () => [...new Set(datos.tareas.map((t) => t.frente))];
const matiz = (frente) => MATICES[Math.max(0, frentesDe().indexOf(frente)) % MATICES.length];
/** El color de un bloque de estudio: el del frente que se llama igual o, si la bolsa reúne varios, el del primero. */
const matizDeBolsa = (bolsa) => { const f = frentesDe().find((x) => x === bolsa) || frentesDe().find((x) => R.bolsaDe(datos.frentes, x) === bolsa); return f ? matiz(f) : null; };
function conMatiz(e, m) { if (m !== null && m !== undefined) { e.style.setProperty('--h', m); e.classList.add('color'); } return e; }

function icono(nombre) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#i-' + nombre);
  s.append(u);
  s.setAttribute('aria-hidden', 'true');
  return s;
}

const horas = (h) => (h ? h.toLocaleString('es-ES') + ' h' : '');
const duracion = (min) => (min > 0 && min < 60 ? min + ' min' : (min / 60).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' h');
const hora = (h) => h.replace(/^0/, '');
const mayuscula = (t) => t[0].toUpperCase() + t.slice(1);
const cuenta = (a) => `${a.hechas} de ${a.total} ${a.total === 1 ? 'tarea hecha' : 'tareas hechas'}`;

function progreso(valor, maximo, etiqueta) {
  const p = el('progress', 'avance');
  p.max = maximo || 1;
  p.value = Math.min(valor, p.max);
  p.setAttribute('aria-label', etiqueta);
  return p;
}
const barraDe = (a) => progreso(a.hechas, a.total, cuenta(a));

function boton(clase, texto, alPulsar) {
  const b = el('button', clase, texto);
  b.type = 'button';
  b.addEventListener('click', alPulsar);
  return b;
}

/** El círculo que marca una tarea como hecha (o la vuelve a abrir). */
function casilla(t) {
  const hecha = t.estado === 'Hecha';
  const b = boton('casilla', '', () => marcar(t.id, hecha ? 'Pendiente' : 'Hecha'));
  b.setAttribute('role', 'checkbox');
  b.setAttribute('aria-checked', String(hecha));
  b.setAttribute('aria-label', 'Hecha: ' + t.tarea);
  return b;
}

function enlaceSeguro(url) {
  try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''; } catch { return ''; }
}

function filaTarea(t, hoy, { frente = true } = {}) {
  const tarde = R.abierta(t) && t.limite && t.limite < hoy;
  const cuando = R.abierta(t) ? R.cuandoVence(t, hoy) : t.estado;
  const meta = el('span', 'menor', el('span', tarde ? 'tarde' : '', cuando));
  const resto = [t.estado === 'En curso' ? 'en curso' : '', horas(t.horas), frente ? t.frente : ''].filter(Boolean);
  if (resto.length) meta.append(', ' + resto.join(', '));
  const texto = el('span', 'textos', el('span', 'nombre', t.tarea), meta);
  const url = enlaceSeguro(t.enlace);
  const marca = t.id && t.estado !== 'Aplazada' ? casilla(t) : null;
  const li = conMatiz(el('li', 'tarea' + (R.abierta(t) ? '' : ' cerrada'), marca), matiz(t.frente));
  if (!t.nota && !url) { li.append( el('div', 'linea', texto)); return li; }
  const det = desplegable('t:' + t.id, false, '', el('summary', 'linea', texto));
  const dentro = el('div', 'detalle', t.nota ? el('p', '', t.nota) : null);
  if (url) {
    const a = el('a', 'boton', 'Abrir ' + new URL(url).hostname.replace(/^www\./, ''));
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    dentro.append(a);
  }
  det.append(dentro);
  li.append(det);
  return li;
}

function bloque(titulo, tareas, hoy) {
  if (!tareas.length) return null;
  return el('section', '', el('h2', '', titulo), el('ul', 'lista', ...tareas.map((t) => filaTarea(t, hoy))));
}

/* ---------- Pantallas ---------- */

let verTodas = false;

function pintarHoy(hoy) {
  const d = R.dia(hoy, datos.horario, datos.eventos, datos.festivos, datos.frentes);
  const min = ahoraEnMadrid();
  return [tarjetaAhora(d, min), todoElDia(d, hoy), lineaDeHoy(d, min), paraHoy(hoy), tiempoDeHoy(hoy)];
}

/** Lo primero que se ve: qué estás haciendo y cuánto queda. */
function tarjetaAhora(d, min) {
  const a = R.ahora(R.tramosDe(d), min);
  let arriba, grande, abajo = '', llevas = null;
  if (a.tipo === 'nada') {
    arriba = d.festivo ? 'Festivo: ' + d.festivo : '';
    grande = d.trabajo.length || a.despues ? 'Libre el resto del día' : 'Hoy no trabajas';
  } else if (a.tipo === 'dentro') {
    const { tramo } = a;
    llevas = progreso(min - tramo.de, tramo.hasta - tramo.de, 'Lo que llevas');
    grande = R.duracionLarga(a.minutos);
    arriba = tramo.tipo === 'trabajo' ? 'Sales del trabajo en' : mayuscula(tramo.titulo) + ', quedan';
    const vuelta = tramo.tipo === 'trabajo' && a.despues && a.despues.tipo === 'trabajo';
    abajo = 'A las ' + hora(tramo.b) + (vuelta ? `. Vuelves a las ${hora(a.despues.a)}` : '');
  } else {
    arriba = (a.tramo.tipo === 'trabajo' ? 'Entras a trabajar' : mayuscula(a.tramo.titulo)) + ' en';
    grande = R.duracionLarga(a.minutos);
    abajo = 'A las ' + hora(a.tramo.a);
  }
  return el('section', 'ahora-mismo', arriba ? el('p', '', arriba) : null, el('p', 'grande', grande), abajo ? el('p', '', abajo) : null, llevas,
    d.falta ? el('p', '', 'Falta ' + d.falta + ' para calcular tu hueco.') : null);
}

/** Lo de hoy que no tiene hora: citas de todo el día y lo que toca estudiar, con la tarea que le corresponde. */
function todoElDia(d, hoy) {
  const filas = [
    ...d.citas.filter((c) => !(c.inicio && c.fecha === c.fechaFin)).map((c) => filaDia(c.titulo, 'Todo el día', c.id, null)),
    ...d.plan.filter((p) => !p.inicio).map((p) => filaDia(mayuscula(p.texto), [p.minutos ? R.duracionLarga(p.minutos) : '', siguienteDe(p.bolsa, hoy)].filter(Boolean).join('. '), p.id, matizDeBolsa(p.bolsa))),
  ];
  return filas.length ? el('section', '', el('h2', '', 'Para hacer hoy, sin hora'), el('ul', 'sin-hora', ...filas)) : null;
}
function filaDia(titulo, sub, id, m) {
  const b = boton('ficha-dia', '', () => abrirFicha(buscarEvento(id)));
  b.append(el('span', 'nombre', titulo), sub ? el('span', 'menor', sub) : '');
  return conMatiz(el('li', '', b), m);
}
function siguienteDe(bolsa, hoy) {
  const t = bolsa && R.tareaPara(datos.tareas, bolsa, hoy, datos.frentes);
  return t ? 'Te toca: ' + t.tarea : '';
}

/** Lo que queda de día, en una línea que empieza ahora. Lo que ya ha pasado se recoge en un renglón. */
function lineaDeHoy(d, min) {
  const linea = R.lineaDelDia(d);
  const quedan = linea.filter((t) => t.hasta > min), pasado = linea.filter((t) => t.hasta <= min && t.tipo !== 'libre');
  if (!quedan.length && !pasado.length) return null;
  const paso = (t) => {
    const libre = t.tipo === 'libre';
    const desde = Math.max(t.de, libre ? min : 0);
    const sub = libre ? R.duracionLarga(t.hasta - desde) : [`Hasta las ${hora(t.b)}`, t.lugar, t.tipo === 'estudio' ? siguienteDe(t.bolsa, d.fecha) : ''].filter(Boolean).join('. ');
    const cuerpo = t.id ? boton('cuerpo', '', () => abrirFicha(buscarEvento(t.id))) : el('div', 'cuerpo');
    cuerpo.append(el('span', 'nombre', t.tipo === 'estudio' ? mayuscula(t.titulo) : t.titulo), el('span', 'menor', sub));
    const li = el('li', t.tipo + (t.de <= min ? ' dentro' : ''), el('span', 'cuando', t.de <= min ? 'Ahora' : hora(t.a)), cuerpo);
    return t.tipo === 'estudio' ? conMatiz(li, matizDeBolsa(t.bolsa)) : li;
  };
  const antes = pasado.length ? desplegable('pasado', false, 'pasado', el('summary', '', `Ya ha pasado (${pasado.length})`),
    el('ul', '', ...pasado.map((t) => el('li', '', `${hora(t.a)} – ${hora(t.b)}  ${mayuscula(t.titulo)}`)))) : null;
  return el('section', '', el('h2', '', 'Lo que queda de día'), antes,
    quedan.length ? el('ol', 'linea-dia', ...quedan.map(paso)) : el('p', 'vacio', 'Nada más en el calendario.'));
}

function paraHoy(hoy) {
  const v = R.vistaHoy(datos, hoy);
  const todas = [...v.atrasadas, ...v.vencenHoy];
  const cab = el('h2', '', 'Tareas para hoy');
  if (!todas.length) {
    return el('section', '', cab, el('p', 'vacio', 'Nada vence hoy.' + (v.siguiente ? ` Lo próximo: ${v.siguiente.tarea}. ${R.cuandoVence(v.siguiente, hoy)}.` : '')));
  }
  const ver = verTodas ? todas : todas.slice(0, 3);
  const resto = todas.length - 3;
  return el('section', '', cab, el('ul', 'lista', ...ver.map((t) => filaTarea(t, hoy))),
    resto > 0 ? boton('ver-mas', verTodas ? 'Ver menos' : resto === 1 ? 'Ver la otra' : `Ver las otras ${resto}`, () => { verTodas = !verTodas; pintar(); }) : null);
}

/** Apuntar tiempo sin salir de «Hoy». El objetivo de la semana está en cada frente. */
function tiempoDeHoy(hoy) {
  const frentes = frentesDe().filter((f) => R.bolsaDe(datos.frentes, f)).sort((a, b) => a.localeCompare(b, 'es'));
  if (!frentes.length) return null;
  const min = datos.sesiones.filter((s) => s.fecha === hoy).reduce((n, s) => n + s.minutos, 0);
  const sel = el('select', '', ...frentes.map((f) => el('option', '', f)));
  sel.id = 'frente';
  sel.setAttribute('aria-label', 'Frente');
  if (frentes.includes(leer(FRENTE))) sel.value = leer(FRENTE);
  sel.addEventListener('change', () => escribir(FRENTE, sel.value));
  return el('section', '', el('div', 'fila-titulo', el('h2', '', 'Tiempo dedicado hoy'), el('span', 'cuenta', R.duracionLarga(min))),
    el('div', 'apunte', sel, boton('suave', '+30 min', () => apuntar(sel.value, 30)), boton('suave', '+1 h', () => apuntar(sel.value, 60))));
}

/** Lo del día en líneas «cuándo, qué». Lo que no tiene hora va primero. */
function lineasDe(d) {
  const l = [];
  if (d.festivo) l.push(['', 'Festivo: ' + d.festivo, '']);
  d.trabajo.forEach(([a, b], i) => l.push([hora(a) + ' – ' + hora(b), 'Trabajo', 'es-trabajo', d.turnos[i] && d.turnos[i].id]));
  d.citas.forEach((c) => l.push([c.inicio && c.fecha === c.fechaFin ? hora(c.inicio) + ' – ' + hora(c.fin) : 'Todo el día', c.titulo, 'es-cita', c.id]));
  d.plan.forEach((p) => l.push([p.inicio ? hora(p.inicio) + ' – ' + hora(p.fin) : p.minutos ? duracion(p.minutos) : 'Sin hora',
    'Estudio: ' + p.texto, 'es-estudio', p.id, matizDeBolsa(p.bolsa)]));
  const peso = (x) => (/^\d+:/.test(x[0]) ? R.aMinutos(x[0].split(' ')[0]) : /^\d/.test(x[0]) ? 9999 : -1);
  return l.sort((a, b) => peso(a) - peso(b));
}

function listaDia(d) {
  return el('ul', 'agenda', ...lineasDe(d).map(([cuando, que, clase, id, m]) => {
    const li = conMatiz(el('li', clase), m ?? null);
    const dentro = [el('span', 'cuando', cuando), el('span', 'nombre', que)];
    if (!id) { li.append(...dentro); return li; }
    const b = boton('abrir', '', () => abrirFicha(buscarEvento(id)));
    b.append(...dentro);
    li.append(b);
    return li;
  }));
}

/** Cuánto tiempo libre hay de verdad. Si falta un dato se dice; no se calcula. */
function textoHueco(d) {
  if (d.falta) return ['Falta ' + d.falta + ' para calcular tu hueco.', true];
  if (d.noCabe) return [`No cabe: tienes previsto ${duracion(d.previsto)} y hay sitio para ${duracion(d.cabe)}.`, true];
  if (!d.cabe) return ['No hay horas de estudio este día.', false];
  if (!d.huecos) return [`Día sin horario: ${duracion(d.cabe)} para estudiar.`, false];
  return [`Libre de ${d.huecos.map(([a, b]) => hora(a) + ' a ' + hora(b)).join(' y de ')}. ${duracion(d.cabe)} para estudiar.`, false];
}

function parrafoHueco(d) {
  const [texto, mal] = textoHueco(d);
  return el('p', 'menor' + (mal ? ' tarde' : ''), texto);
}

/* ---------- Calendario ---------- */

const conFormato = (f, o) => new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', ...o }).format(new Date(f + 'T00:00:00Z')).replace(',', '');

/** El tramo del calendario que contiene esos días (una semana, si no se dice otra cosa), o null si hay que pedirlo. */
function tramoDe(lunes, dias = 7) {
  return [datos, otroTramo].find((t) => t && t.desde <= lunes && R.sumarDias(lunes, dias - 1) <= t.hasta) || null;
}

let pidiendoTramo = '';
async function pedirTramo(lunes) {
  if (pidiendoTramo === lunes) return;
  pidiendoTramo = lunes;
  try {
    let version;
    do {   // como en actualizar(): si cambias algo mientras se lee, se lee otra vez
      await cola;
      version = cambios;
      otroTramo = await pedir('eventos', { desde: R.sumarDias(lunes, -14), hasta: R.sumarDias(lunes, 48) });
    } while (version !== cambios);
    pidiendoTramo = '';
    if (pantallaActual() === 'calendario') pintar();
  } catch (err) {
    pidiendoTramo = '';
    if (err.clave) olvidar();
    avisar(err.message, null, true);
  }
}

function verDia(f, vista = cal.vista) { cal.dia = f; cal.vista = vista; pintar(); }

const VISTAS = [['mes', 'Mes'], ['semana', 'Semana'], ['dia', 'Día']];

function pintarCalendario(hoy) {
  if (!cal.dia) cal.dia = hoy;
  const { vista } = cal;
  const mes = R.rejillaDelMes(cal.dia);
  const lunes = vista === 'mes' ? mes.lunes : R.lunesDe(cal.dia);
  const cuantos = vista === 'mes' ? mes.semanas * 7 : 7;
  const tramo = tramoDe(lunes, cuantos);
  if (!tramo) pedirTramo(lunes);
  const dias = tramo ? Array.from({ length: cuantos }, (_, n) => R.dia(R.sumarDias(lunes, n), datos.horario, tramo.eventos, tramo.festivos, datos.frentes)) : null;

  const elegir = el('div', 'elegir tres', ...VISTAS.map(([v, t]) => {
    const b = boton('', t, () => verDia(cal.dia, v));
    b.setAttribute('aria-pressed', String(vista === v));
    return b;
  }));
  const salto = (n) => (vista === 'mes' ? R.sumarMeses(cal.dia, n) : R.sumarDias(cal.dia, vista === 'semana' ? 7 * n : n));
  const flecha = (n, i, etiqueta) => { const b = boton('flecha', '', () => verDia(salto(n))); b.append(icono(i)); b.setAttribute('aria-label', etiqueta + ' ' + { mes: 'mes', semana: 'semana', dia: 'día' }[vista]); return b; };
  const fin = R.sumarDias(lunes, 6);
  const texto = vista === 'mes' ? conFormato(cal.dia, { month: 'long', year: 'numeric' })
    : vista === 'dia' ? conFormato(cal.dia, { weekday: 'long', day: 'numeric', month: 'long' })
      : `${conFormato(lunes, lunes.slice(0, 7) === fin.slice(0, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'short' })} al ${conFormato(fin, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const barra = el('div', 'mover', flecha(-1, 'antes', 'Ir al anterior'), el('h2', '', mayuscula(texto)), flecha(1, 'despues', 'Ir al siguiente'),
    boton('suave', 'Hoy', () => verDia(hoy)), boton('sumar', '+ Añadir', () => nuevoEvento(hoy)));
  if (!dias) return [elegir, barra, el('p', 'vacio', 'Leyendo el calendario…')];
  if (vista === 'mes') return [elegir, barra, vistaMes(dias, hoy), ...elegido(dias.find((d) => d.fecha === cal.dia), hoy)];
  if (vista === 'semana') return [elegir, barra, vistaSemana(dias, hoy), resumenSemana(dias, hoy), repartoSemana(lunes, tramo, hoy)];
  return [elegir, barra, ...vistaDia(dias[R.diaSemana(cal.dia)], hoy)];
}

/** El mes en una rejilla. Cada marca dice qué hay: punto lleno, cita; de color, estudio; aro, vence algo; rombo, hito. */
function vistaMes(dias, hoy) {
  const mes = cal.dia.slice(0, 7);
  const cab = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((l) => el('span', 'letra', l));
  cab.forEach((c) => c.setAttribute('aria-hidden', 'true'));
  return el('div', '', el('div', 'mes', ...cab, ...dias.map((d) => {
    const vence = vencen(d.fecha), hitos = hitosDe(d.fecha), bolsas = [...new Set(d.plan.map((p) => p.bolsa))];
    const marcas = [...hitos.map(() => el('i', 'm-hito')), ...vence.slice(0, 1).map(() => el('i', 'm-vence')),
      ...d.citas.slice(0, 1).map(() => el('i', 'm-cita')), ...bolsas.map((b) => conMatiz(el('i', 'm-estudio'), matizDeBolsa(b)))].slice(0, 4);
    const b = boton('casilla-mes' + (d.fecha.slice(0, 7) === mes ? '' : ' fuera') + (d.fecha === hoy ? ' es-hoy' : '') + (d.trabajo.length ? ' trabaja' : ''), '', () => verDia(d.fecha));
    b.append(el('span', 'numero', String(+d.fecha.slice(8))), el('span', 'marcas', ...marcas));
    b.setAttribute('aria-pressed', String(d.fecha === cal.dia));
    const que = [d.trabajo.length ? 'trabajas' : 'no trabajas', d.citas.length && `${d.citas.length} en la agenda`, d.plan.length && 'estudio', vence.length && 'vence una tarea', hitos.length && 'hito'].filter(Boolean).join(', ');
    b.setAttribute('aria-label', conFormato(d.fecha, { weekday: 'long', day: 'numeric', month: 'long' }) + ': ' + que);
    return b;
  })), el('p', 'leyenda', ...[['m-turno', 'Trabajo'], ['m-libre', 'Día libre'], ['m-cita', 'Cita'], ['m-estudio', 'Estudio'], ['m-vence', 'Vence'], ['m-hito', 'Hito']].map(([c, t]) => el('span', '', el('i', c), t))));
}

/** Debajo del mes: lo del día que has tocado. */
function elegido(d, hoy) {
  const lista = listaDia(d);
  hitosDe(d.fecha).forEach((h) => lista.append(el('li', 'es-hito', el('span', 'cuando', 'Hito'), el('span', 'nombre', h.hito))));
  const tareas = vencen(d.fecha);
  return [el('section', '', el('div', 'fila-titulo', el('h2', '', mayuscula(conFormato(d.fecha, { weekday: 'long', day: 'numeric', month: 'long' }))), boton('discreto', 'Ver por horas', () => verDia(d.fecha, 'dia'))),
    lista.children.length ? lista : el('p', 'vacio', 'Nada este día.'), parrafoHueco(d)),
  tareas.length ? bloque('Vence este día', tareas, hoy) : null];
}

const vencen = (f) => datos.tareas.filter((t) => R.abierta(t) && t.limite === f);
const hitosDe = (f) => datos.hitos.filter((h) => h.fecha === f);

function vistaDia(d, hoy) {
  const conHora = (c) => c.inicio && c.fecha === c.fechaFin;
  const arriba = listaDia({ ...d, trabajo: [], turnos: [], citas: d.citas.filter((c) => !conHora(c)), plan: d.plan.filter((p) => !p.inicio) });
  hitosDe(d.fecha).forEach((h) => arriba.append(el('li', 'es-hito', el('span', 'cuando', 'Hito'), el('span', 'nombre', h.hito))));
  const tareas = vencen(d.fecha);
  return [
    arriba.children.length ? arriba : null,
    horasDelDia(d, hoy) || el('p', 'vacio', 'Nada con hora este día.'),
    parrafoHueco(d),
    tareas.length ? bloque('Vence este día', tareas, hoy) : null
  ];
}

const ahoraEnMadrid = () => (DEMO ? R.aMinutos(HORA) : null) ?? R.aMinutos(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()));
const ALTO_HORA = 40;   // compacto: que el día entero se vea casi de un vistazo

/** Lo que coincide se reparte en columnas: a cada cosa le pone su columna (col) y cuántas hay en su grupo (cols). Vienen en orden. */
function enColumnas(cosas) {
  let grupo = [], finGrupo = -1;
  const cerrar = () => { const n = Math.max(0, ...grupo.map((c) => c.col + 1)); for (const c of grupo) { c.cols = n; c.grupo = grupo; } grupo = []; };
  cosas.forEach((c) => {
    if (c.de >= finGrupo) { cerrar(); finGrupo = -1; }
    c.col = 0;
    while (grupo.some((g) => g.col === c.col && g.hasta > c.de)) c.col++;
    grupo.push(c);
    finGrupo = Math.max(finGrupo, c.hasta);
  });
  cerrar();
  return cosas;
}

/** Las horas del día, de la primera a la última cosa. Lo que coincide se pone en columnas. */
function horasDelDia(d, hoy) {
  const cosas = R.tramosDe(d).map((t) => ({ ...t, abrir: () => (t.id ? abrirFicha(buscarEvento(t.id)) : turnoEspecial(d.fecha, t.a, t.b)) }));
  if (!cosas.length) return null;

  enColumnas(cosas);
  const primera = Math.floor(cosas[0].de / 60);
  const ultima = Math.ceil(Math.max(...cosas.map((c) => c.hasta), ...(d.huecos || []).map((h) => R.aMinutos(h[1]))) / 60);
  const y = (min) => (min / 60 - primera) * ALTO_HORA;
  const caja = el('div', 'horas');
  caja.style.height = (ultima - primera) * ALTO_HORA + 'px';
  for (let h = primera; h <= ultima; h++) {
    const r = el('div', 'raya', el('span', 'menor', h + ':00'));
    r.style.top = y(h * 60) + 'px';
    r.setAttribute('aria-hidden', 'true');
    caja.append(r);
  }
  const lista = el('ul', 'cosas', ...cosas.map((c) => {
    const b = conMatiz(boton('cosa ' + c.tipo, '', c.abrir), c.tipo === 'estudio' ? matizDeBolsa(c.bolsa) : null);
    const li = el('li', '', b);
    b.append(el('span', 'nombre', c.tipo === 'estudio' ? 'Estudio: ' + c.titulo : c.titulo), el('span', 'rango', `${hora(c.a)} – ${hora(c.b)}${c.lugar ? ', ' + c.lugar : ''}`));
    li.style.top = y(c.de) + 1 + 'px';
    li.style.height = Math.max(24, y(c.hasta) - y(c.de) - 2) + 'px';
    li.style.left = `${(100 * c.col) / c.cols}%`;
    li.style.width = `calc(${100 / c.cols}% - 3px)`;
    if (c.hasta - c.de < 80) b.classList.add('corta');
    return li;
  }));
  caja.append(lista);
  if (d.fecha === hoy) {
    const min = ahoraEnMadrid();
    if (min >= primera * 60 && min <= ultima * 60) { const a = el('div', 'ahora'); a.style.top = y(min) + 'px'; a.setAttribute('aria-hidden', 'true'); caja.append(a); }
  }
  return caja;
}

/** La semana en siete columnas, con la misma escala de horas. Tocar el día lo abre; tocar un bloque abre el evento. */
function vistaSemana(dias, hoy) {
  const por = dias.map((d) => enColumnas(R.tramosDe(d)));
  const todos = por.flat();
  const primera = todos.length ? Math.floor(Math.min(...todos.map((t) => t.de)) / 60) : 9, ultima = todos.length ? Math.ceil(Math.max(...todos.map((t) => t.hasta)) / 60) : 21;
  const alto = 30, y = (min) => (min / 60 - primera) * alto;
  const min = ahoraEnMadrid();
  const reglaHoras = el('div', 'regla');
  for (let h = primera; h <= ultima; h += 2) { const s = el('span', '', String(h)); s.style.top = (h - primera) * alto + 'px'; reglaHoras.append(s); }
  const columnas = dias.map((d, i) => {
    const c = el('div', 'columna' + (d.fecha === hoy ? ' es-hoy' : ''));
    c.style.height = (ultima - primera) * alto + 'px';
    por[i].forEach((t) => {
      const solo = t.cols === 1;
      const b = conMatiz(solo ? boton('trozo ' + t.tipo, '', () => (t.id ? abrirFicha(buscarEvento(t.id)) : turnoEspecial(d.fecha, t.a, t.b))) : el('div', 'trozo ' + t.tipo), t.tipo === 'estudio' ? matizDeBolsa(t.bolsa) : null);
      b.style.top = y(t.de) + 'px';
      b.style.height = Math.max(20, y(t.hasta) - y(t.de) - 2) + 'px';
      b.style.left = (100 * t.col) / t.cols + '%';
      b.style.width = 100 / t.cols + '%';
      if (t.tipo !== 'trabajo' && solo) b.append(el('span', '', mayuscula(t.titulo)));
      if (solo) b.setAttribute('aria-label', `${mayuscula(t.titulo)}, de ${hora(t.a)} a ${hora(t.b)}`); else b.setAttribute('aria-hidden', 'true');
      c.append(b);
    });
    // Lo que coincide queda demasiado estrecho para el dedo: se toca junto y abre el día, donde cada cosa tiene su sitio.
    new Set(por[i].filter((t) => t.cols > 1).map((t) => t.grupo)).forEach((g) => {
      const b = boton('juntos', '', () => verDia(d.fecha, 'dia'));
      const de = Math.min(...g.map((t) => t.de)), hasta = Math.max(...g.map((t) => t.hasta));
      b.style.top = y(de) + 'px';
      b.style.height = Math.max(24, y(hasta) - y(de) - 2) + 'px';
      b.setAttribute('aria-label', `Coinciden ${g.map((t) => `${mayuscula(t.titulo)}, de ${hora(t.a)} a ${hora(t.b)}`).join(', y ')}. Ver el día`);
      c.append(b);
    });
    if (d.fecha === hoy && min >= primera * 60 && min <= ultima * 60) { const a = el('div', 'ahora'); a.style.top = y(min) + 'px'; c.append(a); }
    return c;
  });
  const cabezas = dias.map((d) => {
    const b = boton('cabeza' + (d.fecha === hoy ? ' es-hoy' : ''), '', () => verDia(d.fecha, 'dia'));
    b.append(el('span', 'letra', conFormato(d.fecha, { weekday: 'narrow' })), el('span', 'numero', String(+d.fecha.slice(8))));
    [...b.children].forEach((x) => x.setAttribute('aria-hidden', 'true'));
    b.append(el('span', 'oculto', conFormato(d.fecha, { weekday: 'long', day: 'numeric', month: 'long' })));
    return b;
  });
  const sueltos = dias.map((d) => el('div', 'sueltos',
    ...d.citas.filter((c) => !(c.inicio && c.fecha === c.fechaFin)).map((c) => boton('trozo cita', c.titulo, () => abrirFicha(buscarEvento(c.id)))),
    ...d.plan.filter((p) => !p.inicio).map((p) => conMatiz(boton('trozo estudio', mayuscula(p.texto), () => abrirFicha(buscarEvento(p.id))), matizDeBolsa(p.bolsa)))));
  const hay = sueltos.some((x) => x.children.length);
  return el('div', 'rejilla', el('span', ''), ...cabezas, ...(hay ? [el('span', ''), ...sueltos] : []), reglaHoras, ...columnas);
}

function resumenSemana(dias, hoy) {
  const suma = (k) => dias.reduce((n, d) => n + (d[k] || 0), 0);
  const tareas = dias.flatMap((d) => vencen(d.fecha)), hitos = dias.flatMap((d) => hitosDe(d.fecha));
  return el('div', '', el('div', 'datos', el('p', '', el('b', '', duracion(suma('cabe'))), 'de hueco para estudiar'), el('p', '', el('b', '', duracion(suma('previsto'))), 'ya puestas en el calendario')),
    ...hitos.map((h) => el('p', 'aviso-hito', 'Hito: ' + h.hito + ', ' + R.fechaCorta(h.fecha, hoy))),
    tareas.length ? bloque('Vence esta semana', tareas, hoy) : el('p', 'vacio', 'Ninguna tarea vence esta semana.'));
}

/** Cómo repartir lo que falta de la semana. Lo calcula semana() con reglas fijas; aquí solo se enseña, y no toca el calendario. */
function repartoSemana(lunes, tramo, hoy) {
  if (R.sumarDias(lunes, 6) < hoy) return null;
  const esta = lunes <= hoy;
  const s = R.semana({ ...datos, eventos: tramo.eventos, festivos: tramo.festivos }, esta ? hoy : lunes, esta ? ahoraEnMadrid() : 0);
  const cab = el('h2', '', 'Reparto propuesto');
  if (!s.etapa) return el('section', 'reparto', cab, el('p', 'vacio', 'No hay objetivos de horas para esta semana: ninguna etapa de la pestaña Horas ha empezado.'));
  const puesto = (b) => s.dias.flatMap((d) => d.propuesta).filter((p) => p.bolsa === b).reduce((n, p) => n + p.minutos, 0);
  const bolsas = s.bolsas.filter((b) => b.objetivo).map((b) => {
    const aqui = puesto(b.nombre), sin = b.falta - aqui;
    const detalle = [b.hecho && `${duracion(b.hecho)} hechas`, b.previsto && `${duracion(b.previsto)} en el calendario`, aqui && `${duracion(aqui)} propuestas`, sin > 0 && `${duracion(sin)} sin sitio`].filter(Boolean).join(', ');
    return conMatiz(el('li', '', el('span', 'nombre', b.nombre), el('span', 'cuenta', duracion(b.objetivo)), el('span', 'menor', detalle)), matizDeBolsa(b.nombre));
  });
  const dias = s.dias.filter((d) => d.fecha >= hoy).map((d) => el('li', '', el('h3', '', mayuscula(conFormato(d.fecha, { weekday: 'long', day: 'numeric' }))),
    d.propuesta.length ? el('ul', '', ...d.propuesta.map((p) => {
      const t = p.tarea && datos.tareas.find((x) => x.id === p.tarea);
      return conMatiz(el('li', 'propuesta', el('span', 'nombre', `${p.bolsa}, ${duracion(p.minutos)}`), t ? el('span', 'menor', 'Te toca: ' + t.tarea) : null), matizDeBolsa(p.bolsa));
    })) : null, el('p', 'menor', R.porQue(d))));
  return el('section', 'reparto', cab, el('p', 'menor', `Etapa «${s.etapa}». Son cuentas con reglas fijas, no IA, y no cambian tu calendario.`), el('ul', 'objetivos', ...bolsas), el('ul', '', ...dias));
}

/* ---------- Ficha de un evento ---------- */

let ficha = null;   // { antes: el evento que se cambia, o null si es nuevo }

/** Con hora y de 24 h o más: el formulario no lo sabe representar, así que solo se enseña. */
const muyLargo = (e) => !e.todoElDia && (e.fechaFin > R.sumarDias(e.fecha, 1) || (e.fechaFin > e.fecha && e.fin > e.inicio));

/** «valores» es lo que propone la voz sobre el evento; lo que venga vacío se deja vacío y marcado, para que lo pongas tú. */
function abrirFicha(ev, { nuevo = false, nota = '', valores = null } = {}) {
  if (!ev) return;
  const motivo = nuevo ? '' : ev.fijo === undefined ? 'Para cambiarlo, publica la versión nueva en Apps Script.'
    : ev.fijo ? ev.fijo + ' Cámbialo en Google Calendar.' : muyLargo(ev) ? 'Dura varios días con hora. Cámbialo en Google Calendar.' : '';
  const v = motivo || !valores ? ev : valores;
  ficha = { antes: nuevo ? null : ev, base: ev, minutos: v.todoElDia || !v.inicio || !v.fin ? 60 : (R.aMinutos(v.fin) - R.aMinutos(v.inicio) + 1440) % 1440 };
  $('ficha-nombre').textContent = nuevo ? 'Nuevo evento' : motivo ? 'Evento' : 'Cambiar evento';
  $('ficha-nota').textContent = [motivo || nota, ev.serie && !motivo ? 'Se repite: solo cambiará este día.' : '', ev.lugar ? 'Lugar: ' + ev.lugar : ''].filter(Boolean).join(' ');
  $('ficha-nota').hidden = !$('ficha-nota').textContent;
  $('ficha-campos').disabled = !!motivo;
  $('ficha-guardar').hidden = !!motivo;
  $('ficha-borrar').hidden = nuevo || !!motivo;
  $('ficha-cerrar').textContent = motivo ? 'Cerrar' : 'Cancelar';
  $('ev-titulo').value = v.titulo;
  $('ev-entero').checked = v.todoElDia;
  $('ev-fecha').value = v.fecha;
  $('ev-hasta').value = v.todoElDia ? v.fechaFin : v.fecha;
  $('ev-inicio').value = v.inicio ?? '10:00';
  $('ev-fin').value = v.fin ?? '11:00';
  document.querySelectorAll('#ficha-campos input:not([type="checkbox"])').forEach((i) => i.classList.toggle('falta', !i.value));
  revisarFicha();
  $('ficha').showModal();
  $('ficha').scrollTop = 0;
}

/** Lo que hay escrito, como evento. Si acaba antes de la hora a la que empieza, es que acaba al día siguiente. */
function deLaFicha() {
  const todoElDia = $('ev-entero').checked, fecha = $('ev-fecha').value, inicio = $('ev-inicio').value, fin = $('ev-fin').value;
  const fechaFin = todoElDia ? $('ev-hasta').value : fecha && fin < inicio ? R.sumarDias(fecha, 1) : fecha;
  return { ...ficha.base, titulo: $('ev-titulo').value.trim(), fecha, fechaFin, todoElDia, inicio: todoElDia ? null : inicio, fin: todoElDia ? null : fin };
}

function errorDe(e) {
  if (!e.titulo) return 'Escribe qué es.';
  if (R.aDia(e.fecha) === null || R.aDia(e.fechaFin) === null) return 'Falta el día.';
  if (e.todoElDia) return e.fechaFin < e.fecha ? 'El último día es anterior al primero.' : '';
  if (!e.inicio || !e.fin) return 'Falta la hora.';
  return e.inicio === e.fin ? 'Tiene que acabar después de empezar.' : '';
}

function avisoFicha(texto, mal) {
  $('ficha-aviso').textContent = texto;
  $('ficha-aviso').classList.toggle('tarde', !!mal);
}

/** Se ejecuta con cada cambio: enseña los campos que tocan y avisa si coincide con algo. No impide guardar. */
function revisarFicha() {
  const entero = $('ev-entero').checked;
  $('ev-caja-hasta').hidden = !entero;
  $('ev-caja-horas').hidden = entero;
  const e = deLaFicha();
  if ($('ficha-campos').disabled || entero || errorDe({ ...e, titulo: 'x' })) return avisoFicha('');
  const tramo = tramoDe(R.lunesDe(e.fecha));
  const lista = tramo ? R.choques(e, datos.horario, tramo.eventos, tramo.festivos) : [];
  avisoFicha([e.fechaFin > e.fecha ? 'Acaba al día siguiente.' : '', lista.length ? `Coincide con ${lista.join(' y ')}. Puedes guardarlo igual.` : '',
    tramo ? '' : 'Esa semana no está leída: no puedo avisarte si coincide con algo.'].filter(Boolean).join(' '), lista.length);
}

function eventoNuevo(datosEvento) {
  const letras = '0123456789abcdefghijklmnopqrstuv';   // las que Google admite en un ID
  const id = 'r' + [...crypto.getRandomValues(new Uint8Array(26))].map((n) => letras[n % 32]).join('');
  return { id, titulo: '', lugar: '', todoElDia: false, libre: false, serie: false, fijo: '', ...datosEvento };
}

/** Propone el primer hueco libre del día; si es hoy, no antes de la próxima hora. */
function nuevoEvento(hoy) {
  const tramo = tramoDe(R.lunesDe(cal.dia));
  const d = tramo ? R.dia(cal.dia, datos.horario, tramo.eventos, tramo.festivos) : null;
  let de = d && d.huecos && d.huecos.length ? R.aMinutos(d.huecos[0][0]) : 600;
  if (cal.dia === hoy) de = Math.max(de, (Math.floor(ahoraEnMadrid() / 60) + 1) * 60);
  de = Math.min(de, 22 * 60);
  abrirFicha(eventoNuevo({ fecha: cal.dia, fechaFin: cal.dia, inicio: R.aHora(de), fin: R.aHora(de + 60) }), { nuevo: true });
}

/** Tocar el trabajo de un día normal: un «LABORABLE» para ese día, que es como la app entiende un turno distinto. */
function turnoEspecial(fecha, inicio, fin) {
  abrirFicha(eventoNuevo({ titulo: 'LABORABLE', fecha, fechaFin: fecha, inicio, fin }),
    { nuevo: true, nota: 'Este turno sustituirá a tu horario normal solo este día. Deja el título como está.' });
}

function guardarFicha() {
  const e = deLaFicha();
  const mal = errorDe(e);
  if (mal) return avisoFicha(mal, true);
  const { antes } = ficha;
  $('ficha').close();
  if (antes && JSON.stringify(loVisto(antes)) === JSON.stringify(loVisto(e))) return;
  cal.dia = e.fecha;
  if (antes) cambiarEvento(antes, e); else crearEvento({ ...e, libre: e.todoElDia });
}

/* ---------- Voz: hablas, se enseña lo entendido y confirmas ---------- */

const MAX_GRABACION = 30000;
let voz = null;   // la grabación en marcha: { mime, grabador, corte }. Si cambia o se cierra, lo que llegue tarde se ignora.

const formatoAudio = () => (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices ? ''
  : ['audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '');

const ERRORES_MICRO = {
  NotAllowedError: 'No tengo permiso para usar el micrófono. Actívalo en los Ajustes del iPhone, en Safari, y prueba otra vez.',
  NotFoundError: 'No encuentro ningún micrófono.',
  NotReadableError: 'Otra app está usando el micrófono.'
};

/** El cuadro de voz. «seguir» es el botón principal: [texto, qué hace]. */
function cuadroVoz({ titulo, frase = '', texto = '', mal = false, opciones = [], seguir = null, cerrar = 'Cancelar' }) {
  $('voz-titulo').textContent = titulo;
  $('voz-frase').textContent = frase ? `He oído: «${frase}»` : '';
  $('voz-frase').hidden = !frase;
  $('voz-texto').textContent = texto;
  $('voz-texto').hidden = !texto;
  $('voz-texto').classList.toggle('tarde', mal);
  $('voz-opciones').replaceChildren(...opciones.map(([t, hacer]) => boton('suave', t, hacer)));
  $('voz-opciones').hidden = !opciones.length;
  $('voz-seguir').hidden = !seguir;
  $('voz-seguir').textContent = seguir ? seguir[0] : '';
  $('voz-seguir').onclick = seguir ? seguir[1] : null;
  $('voz-cerrar').textContent = cerrar;
  if (!$('voz').open) $('voz').showModal();
}

const cuadroRepetir = (texto, frase = '') => cuadroVoz({ titulo: 'No ha podido ser', frase, texto, mal: true, seguir: [DEMO ? 'Elegir otra frase' : 'Hablar otra vez', grabar], cerrar: 'Cerrar' });

async function grabar() {
  if (!datos) return avisar('Espera a que se lea la hoja.');
  if (DEMO) return elegirFrase();
  const mime = formatoAudio();
  if (!mime) return cuadroRepetir('Este navegador no puede grabar audio.');
  soltarVoz();
  const esta = voz = { mime, grabador: null, corte: 0 };
  let sonido;
  try {
    sonido = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    if (voz === esta) { voz = null; cuadroRepetir(ERRORES_MICRO[err.name] || 'No se pudo usar el micrófono: ' + err.name); }
    return;
  }
  const soltar = () => sonido.getTracks().forEach((t) => t.stop());
  if (voz !== esta) return soltar();   // se canceló mientras pedía permiso
  const trozos = [];
  esta.grabador = new MediaRecorder(sonido, { mimeType: mime });
  esta.grabador.ondataavailable = (e) => { if (e.data.size) trozos.push(e.data); };
  esta.grabador.onstop = () => {
    clearTimeout(esta.corte);
    soltar();   // apaga el micrófono
    if (voz === esta) dictar(esta, new Blob(trozos, { type: mime }));
  };
  const parar = () => { if (esta.grabador.state === 'recording') esta.grabador.stop(); };
  esta.grabador.start();
  esta.corte = setTimeout(parar, MAX_GRABACION);
  cuadroVoz({ titulo: 'Te escucho…', texto: 'Por ejemplo: «dentista el jueves a las siete».', seguir: ['Ya está', parar] });
  $('voz').classList.add('escuchando');
}

/**
 * En la demostración no se graba: se elige una frase. Lo que contestó el modelo se guardó antes (voz_demo.js) y se dice;
 * desde ahí es lo mismo que con la voz: las reglas lo comprueban con lo que hay en pantalla y la persona confirma.
 */
async function elegirFrase() {
  const { GRABADAS } = await import('./voz_demo.js?v=1');
  if (!GRABADAS.frases.length) return avisar('En la demostración todavía no se puede dictar.');
  const hoy = hoyMadrid();
  cuadroVoz({
    titulo: 'Elige una frase', opciones: GRABADAS.frases.map(({ frase, respuestas }) => [`«${frase}»`, () => {
      const dia = GRABADAS.dias[R.diaSemana(hoy)];
      ensenar(R.propuestaDeVoz(R.moverRespuesta(respuestas[R.diaSemana(hoy)], dia, hoy), frase, datos, hoy), frase);
    }]),
    texto: `Aquí no se usa el micrófono. Lo que entiende la IA se obtuvo antes con el modelo real (${GRABADAS.modelo}, ${GRABADAS.cuando}) y está guardado. Las reglas que lo comprueban se ejecutan ahora.`
  });
}

/** Deja de escuchar y olvida la grabación en marcha. */
function soltarVoz() {
  const antes = voz;
  voz = null;
  $('voz').classList.remove('escuchando');
  if (antes && antes.grabador && antes.grabador.state === 'recording') antes.grabador.stop();
}

function cerrarVoz() { soltarVoz(); $('voz').close(); }

const aBase64 = (blob) => new Promise((bien, mal) => {
  const l = new FileReader();
  l.onload = () => bien(l.result.split(',')[1] || '');
  l.onerror = () => mal(new Error('No se pudo leer la grabación.'));
  l.readAsDataURL(blob);
});

async function dictar(esta, blob) {
  $('voz').classList.remove('escuchando');
  cuadroVoz({ titulo: 'Un momento…', texto: 'Entendiendo lo que has dicho.' });
  let frase = '';
  try {
    const frentes = frentesDe().filter((f) => R.bolsaDe(datos.frentes, f));
    const r = await pedir('dictar', { audio: await aBase64(blob), mime: esta.mime, frentes });
    frase = r.texto;
    // Si habla de un día que no está leído (dentro de dos meses, por ejemplo), se lee antes de buscar.
    const i = R.corregirDias(r.datos, frase, hoyMadrid());
    const dia = i.busca_fecha || (i.accion === 'turno' ? i.fecha : '');
    const tramo = R.aDia(dia) === null ? datos : await tramoPara(dia);
    if (voz !== esta) return;
    ensenar(R.propuestaDeVoz(r.datos, frase, { ...datos, eventos: tramo.eventos, festivos: tramo.festivos }, hoyMadrid()), frase);
    voz = null;
  } catch (err) {
    if (voz !== esta) return;
    voz = null;
    if (err.clave) { $('voz').close(); fallo = err.message; olvidar(); pintarEstado(); return; }
    cuadroRepetir(err.message, frase);
  }
}

async function tramoPara(fecha) {
  const lunes = R.lunesDe(fecha);
  if (!tramoDe(lunes)) { await cola; otroTramo = await pedir('eventos', { desde: R.sumarDias(lunes, -14), hasta: R.sumarDias(lunes, 48) }); }
  return tramoDe(lunes);
}

/** Enseña la propuesta. Nada se guarda hasta que se pulsa el botón. */
function ensenar(p, frase) {
  const cuando = (e) => R.fechaCorta(e.fecha, hoyMadrid()) + (e.inicio ? `, ${hora(e.inicio)} – ${hora(e.fin)}` : '');
  const hacer = (fn) => () => { $('voz').close(); fn(); };
  if (p.tipo === 'nada') return cuadroRepetir(p.mensaje, frase);
  if (p.tipo === 'elegir') return cuadroVoz({ titulo: '¿Cuál de estos?', frase, opciones: p.opciones.map((o) => [o.texto, () => ensenar(o.propuesta, frase)]) });
  if (p.tipo === 'horas') {
    return cuadroVoz({ titulo: '¿Apunto estas horas?', frase, texto: `${duracion(p.minutos)} de ${p.frente}, ${R.fechaCorta(p.fecha, hoyMadrid())}`, seguir: ['Apuntar', hacer(() => apuntar(p.frente, p.minutos, p.fecha))] });
  }
  if (p.tipo === 'tarea') return cuadroVoz({ titulo: '¿La marco como hecha?', frase, texto: p.tarea.tarea, seguir: ['Marcar como hecha', hacer(() => marcar(p.tarea.id, 'Hecha'))] });
  if (p.tipo === 'borrar') {
    const e = p.evento;
    if (e.fijo) return cuadroVoz({ titulo: 'No puedo borrarlo', frase, texto: `${e.titulo}, ${cuando(e)}. ${e.fijo} Bórralo en Google Calendar.`, cerrar: 'Cerrar' });
    return cuadroVoz({ titulo: '¿Lo borro?', frase, texto: `${e.titulo}, ${cuando(e)}.${e.serie ? ' Se repite: solo se borrará este día.' : ''}`, seguir: ['Borrar', hacer(() => borrarEvento(e))] });
  }
  $('voz').close();
  const nota = [`He oído: «${frase}».`, p.antes ? `Ahora está: ${cuando(p.antes)}.` : '', ...p.dudas,
    p.turno ? 'Este turno sustituirá a tu horario normal solo ese día. Deja el título como está.' : ''].filter(Boolean).join(' ');
  if (p.antes) abrirFicha(p.antes, { nota, valores: p.evento }); else abrirFicha(eventoNuevo(p.evento), { nuevo: true, nota });
}

/* ---------- Ruta: el camino dibujado ---------- */

const enDias = (f, hoy) => { const n = R.diasEntre(hoy, f); return n === 0 ? 'Es hoy' : n === 1 ? 'Mañana' : n > 1 ? `En ${n} días` : n === -1 ? 'Ayer' : `Hace ${-n} días`; };

function pintarRuta(hoy) {
  const c = R.camino(datos, hoy);
  if (c.paradas.length < 2) return [el('p', 'vacio', 'Tu hoja no tiene tareas ni hitos con fecha todavía.')];
  const clase = (t) => (!R.abierta(t) ? 'hecha' : t.limite < hoy ? 'tarde' : '');
  const { svg, alto, puntos } = paisaje(c.paradas, clase);
  const escena = el('div', 'escena', svg);
  puntos.forEach(({ x, y, parada: p }) => {
    const rotulo = rotuloDe(p, hoy);
    rotulo.classList.add(x < 180 ? 'derecha' : 'izquierda');
    rotulo.style.top = (100 * y) / alto + '%';
    rotulo.style.setProperty('--x', (100 * (x < 180 ? x : 360 - x)) / 360 + '%');
    escena.append(rotulo);
  });
  const dejadas = datos.tareas.filter((t) => R.abierta(t) && t.limite && t.limite < hoy).length;
  return [el('section', 'resumen-ruta', c.proximo ? el('p', 'menor', 'Próxima parada: ' + c.proximo.hito) : null,
    el('p', 'grande', c.proximo ? enDias(c.proximo.fecha, hoy) : 'Sin hitos por delante'),
    barraDe(c.avance), el('p', 'menor', cuenta(c.avance) + (dejadas ? `. Te has dejado ${dejadas} atrás` : ''))),
  escena, el('p', 'leyenda', ...[['hecha', 'Hecha'], ['', 'Por hacer'], ['tarde', 'Atrasada']].map(([k, t]) => el('span', '', el('i', 'm-piedra ' + k), t)), el('span', '', 'Cada piedra es una tarea'))];
}

function rotuloDe(p, hoy) {
  if (p.tipo === 'hoy') return el('div', 'rotulo aqui', el('span', 'nombre', 'Estás aquí'), el('span', 'menor', R.fechaCorta(hoy, hoy)));
  if (p.tipo === 'fase') {
    const b = boton('rotulo fase', '', () => abrirHoja(() => hojaDeFase(p.fase)));
    b.append(el('span', 'nombre', p.nombre), el('span', 'menor', `${p.avance.hechas} de ${p.avance.total}`, el('span', 'oculto', ' tareas hechas. Fase')));
    return b;
  }
  const b = boton('rotulo hito' + (p.pasado ? ' pasado' : '') + (p.proximo ? ' proximo' : '') + (p.ultimo ? ' ultimo' : ''), '', () => abrirHoja(() => hojaDeHito(p.hito, p.fecha)));
  b.append(el('span', 'nombre', p.hito), el('span', 'menor', p.pasado ? R.fechaCorta(p.fecha, hoy) : `${enDias(p.fecha, hoy)}, ${R.fechaCorta(p.fecha, hoy).replace(/^\S+ (?=\d)/, '')}`));
  return b;
}

/** Al entrar en «Ruta», el camino se coloca donde estás. */
function irAHoy() {
  const aqui = document.querySelector('.rotulo.aqui');
  if (aqui) { const y = aqui.getBoundingClientRect().top + scrollY; scrollTo(0, y > innerHeight * .75 ? y - innerHeight * .4 : 0); }
}

/* ---------- Hoja de abajo: el detalle de una fase, un hito o un frente ---------- */

let hojaDe = null;   // cómo se pinta lo que hay abierto: si cambias algo dentro, se pinta otra vez

function abrirHoja(fn) {
  hojaDe = fn;
  pintarHoja();
  if (!$('hoja').open) $('hoja').showModal();
  $('hoja').scrollTop = 0;
}

function pintarHoja() {
  const h = hojaDe && hojaDe();
  if (!h) { hojaDe = null; if ($('hoja').open) $('hoja').close(); return; }
  document.querySelectorAll('#hoja details').forEach((d) => abiertos.set(d.dataset.k, d.open));
  $('hoja-titulo').textContent = h.titulo;
  $('hoja-dentro').replaceChildren(...h.partes.filter(Boolean));
}

function listaDeTareas(abiertas, cerradas, hoy, vacio, conFrente = true) {
  return [abiertas.length ? el('ul', 'lista', ...abiertas.map((t) => filaTarea(t, hoy, { frente: conFrente }))) : el('p', 'vacio', vacio),
    cerradas.length ? desplegable('cerradas', false, 'cerradas', el('summary', 'linea', el('span', 'textos', cerradas.length === 1 ? '1 terminada' : `${cerradas.length} terminadas`)), el('ul', 'lista', ...cerradas.map((t) => filaTarea(t, hoy, { frente: conFrente })))) : null];
}

function hojaDeFase(fase) {
  const f = R.fases(datos).find((x) => x.fase === fase), hoy = hoyMadrid();
  return f && { titulo: f.nombre, partes: [barraDe(f.avance), el('p', 'menor', cuenta(f.avance)), ...listaDeTareas(f.abiertas, f.cerradas, hoy, 'Fase terminada.')] };
}

function hojaDeHito(nombre, fecha) {
  const hoy = hoyMadrid();
  const h = R.camino(datos, hoy).paradas.find((p) => p.tipo === 'hito' && p.hito === nombre && p.fecha === fecha);
  if (!h) return null;
  const abiertas = h.tareas.filter(R.abierta), cerradas = h.tareas.filter((t) => !R.abierta(t));
  return { titulo: h.hito, partes: [el('p', 'grande', enDias(fecha, hoy)), el('p', 'menor', mayuscula(conFormato(fecha, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))), h.nota ? el('p', '', h.nota) : null,
    h.tareas.length ? el('h3', '', h.pasado ? 'Lo que había antes' : 'Lo que falta para llegar') : null, ...(h.tareas.length ? listaDeTareas(abiertas, cerradas, hoy, 'Todo hecho.') : [])] };
}

/* ---------- Frentes ---------- */

const TEXTO_ESTADO = {
  retraso: (f) => (f.atrasadas === 1 ? '1 atrasada' : `${f.atrasadas} atrasadas`), marcha: () => 'Al día', conseguido: () => 'Conseguido',
  espera: (f, hoy) => (f.empieza && f.empieza > hoy ? 'Empieza el ' + R.fechaCorta(f.empieza, hoy).replace(/^\S+ (?=\d)/, '') : 'Sin empezar'),
};

function pintarFrentes(hoy) {
  const todos = R.vistaFrentes(datos, hoy);
  if (!todos.length) return [el('p', 'vacio', 'Tu hoja no tiene tareas todavía.')];
  const n = (e) => todos.filter((f) => f.estado === e).length;
  const cuentas = [['retraso', n('retraso'), 'con retraso'], ['marcha', n('marcha'), 'al día'], ['espera', n('espera'), 'sin empezar'], ['conseguido', n('conseguido'), n('conseguido') === 1 ? 'conseguido' : 'conseguidos']].filter((x) => x[1]);
  return [el('ul', 'cuentas', ...cuentas.map(([c, k, t]) => el('li', c, el('b', '', String(k)), t))),
    el('ul', 'bloques', ...todos.map((f) => {
      const b = boton('frente ' + f.estado, '', () => abrirHoja(() => hojaDeFrente(f.frente)));
      const parte = f.avance.hechas / f.avance.total;
      b.style.setProperty('--p', Math.round(100 * parte) + '%');
      b.append(el('span', 'nivel'), el('span', 'nombre', f.frente), el('span', 'estado', TEXTO_ESTADO[f.estado](f, hoy)),
        el('span', 'cifra', el('b', '', String(f.avance.hechas)), ` de ${f.avance.total}`, el('span', 'oculto', ' tareas hechas')), el('span', 'meta', f.meta ? 'Meta: ' + f.meta.tarea : 'Sin meta con fecha'));
      return conMatiz(el('li', '', b), matiz(f.frente));
    }))];
}

function hojaDeFrente(frente) {
  const hoy = hoyMadrid();
  const f = R.vistaFrentes(datos, hoy).find((x) => x.frente === frente);
  if (!f) return null;
  const bolsa = R.bolsaDe(datos.frentes, frente);
  const b = bolsa && R.semana(datos, hoy).bolsas.find((x) => x.nombre === bolsa);
  const lunes = R.lunesDe(hoy);
  const suyo = datos.sesiones.filter((s) => s.frente === frente && s.fecha >= lunes).reduce((n, s) => n + s.minutos, 0);
  return { titulo: frente, partes: [
    conMatiz(el('div', 'meta-frente', el('p', 'menor', f.meta ? (f.estado === 'conseguido' ? 'Meta conseguida' : 'Meta') : 'Sin meta'), el('p', 'nombre', f.meta ? f.meta.tarea : 'Pon fecha límite a su última tarea en la hoja'),
      f.meta && f.estado !== 'conseguido' ? el('p', 'menor', `${enDias(f.meta.limite, hoy)}, ${R.fechaCorta(f.meta.limite, hoy).replace(/^\S+ (?=\d)/, '')}`) : null, barraDe(f.avance), el('p', 'menor', `${cuenta(f.avance)}. ${TEXTO_ESTADO[f.estado](f, hoy)}`)), matiz(frente)),
    bolsa ? el('section', '', el('div', 'fila-titulo', el('h3', '', 'Tiempo esta semana'), el('span', 'cuenta', R.duracionLarga(suyo))),
      b && b.objetivo ? el('p', 'menor', bolsa === frente ? `Objetivo: ${duracion(b.objetivo)}` : `Objetivo de «${bolsa}», entre varios frentes: llevas ${duracion(b.hecho)} de ${duracion(b.objetivo)}`) : null,
      el('div', 'apunte dos', boton('suave', '+30 min', () => apuntar(frente, 30)), boton('suave', '+1 h', () => apuntar(frente, 60)))) : null,
    el('h3', '', 'Lo que falta'), ...listaDeTareas(f.abiertas, f.cerradas, hoy, 'No queda nada pendiente.', false)] };
}

/* ---------- Ajustes ---------- */

function hojaDeAjustes() {
  const quitar = DEMO ? null : boton('suave tarde', 'Quitar la clave de este dispositivo', () => {
    if (confirm('Se borrarán la clave y los datos guardados en este dispositivo. La dirección de Apps Script se queda. Tu hoja y tu calendario no cambian.')) { $('hoja').close(); olvidar(); }
  });
  const entrar = DEMO ? el('section', '', el('h3', '', 'Usar mi hoja'), el('p', 'menor', 'Para quien ya tiene su hoja de Google preparada con esta app.'),
    boton('suave', 'Usar mi hoja', () => { location.href = '?entrar'; })) : null;
  return { titulo: 'Ajustes', partes: [aspecto(), entrar, quitar] };
}

/* ---------- Pintar ---------- */

const pantallaActual = () => (PANTALLAS[location.hash.slice(1)] ? location.hash.slice(1) : 'hoy');

function pintar() {
  const dentro = DEMO || !!leer(CLAVE);
  const hoy = hoyMadrid();
  const cual = pantallaActual();
  diaPintado = hoy;
  $('entrada').hidden = dentro;
  $('presentacion').hidden = !DEMO || cual !== 'hoy';
  $('barra').hidden = !dentro;
  $('actualizar').hidden = $('ajustes').hidden = !dentro;
  document.body.dataset.pantalla = dentro ? cual : 'entrada';
  document.body.dataset.cielo = R.cieloDe(ahoraEnMadrid());
  document.querySelectorAll('#barra a').forEach((a) => {
    if (a.hash === '#' + cual) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('titulo').textContent = !dentro ? 'Ruta' : cual === 'hoy' ? mayuscula(conFormato(hoy, { weekday: 'long', day: 'numeric', month: 'short' }).replace(',', '')) : mayuscula(cual);
  document.querySelectorAll('#pantalla details').forEach((d) => abiertos.set(d.dataset.k, d.open));
  if (!dentro || !datos) { $('pantalla').replaceChildren(); if ($('hoja').open) $('hoja').close(); return; }
  const partes = PANTALLAS[cual](hoy).filter(Boolean);
  if (datos.avisos.length) {
    partes.unshift(desplegable('avisos', false, 'avisos', el('summary', 'linea', `${datos.avisos.length === 1 ? 'Hay 1 dato' : `Hay ${datos.avisos.length} datos`} de la hoja por revisar`),
      el('ul', '', ...datos.avisos.map((a) => el('li', '', a)))));
  }
  $('pantalla').replaceChildren(...partes);
  if ($('hoja').open) pintarHoja();
}

function pintarEstado() {
  const e = $('estado');
  e.classList.toggle('tarde', !!fallo);
  const leido = datos ? (DEMO ? 'Datos inventados' : 'Leído ' + R.haceCuanto(datos.leido)) : '';
  e.textContent = enCola ? 'Guardando…' : pidiendo ? (datos ? 'Actualizando…' : 'Leyendo tu hoja…') : [fallo, leido].filter(Boolean).join(' ');
}

let cierre = 0;
/** Mensaje de abajo, con «Deshacer» si se puede. Se va solo; los errores duran más. */
function avisar(texto, deshacer = null, error = false) {
  ($('hoja').open ? $('hoja') : document.body).append($('aviso'));   // con un cuadro abierto, lo de fuera no se puede tocar
  clearTimeout(cierre);
  $('aviso-texto').textContent = texto;
  $('aviso-texto').classList.toggle('tarde', error);
  $('deshacer').hidden = !deshacer;
  $('deshacer').onclick = deshacer ? () => { quitarAviso(); deshacer(); } : null;
  $('aviso').hidden = false;
  $('aviso').classList.remove('vuelve');
  $('aviso').style.setProperty('--baja', '0px');
  cierre = setTimeout(quitarAviso, error || deshacer ? 8000 : 2500);
}

/** Solo quita el aviso: lo que se ha hecho, hecho está. */
function quitarAviso() {
  clearTimeout(cierre);
  $('aviso').hidden = true;
}

/** El aviso se quita deslizándolo hacia abajo. Mientras se arrastra no se cierra solo; si se suelta pronto, vuelve a su sitio. */
let arrastre = null;
$('aviso').addEventListener('pointerdown', (ev) => { if (ev.isPrimary) arrastre = { id: ev.pointerId, y: ev.clientY, t: ev.timeStamp, baja: 0, movido: false }; });
// El movimiento se escucha en toda la pantalla: con un gesto rápido, el dedo sale del aviso enseguida.
addEventListener('pointermove', (ev) => {
  if (!arrastre || ev.pointerId !== arrastre.id) return;
  arrastre.baja = Math.max(0, ev.clientY - arrastre.y);
  if (!arrastre.movido && arrastre.baja < 8) return;   // hasta aquí puede ser un toque en «Deshacer»
  if (!arrastre.movido) { arrastre.movido = true; clearTimeout(cierre); $('aviso').classList.remove('vuelve'); }
  $('aviso').style.setProperty('--baja', arrastre.baja + 'px');
});
function soltarAviso(ev) {
  if (!arrastre || ev.pointerId !== arrastre.id) return;
  const { movido, baja, t } = arrastre;
  arrastre = null;
  if (!movido) return;
  // El toque que cierra el arrastre no cuenta como pulsar «Deshacer».
  const tapar = (e) => { e.stopPropagation(); e.preventDefault(); };
  addEventListener('click', tapar, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', tapar, true), 50);
  if (ev.type === 'pointerup' && (baja > 36 || baja / (ev.timeStamp - t) > 0.4)) return quitarAviso();
  $('aviso').classList.add('vuelve');
  $('aviso').style.setProperty('--baja', '0px');
  cierre = setTimeout(quitarAviso, 4000);
}
addEventListener('pointerup', soltarAviso);
addEventListener('pointercancel', soltarAviso);
$('cerrar-aviso').addEventListener('click', quitarAviso);

/* ---------- Claro u oscuro (tema.js) ---------- */

function pintarTema() {
  const otro = tema.actual() === 'oscuro' ? 'claro' : 'oscuro';
  $('tema').setAttribute('aria-label', 'Cambiar a modo ' + otro);
  $('tema').title = 'Cambiar a modo ' + otro;
  document.querySelectorAll('[data-aspecto]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.aspecto === tema.elegido())));
}
$('tema').addEventListener('click', () => tema.elegir(tema.actual() === 'oscuro' ? 'claro' : 'oscuro'));
addEventListener('tema', pintarTema);

/** En «Frentes», al final: el botón de arriba fija uno; aquí se puede volver a seguir al móvil. */
function aspecto() {
  const botones = [['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']].map(([v, t]) => {
    const b = boton('', t, () => tema.elegir(v));
    b.dataset.aspecto = v;
    b.setAttribute('aria-pressed', String(v === tema.elegido()));
    return b;
  });
  return el('section', 'aspecto', el('h3', '', 'Aspecto'), el('div', 'elegir tres', ...botones));
}

/* ---------- Arranque ---------- */

$('entrada').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const escrito = $('clave').value.trim();
  const clave = R.limpiarClave(escrito);
  if (!clave) {
    const n = escrito.replace(/\s/g, '').length;
    fallo = n === 64 ? 'La clave solo lleva números y letras de la «a» a la «f», y hay algún otro carácter.'
      : `La clave tiene 64 caracteres y aquí hay ${n}. Cópiala entera, sin escribirla a mano.`;
    pintarEstado();
    return;
  }
  const direccion = R.limpiarDireccion($('direccion').value);
  if (!LOCAL && !direccion) {
    fallo = 'La dirección tiene que ser la de tu Apps Script: empieza por https://script.google.com/macros/s/ y acaba en /exec.';
    pintarEstado();
    return;
  }
  escribir(URL_API, direccion);
  escribir(CLAVE, clave);
  $('clave').value = '';
  fallo = '';
  history.replaceState(null, '', location.pathname + location.hash);
  pintar();
  actualizar();
});
$('ficha-form').addEventListener('submit', (ev) => { ev.preventDefault(); guardarFicha(); });
$('ficha-form').addEventListener('input', (ev) => {
  // Al mover el principio, el final se mueve con él; al cambiar el final, cambia la duración.
  if (ev.target.id === 'ev-inicio' && ev.target.value) $('ev-fin').value = R.aHora((R.aMinutos(ev.target.value) + ficha.minutos) % 1440);
  if (ev.target.id === 'ev-fin' && ev.target.value && $('ev-inicio').value) ficha.minutos = (R.aMinutos(ev.target.value) - R.aMinutos($('ev-inicio').value) + 1440) % 1440;
  if (ev.target.id === 'ev-fecha' && $('ev-hasta').value < ev.target.value) $('ev-hasta').value = ev.target.value;
  document.querySelectorAll('#ficha-campos .falta').forEach((i) => i.classList.toggle('falta', !i.value));   // lo ya rellenado deja de estar marcado
  revisarFicha();
});
$('micro').addEventListener('click', grabar);
// Se cancela aquí y no con el evento «close»: llega tarde y podría cortar la grabación siguiente.
$('voz-cerrar').addEventListener('click', cerrarVoz);
$('voz').addEventListener('cancel', soltarVoz);   // tecla Escape
$('ficha-cerrar').addEventListener('click', () => $('ficha').close());
$('ficha-borrar').addEventListener('click', () => { $('ficha').close(); borrarEvento(ficha.antes); });
$('ver-clave').addEventListener('change', (ev) => { $('clave').type = ev.target.checked ? 'text' : 'password'; });
$('actualizar').addEventListener('click', actualizar);
$('ajustes').addEventListener('click', () => abrirHoja(hojaDeAjustes));
$('hoja-cerrar').addEventListener('click', () => $('hoja').close());
$('hoja').addEventListener('close', () => document.body.append($('aviso')));
$('hoja').addEventListener('click', (ev) => { if (ev.target === $('hoja')) $('hoja').close(); });   // tocar fuera la cierra
addEventListener('hashchange', () => { pintar(); scrollTo(0, 0); if (pantallaActual() === 'ruta') irAHoy(); $('pantalla').focus({ preventScroll: true }); });
// Al volver a la app: si ha cambiado el día se repinta, y si la lectura tiene más de 5 minutos se pide otra vez.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && voz && voz.grabador && voz.grabador.state === 'recording') cerrarVoz();   // no se graba con la app en segundo plano
  if (document.hidden || !(DEMO || leer(CLAVE))) return;
  if (datos && diaPintado !== hoyMadrid()) pintar();
  if (!datos || (!DEMO && Date.now() - Date.parse(datos.leido) > 300000)) actualizar(); else pintarEstado();
});
setInterval(() => {
  if (document.hidden || pidiendo) return;
  pintarEstado();
  document.body.dataset.cielo = R.cieloDe(ahoraEnMadrid());
  // La cuenta atrás de «Hoy» avanza sola, salvo que estés eligiendo algo.
  if (datos && pantallaActual() === 'hoy' && !document.querySelector('dialog[open]') && document.activeElement.tagName !== 'SELECT') pintar();
}, 60000);

if (!DEMO && leer(CLAVE)) {
  try { datos = JSON.parse(leer(CACHE)); } catch { datos = null; }
  if (datos && !(datos.eventos && datos.horario && datos.sesiones && datos.frentes)) datos = null;   // lectura de una versión anterior
}
$('caja-direccion').hidden = LOCAL;
$('direccion').value = leer(URL_API) || '';   // si solo cambia la clave, no hay que volver a pegarla
pintarTema();
pintar();
if (DEMO || leer(CLAVE)) actualizar();
