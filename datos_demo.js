// La demostración: una persona INVENTADA que trabaja en un hospital, casi siempre de mañana y con algún turno cambiado,
// y prepara una oposición de auxiliar administrativo. Las fechas se mueven con el día de hoy, para que siempre haya algo que ver.
import { lunesDe, sumarDias } from './reglas.js';

export function datosDemo(hoy) {
  const mas = (n) => sumarDias(hoy, n);
  const lunes = lunesDe(hoy);
  const sem = (n) => sumarDias(lunes, n);   // 0 = lunes de esta semana
  const t = (id, tarea, frente, fase, empieza, limite, estado = 'Pendiente', extra = {}) => ({
    id, tarea, frente, fase, empieza: empieza === null ? null : mas(empieza), limite: limite === null ? null : mas(limite),
    horas: null, enlace: '', nota: '', estado, ...extra,
  });
  const ev = (id, fecha, titulo, inicio = null, fin = null, extra = {}) => ({
    id, fecha, fechaFin: fecha, titulo, inicio, fin, todoElDia: !inicio, libre: false, lugar: '', serie: false, fijo: '', ...extra,
  });
  const A = '1. Punto de partida', B = '2. Primera vuelta', C = '3. Repaso con test', D = '4. Supuestos', E = '5. Examen';
  const jornada = (dia, horasEstudio, tope) => ({ dia, jornada: 'Continua', entrada: '08:00', salida: '15:00', entradaTarde: '', salidaTarde: '', horasEstudio, tope, vuelta: '30' });
  const libre = (dia) => ({ dia, jornada: 'Libre', entrada: '', salida: '', entradaTarde: '', salidaTarde: '', horasEstudio: '4', tope: '', vuelta: '' });

  const eventos = [];
  for (let s = -1; s < 6; s++) {
    const d = (n) => sem(7 * s + n);
    eventos.push(
      ev('piscina_' + (s + 1), d(1), 'Piscina', '18:00', '19:15', { lugar: 'Polideportivo', serie: true }),
      ev('cena_' + (s + 1), d(4), 'Cena con amigos', '20:30', '00:00', { fechaFin: d(5), fijo: 'Tiene invitados.' }),
    );
    // Los bloques de estudio ya puestos: la semana pasada, entera; esta, solo el principio. En los demás días, la app propone el reparto.
    if (s > 0) continue;
    eventos.push(ev('estudio1_' + (s + 1), d(0), 'Estudio: temario', '17:00', '19:00'), ev('estudio2_' + (s + 1), d(1), 'Estudio: test', '19:30', '20:30'));
    if (s < 0) eventos.push(ev('estudio3_' + (s + 1), d(3), 'Estudio: supuestos', '17:00', '19:00'), ev('estudio4_' + (s + 1), d(5), 'Estudio: temario tema 5 2 h · test 1 h', null, null, { libre: true }));
  }
  eventos.push(
    ev('suelto_u1', sem(2), 'LABORABLE', '08:00', '14:00'), ev('suelto_u2', sem(2), 'LABORABLE TARDE', '16:00', '19:00'),
    ev('suelto_u3', sem(3), 'Revisión del coche', '17:30', '18:30', { lugar: 'Taller de prueba' }),
    ev('suelto_u4', sem(6), 'Feria del libro', null, null, { fechaFin: sem(8) }),
    ev('suelto_u5', sem(12), 'LABORABLE', '08:00', '14:00'),
  );

  return {
    leido: new Date().toISOString(), avisos: [], desde: sem(-7), hasta: sem(41),
    tareas: [
      t('X01', 'Leer las bases de la convocatoria', 'Trámites', A, -40, -34, 'Hecha'),
      t('X02', 'Preparar la mesa de estudio', 'Casa', A, -38, -30, 'Hecha'),
      t('X03', 'Repartir los 16 temas por semanas', 'Temario', A, -36, -28, 'Hecha'),
      t('X04', 'Enviar la matrícula', 'Trámites', B, -8, -1, 'Pendiente', { nota: 'Falta adjuntar el justificante', enlace: 'https://example.com/matricula' }),
      t('X05', 'Repasar el tema 4', 'Temario', B, -2, 0, 'En curso', { horas: 2 }),
      t('X06', 'Tres supuestos con solución', 'Supuestos', B, -5, 20, 'Pendiente', { horas: 3 }),
      t('X07', 'Leer el tema 5 completo y resumir en una hoja los plazos que se repiten en los exámenes de otros años', 'Temario', B, -3, 12, 'Pendiente', { horas: 6, nota: 'Con un esquema basta' }),
      t('X08', 'Test de los temas 1 al 5', 'Test', B, -10, 9),
      t('X09', 'Simulacro con reloj', 'Test', C, 24, 40),
      t('X10', 'Repasar los fallos del simulacro', 'Test', C, 40, 47),
      t('X11', 'Segunda vuelta: temas 1 al 8', 'Temario', C, 26, 60),
      t('X12', 'Segunda vuelta: temas 9 al 16', 'Temario', C, 60, 95),
      t('X13', 'Ordenar los apuntes en papel', 'Casa', D, null, null),
      t('X14', 'Cambiar la impresora', 'Casa', D, null, null, 'Aplazada'),
      t('X15', 'Prueba de nivel de hojas de cálculo', 'Ofimática', A, -33, -26, 'Hecha'),
      t('X16', 'Fórmulas y tablas', 'Ofimática', B, -6, 24),
      t('X17', 'Diez supuestos con tiempo', 'Supuestos', D, 60, 110),
      t('X18', 'Elegir las rutas para correr', 'Forma física', A, -35, -29, 'Hecha'),
      t('X19', 'Correr dos días por semana durante un mes', 'Forma física', A, -30, -2, 'Hecha'),
      t('X20', 'Examen de prueba de ofimática', 'Ofimática', D, 70, 100),
      t('X21', 'Corregir los supuestos en voz alta', 'Supuestos', D, 100, 125),
      t('X22', 'Primer test sin mirar los apuntes', 'Test', A, -32, -24, 'Hecha'),
      t('X23', 'Dos simulacros completos', 'Test', E, 115, 140),
      t('X24', 'Repaso final con las hojas resumen', 'Temario', E, 125, 148),
    ],
    hitos: [
      { hito: 'Día del examen', fecha: mas(150), nota: 'Llevar el DNI y dos bolígrafos' },
      { hito: 'Primera vuelta acabada', fecha: mas(24), nota: '' },
      { hito: 'Primer simulacro', fecha: mas(40), nota: '' },
      { hito: 'Segunda vuelta acabada', fecha: mas(95), nota: '' },
      { hito: 'Supuestos al día', fecha: mas(125), nota: '' },
      { hito: 'Test de los temas 1 al 5', fecha: mas(9), nota: '' },
      { hito: 'Plan hecho', fecha: mas(-28), nota: '' },
    ],
    // «Práctica» reúne dos frentes. «Trámites», «Casa» y «Forma física» no gastan horas de estudio.
    frentes: [
      { frente: 'Temario', bolsa: 'Temario', palabras: ['tema', 'temas'] },
      { frente: 'Test', bolsa: 'Test', palabras: ['simulacro', 'preguntas'] },
      { frente: 'Supuestos', bolsa: 'Práctica', palabras: ['supuesto'] },
      { frente: 'Ofimática', bolsa: 'Práctica', palabras: ['hojas de cálculo'] },
      { frente: 'Trámites', bolsa: '', palabras: [] },
      { frente: 'Casa', bolsa: '', palabras: [] },
      { frente: 'Forma física', bolsa: '', palabras: [] },
    ],
    etapas: [
      { etapa: 'Primera vuelta', horas: { 'Temario': 7, 'Test': 3, 'Práctica': 3 }, desde: mas(-28), tarea: '', estado: '' },
      { etapa: 'Repaso con test', horas: { 'Temario': 5, 'Test': 5, 'Práctica': 3 }, desde: null, tarea: 'X09', estado: 'En curso' },
      { etapa: 'Últimas semanas', horas: { 'Temario': 4, 'Test': 6, 'Práctica': 4 }, desde: null, tarea: 'X12', estado: 'Hecha' },
    ],
    horario: [jornada('Lunes', '2', '21:00'), jornada('Martes', '2', '21:30'), jornada('Miércoles', '2', '21:30'), jornada('Jueves', '2', '21:00'),
      jornada('Viernes', '0', ''), libre('Sábado'), libre('Domingo')],
    sesiones: [{ id: 'S-demo-0001', fecha: lunes, frente: 'Temario', minutos: 90, tarea: '' }],
    eventos,
    festivos: [{ fecha: sem(9), nombre: 'Fiesta de prueba' }],
  };
}
