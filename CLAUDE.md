# Ruta: contexto para Claude Code

Web app para el móvil que junta un plan a largo plazo, el turno de trabajo y el calendario. Quien llega sin clave ve una demostración con datos inventados; con clave, la app lee la hoja de Google de cada persona.

## Cómo trabajar
- En español. Explica qué hace cada pieza y por qué, e indica la capa: lógica, IA/prompting, integración, diseño o evaluación.
- Cambios pequeños y comprobables. Haz lo que te pido. Si ves otra mejora, apúntala al final y no la toques.
- Ejecuta una vez las pruebas de lo que hayas cambiado y la batería completa una vez al final.

## Reglas que no se negocian
1. **El código es público y los datos no.** Nada de esto entra en el repositorio: la dirección del servidor, el identificador de la hoja, claves, planes, horarios o eventos reales, ni nombres de empresas o personas. Tampoco en los mensajes de los commits. Los ejemplos y las pruebas usan datos inventados.
2. **Una sola fuente de cada cosa.** El plan vive en la hoja y las citas en Google Calendar. El móvil solo guarda la última lectura.
3. **El calendario se edita con cuidado:** de evento en evento, siempre con «Deshacer», sin tocar los que tienen invitados ni las series enteras, y solo si el evento sigue como se veía. En la hoja, la app solo escribe el estado de las tareas y las sesiones.
4. **Reglas fijas, sin IA**, salvo la voz: la IA solo convierte la frase en datos y nada se guarda sin confirmar.
5. **No inventar.** Si falta un dato, se muestra «falta» y no se calcula.
6. **Toda función que cambie la hoja** comprueba antes y después, se puede repetir sin duplicar nada y lo deshace todo si falla.
7. **Nada de una persona concreta en el código.** Frentes, bolsas, etapas y minutos hasta casa salen de la hoja.

## Datos (hoja de cálculo)
| Pestaña | Contenido | Quién escribe |
|---|---|---|
| Tareas | ID, Tarea, Frente, Fase, Empieza, Fecha límite, Horas previstas, Enlace, Estado, Nota | La persona; la app, solo Estado |
| Hitos | Hito, Fecha, Nota | La persona |
| Horas | Etapa, una columna por bolsa, y cuándo empieza: Desde el día, Desde la tarea, En estado | La persona |
| Frentes | Frente, Bolsa, Palabras | La persona |
| Horario | Semana normal: jornada, horas, horas de estudio, hora tope y minutos hasta casa | La persona |
| Sesiones | Tiempo dedicado: fecha, frente, minutos y tarea | La app |

Estados: Pendiente, En curso, Hecha, Aplazada y Descartada. Las dos últimas no están pendientes ni cuentan en el avance (`apartada()`). La lista está en `ESTADOS_` (`Codigo.gs`): cambiarla obliga a publicar otra versión en Apps Script.

Las filas de Tareas y de Hitos **no** están ordenadas por fecha, y hay tareas sin fecha.

## Turnos y estudio en el calendario
- Un día sin nada en el calendario **no** es un día libre: vale el Horario.
- «LABORABLE» y «LABORABLE TARDE» sustituyen al Horario de ese día. Puede haber dos.
- Un evento de todo el día que empieza por «Vacaciones» o «Festivo» es un día sin trabajo. Los festivos nacionales salen del calendario de festivos de Google.
- Los eventos de varios días o de todo el día no restan horas.
- «Estudio: …» es estudio previsto, no tiempo ocupado. De todo el día, lleva las horas de cada cosa en el título: «Estudio: temario 2 h · test 1 h».

## Reglas del reparto
- Una bolsa puede reunir varios frentes. Un texto que no encaja en ninguna no se adivina.
- La etapa es la última fila de Horas que ya ha empezado. Sin etapa no hay objetivos.
- Solo se propone en días sin bloques «Estudio:», nunca en festivo, y de hoy solo cuenta lo que queda.
- Los días libres no llevan reloj: cuentan sus horas de estudio.
- Con jornada partida en el Horario cuenta el descanso, menos una hora para comer (`MIN_COMIDA`). Con dos «LABORABLE», no.
- `porQue()` explica cada hueco. Si cambia una regla, cambia también la explicación.

