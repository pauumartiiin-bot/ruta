/**
 * Preparar.gs: deja la hoja lista para la app.
 * Se copia en el Apps Script de la hoja (Extensiones → Apps Script) y se ejecuta prepararHoja() una vez.
 *
 * Qué hace: corrige la zona horaria, crea las pestañas «Horario», «Sesiones» y «Frentes» si no existen, y añade a la derecha
 * las columnas que falten en «Horas» (cuándo empieza cada etapa) y en «Horario» (los minutos hasta casa).
 * Qué no hace: no cambia ninguna celda que ya tenga algo.
 * Se puede repetir: lo que ya está hecho, se deja como está. Si algo falla, lo deshace.
 *
 * La línea siguiente limita el permiso a esta hoja: el script no puede abrir ningún otro archivo.
 * @OnlyCurrentDoc
 */

const ZONA_ = 'Europe/Madrid';
const DIAS_ = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const JORNADAS_ = ['Continua', 'Partida', 'Libre'];
const CAB_TAREAS_ = ['ID', 'Tarea', 'Frente', 'Fase', 'Empieza', 'Fecha límite', 'Horas previstas', 'Enlace', 'Estado', 'Nota'];
const CAB_HORARIO_ = ['Día', 'Jornada', 'Entrada', 'Salida', 'Entrada tarde', 'Salida tarde', 'Horas de estudio', 'Hora tope', 'Nota', 'Minutos hasta casa'];
const CAB_SESIONES_ = ['ID', 'Fecha', 'Frente', 'Minutos', 'Tarea', 'Nota', 'Apuntada el'];
const CAB_FRENTES_ = ['Frente', 'Bolsa', 'Palabras'];
const NUEVAS_HORAS_ = ['Desde el día', 'Desde la tarea', 'En estado'];

function prepararHoja() {
  const cerrojo = LockService.getDocumentLock();
  cerrojo.waitLock(10000);   // evita dos ejecuciones a la vez
  try {
    const libro = SpreadsheetApp.getActiveSpreadsheet();
    comprobarTareas_(libro);

    const zonaAntes = libro.getSpreadsheetTimeZone();
    const fotoAntes = fotoFechas_(libro);
    const creadas = [], anadidas = [];
    const pasos = [];
    try {
      if (zonaAntes === ZONA_) {
        pasos.push('Zona horaria: ya era ' + ZONA_);
      } else {
        libro.setSpreadsheetTimeZone(ZONA_);
        pasos.push('Zona horaria: de ' + zonaAntes + ' a ' + ZONA_);
      }
      pasos.push(crearSiFalta_(libro, 'Horario', crearHorario_, creadas));
      pasos.push(crearSiFalta_(libro, 'Sesiones', crearSesiones_, creadas));
      pasos.push(crearSiFalta_(libro, 'Frentes', crearFrentes_, creadas));
      pasos.push(anadirColumnas_(libro, 'Horas', NUEVAS_HORAS_, anadidas));
      pasos.push(anadirColumnas_(libro, 'Horario', ['Minutos hasta casa'], anadidas));

      SpreadsheetApp.flush();
      if (fotoFechas_(libro) !== fotoAntes) throw new Error('Han cambiado las tareas o las fechas.');
    } catch (err) {
      anadidas.forEach((celda) => celda.setValue(''));
      creadas.forEach((pestana) => libro.deleteSheet(pestana));
      libro.setSpreadsheetTimeZone(zonaAntes);
      throw new Error('No se ha cambiado nada. Motivo: ' + err.message);
    }
    pasos.push('Tareas e hitos: sin cambios');
    const resumen = pasos.map((p) => '✅ ' + p).join('\n');
    console.log(resumen);
    return resumen;
  } finally {
    cerrojo.releaseLock();
  }
}

/** Para antes de tocar nada si esta no es la hoja esperada. */
function comprobarTareas_(libro) {
  const tareas = libro.getSheetByName('Tareas');
  if (!tareas || !libro.getSheetByName('Hitos') || !libro.getSheetByName('Horas')) throw new Error('Esta no es la hoja «Ruta»: faltan Tareas, Hitos o Horas.');
  const cabecera = tareas.getRange(1, 1, 1, CAB_TAREAS_.length).getDisplayValues()[0];
  CAB_TAREAS_.forEach((nombre, i) => {
    if (cabecera[i] !== nombre) throw new Error('En Tareas, la columna ' + (i + 1) + ' debería ser «' + nombre + '» y es «' + cabecera[i] + '».');
  });
}