## Dónde va cada cosa
- `backend/Codigo.gs` solo lee y escribe. Las reglas están en `reglas.js`: así un cambio de reglas no obliga a pegar nada en Apps Script.
- Los archivos `.gs` comparten espacio de nombres: no repetir nombres de constantes ni de funciones.
- Los textos de la hoja y del calendario entran como texto, nunca con `innerHTML`.
- `tests/google.js` imita a Google y ejecuta el `Codigo.gs` real. `npm run probar` abre la app con él.
- El calendario usa el servicio avanzado `Calendar` (API v3), no `CalendarApp`: da un ID a cada día de una serie y permite el permiso estrecho `calendar.events`.
- Al borrar, `Codigo.gs` guarda una copia 6 horas en la caché: Google puede perder el título y la hora de un día suelto de una serie.
- El servidor manda los eventos enteros; `partir()` los divide por días en el móvil.
- El modo claro u oscuro lo pone `tema.js` en `data-tema`. En los estilos no se usa `prefers-color-scheme`.
- Al publicar, subir `?v=` en `index.html` y en los import de `app.js` (una prueba comprueba que coinciden).
- `?demo&hora=18:10&dia=2026-12-26` enseña la demostración como si fuera ese día y esa hora.

## Pantallas: cada una responde a una pregunta
| Pantalla | Pregunta | Qué no lleva |
|---|---|---|
| Hoy | ¿Qué toca ahora? | Hitos, avance y horas de la semana |
| Calendario | ¿Cuándo? El reparto va en «Semana» | Avance |
| Ruta | ¿Por dónde voy? | Horas |
| Frentes | ¿Cómo va cada cosa? | Citas |

- Solo se desenfoca la barra, los avisos, los rótulos y los cuadros: hacerlo en cada tarjeta frena el móvil.
- `--segundo`, `--acento` y `--tarde` se leen sobre cualquier cielo (contraste de 4,5 o más). Si falla la prueba, se cambia el color, no la prueba.
- Verde: ahora y lo ya andado. Rojo: solo lo atrasado. Cada frente tiene un color fijo, por su orden en la hoja.
- El nombre accesible de un botón contiene el texto que se ve; lo que solo es para lectores de pantalla va en `.oculto`.
- En «Semana», lo que coincide se toca junto y abre el día: por separado sería más estrecho que 24 px.

## Voz
- Groq (`whisper-large-v3`) pasa el audio a texto y Claude (`claude-haiku-5-5`, sin razonamiento, salida JSON) lo convierte en datos. A Claude solo le llegan la frase, la fecha y los nombres de los frentes.
- Qué evento o tarea es lo decide `propuestaDeVoz()`, con reglas. Si hay varios parecidos, pregunta; lo que no se ha dicho queda vacío y marcado.
- Tope de 150 dictados al día en el servidor.
- `voz_demo.js` guarda respuestas reales y lo escribe `npm run grabar`. **Nunca se escriben ni se corrigen a mano.**
- La grabación se cancela desde los botones, no con el evento `close` del cuadro: llega tarde y cortaba la grabación siguiente.
- Al cambiar el prompt, volver a pasar `npm run evaluar` y `npm run grabar`, y apuntar aquí el resultado.

| Fecha | Cambio | Frases | Nuevas |
|---|---|---|---|
| 23 dic 2026 | Primera versión | 19 de 30 | – |
| 23 dic 2026 | Días pasados y futuros en listas separadas; «entro» y «salgo» explicados | 30 de 30, dos veces | 15 de 15, dos veces |
| 25 dic 2026 | Otros nombres de frentes en los ejemplos del prompt y en las frases | 28 de 30 | 14 de 15 |
| 25 dic 2026 | El mismo prompt, tres veces más (entre paréntesis, con `corregirDias()`) | 89 de 90 (90) | 42 de 45 (45) |

Grupo «confirmar» (30 frases, `npm run evaluar -- confirmar`), 25 dic 2026: 86 de 90 en tres pasadas (29, 29 y 28), igual con la regla. No se corrige nada mirando estas frases sin escribir otras nuevas para medirlo.

- Una medida no basta para comparar prompts: el modelo no contesta siempre igual. Medir cada uno tres veces, alternando.
- `corregirDias()` se escribió viendo los fallos de los dos primeros grupos. En el tercero ese fallo no apareció: ni confirmada ni desmentida.
- Fallos conocidos: «que la cena del jueves sea a las diez» devuelve además título y fecha (puede cambiar el nombre de la cita), y a veces un día de la semana sale siete días tarde.
- Unos 3,3 s y 0,0003 $ por frase. El 23 dic era alrededor de 1 s; no se sabe la causa, pero no es el prompt: el anterior tarda lo mismo.