/** Lo que se ve en Tareas (A:J) e Hitos (A:B). Sin las columnas con fórmulas de fecha, que sí pueden cambiar. */
function fotoFechas_(libro) {
  const ver = (nombre, columnas) => {
    const p = libro.getSheetByName(nombre);
    return p.getRange(1, 1, p.getLastRow(), columnas).getDisplayValues();
  };
  return JSON.stringify([ver('Tareas', CAB_TAREAS_.length), ver('Hitos', 2)]);
}

function crearSiFalta_(libro, nombre, crear, creadas) {
  if (libro.getSheetByName(nombre)) return nombre + ': ya existía, no se toca';
  const pestana = libro.insertSheet(nombre, libro.getNumSheets());   // al final
  creadas.push(pestana);
  crear(pestana, libro);
  return nombre + ': creada';
}

/** Pone los títulos que falten en las primeras columnas libres, a la derecha de todo. Las celdas quedan vacías: las rellena la persona. */
function anadirColumnas_(libro, nombre, titulos, anadidas) {
  const pestana = libro.getSheetByName(nombre);
  const ya = pestana.getRange(1, 1, 1, pestana.getLastColumn()).getDisplayValues()[0].map((t) => t.trim());
  const faltan = titulos.filter((t) => ya.indexOf(t) < 0);
  faltan.forEach((t, i) => {
    const col = ya.length + 1 + i;
    if (col > pestana.getMaxColumns()) pestana.insertColumnAfter(pestana.getMaxColumns());
    const celda = pestana.getRange(1, col);
    anadidas.push(celda);
    celda.setValue(t).setFontWeight('bold');
  });
  return nombre + (faltan.length ? ': añadidas las columnas ' + faltan.join(', ') : ': ya tenía sus columnas');
}

/** Un renglón por frente de Tareas. La bolsa solo se rellena si hay una columna de Horas con ese mismo nombre; lo demás lo decide la persona. */
function crearFrentes_(pestana, libro) {
  cabecera_(pestana, CAB_FRENTES_);
  const columna = (n, f, c, filas, columnas) => libro.getSheetByName(n).getRange(f, c, filas, columnas).getDisplayValues();
  const tareas = libro.getSheetByName('Tareas'), horas = libro.getSheetByName('Horas');
  const frentes = columna('Tareas', 1, 3, tareas.getLastRow(), 1).slice(1).map((f) => f[0].trim()).filter((f, i, l) => f && l.indexOf(f) === i);
  const bolsas = columna('Horas', 1, 1, 1, horas.getLastColumn())[0].slice(1).map((b) => b.trim());
  if (frentes.length) pestana.getRange(2, 1, frentes.length, 2).setValues(frentes.map((f) => [f, bolsas.indexOf(f) >= 0 ? f : '']));
}

/** La semana normal. Las horas quedan vacías: las rellena la persona, no el código. */
function crearHorario_(pestana) {
  cabecera_(pestana, CAB_HORARIO_);
  // Texto y no hora de Sheets: «17:30» se guarda tal cual y no depende de la configuración regional.
  pestana.getRange(2, 3, DIAS_.length, 4).setNumberFormat('@');
  pestana.getRange(2, 8, DIAS_.length, 1).setNumberFormat('@');
  pestana.getRange(2, 1, DIAS_.length, 2).setValues(DIAS_.map((dia, i) => [dia, i < 5 ? '' : 'Libre']));
  pestana.getRange(2, 2, DIAS_.length, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(JORNADAS_, true).setAllowInvalid(false).build());
  pestana.getRange(DIAS_.length + 3, 1).setValue(
    'Tu semana normal. Horas como 17:30. Jornada continua: solo Entrada y Salida. «Hora tope» es cuándo dejas de estudiar. '
    + 'Los días con «LABORABLE» en el calendario usan esas horas en lugar de estas.');
}

function crearSesiones_(pestana, libro) {
  cabecera_(pestana, CAB_SESIONES_);
  const filas = pestana.getMaxRows() - 1;
  pestana.getRange(2, 2, filas, 1).setNumberFormat('dd/MM/yyyy');
  pestana.getRange(2, 7, filas, 1).setNumberFormat('dd/MM/yyyy HH:mm');
  // Los frentes salen de Tareas: ni se repiten aquí ni aparecen en el código.
  const tareas = libro.getSheetByName('Tareas');
  pestana.getRange(2, 3, filas, 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInRange(tareas.getRange(2, 3, tareas.getMaxRows() - 1, 1), true).setAllowInvalid(false).build());
}

function cabecera_(pestana, nombres) {
  pestana.getRange(1, 1, 1, nombres.length).setValues([nombres]).setFontWeight('bold');
  pestana.setFrozenRows(1);
}
