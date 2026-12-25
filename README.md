# Ruta

**Qué toca ahora y cuánto tiempo libre tienes de verdad.** Una web app para el móvil que junta un plan a largo plazo, el turno de trabajo y el calendario.

**[Abrir la demostración](https://pauumartiiin-bot.github.io/ruta/)**. Se abre directamente, sin registro. Los datos son inventados: una persona que trabaja en un hospital y prepara una oposición.

**[Leer el caso](CASO.md)**: el problema, las decisiones, cómo se midió y qué aprendí, en dos minutos.

**[Ver el vídeo](https://pauumartiiin-bot.github.io/ruta/docs/video.mp4)**: la app en 30 segundos, con subtítulos. La voz está generada con IA y los datos son inventados.

<a href="https://pauumartiiin-bot.github.io/ruta/docs/video.mp4"><img src="docs/video.jpg" width="220" alt="Ver el vídeo de 30 segundos: la pantalla Hoy de Ruta con un botón de reproducir"></a>

| Hoy | Semana | Reparto propuesto | Ruta | Frentes |
|---|---|---|---|---|
| ![Pantalla Hoy: cuánto queda para el siguiente bloque y lo que queda de día](docs/hoy.jpg) | ![Semana con turnos, citas y estudio](docs/semana.jpg) | ![Reparto de horas de la semana, con la explicación de cada hueco](docs/reparto.jpg) | ![El plan dibujado como un camino](docs/ruta.jpg) | ![Un bloque por frente, que se llena según lo hecho](docs/frentes.jpg) |

## El problema
Quien trabaja y estudia a la vez suele tener el plan en un sitio, las citas en otro y el turno en la cabeza. Un plan dice «estudia 13 horas esta semana» sin saber que el martes hay piscina y que el miércoles se sale a las siete de la tarde.

Ruta nació como herramienta personal para resolver eso en mi día a día, y la uso con mi propia hoja de cálculo. Esta versión separa la app de mis datos para poder enseñarla. El historial anterior es privado porque contenía mi plan personal: por eso este empieza con la app ya hecha.

## Qué hace
- **Hoy:** en qué estás, cuánto queda, qué vence y lo que queda de día.
- **Calendario:** mes, semana y día. Se añaden, mueven y borran eventos, con aviso si coinciden con algo y «Deshacer».
- **Reparto:** con las horas que quieres dedicar a cada cosa y los huecos reales, propone qué hacer cada día y explica de dónde sale cada hueco.
- **Ruta:** el plan como un camino de la montaña al mar, con fases, hitos y una piedra por tarea.
- **Frentes:** cada área, con su avance, sus retrasos y su meta.
- **Voz:** «dentista el jueves a las siete». La app enseña lo que ha entendido y no guarda nada hasta que la persona confirma.

## Decisiones
**La IA entiende la frase; las reglas deciden.** El modelo solo convierte lo dictado en datos (acción, día, hora). Qué evento es, si la fecha existe y si falta algo lo comprueba código normal, que siempre responde igual y se puede probar. Si hay cinco piscinas en el calendario, la app pregunta cuál.

**El reparto semanal no lleva IA.** Es una resta: hora tope, menos salida, menos vuelta a casa, menos citas. Con reglas es gratis, inmediato y se puede explicar en una frase. Un modelo no aportaría nada y podría inventar un hueco.

**No inventar.** Si falta la hora de salida de un día, la app dice «falta» y no calcula ese hueco.

**Google Sheets y Apps Script en lugar de un servidor propio.** Para una sola persona no cuesta nada, el plan se edita en una hoja que ya se conoce y el permiso se limita a esa hoja y al calendario. A cambio, tarda más que un servidor y no sirve para muchas personas.

**Dos fuentes, una sola app.** Sin clave, los datos salen de `datos_demo.js` y nada sale del navegador. Con clave, de la hoja de cada uno. Las pantallas y las reglas son las mismas, así que la demostración enseña la app de verdad.

## Cómo funciona
```
Móvil (web estática)
  ├─ sin clave ─► datos inventados, en el navegador
  └─ con clave ─► Apps Script, vinculado a la hoja
                    ├─► Google Sheets: lee todo; escribe solo el estado de las tareas y las horas apuntadas
                    ├─► Google Calendar: lee; crea, cambia y borra eventos de uno en uno
                    ├─► Groq (Whisper): audio → texto
                    └─► Claude: texto → datos (solo recibe la frase, la fecha y los nombres de los frentes)
```

| Archivo | Capa | Qué hace |
|---|---|---|
| `reglas.js` | Lógica | Vencimientos, huecos, reparto y de qué evento habla una frase. Sin IA |
| `backend/Voz.gs` | Prompting e integración | El prompt, el audio a texto y la frase a datos. No guarda nada |
| `backend/Codigo.gs` | Integración | Comprueba la clave, lee la hoja y el calendario, y guarda los cambios |
| `backend/Preparar.gs` | Automatización | Crea en la hoja las pestañas y columnas que necesita la app |
| `app.js`, `paisaje.js`, `estilos.css`, `tema.js` | Diseño | Pantallas, dibujo del camino, modo claro y oscuro |
| `datos_demo.js`, `voz_demo.js` | Demostración | La persona inventada y las respuestas guardadas del modelo |
| `tests/` | Evaluación | Pruebas de las reglas y del servidor, y medida de la IA |

HTML, CSS y JavaScript, sin dependencias ni compilación.

## Cómo se comprueba
- **Reglas y servidor:** más de 100 pruebas automáticas con datos inventados. El `Codigo.gs` real se ejecuta sobre una imitación de Google. Se pasan con cada subida en tres zonas horarias, porque varias pruebas fallaban fuera de la hora de España.
- **IA:** 75 frases escritas con su respuesta esperada, contra el modelo real.
  - Con la primera versión del prompt acertó 19 de 30. Al separar en la petición los días pasados de los futuros, 30 de 30, y 15 de 15 en frases escritas después.
  - Al cambiar los dos ejemplos de una sola acción, la primera medida bajó a 42 de 45. Para saber si era el prompt o el azar, se midieron los dos prompts tres veces: el nuevo acertó 131 de 135 y el anterior, 134.
  - Casi todos los fallos eran el mismo: «el sábado» entendido como el que ya pasó. Lo corrige una regla en el código, no más prompt. Con ella, el prompt actual acierta 135 de 135.
  - Ese último dato es optimista: la regla se escribió viendo esos fallos y se midió con las mismas frases. Por eso se midieron después otras 30 frases, fijadas antes de medir: 29, 29 y 28 aciertos de 30, los mismos con la regla que sin ella. El fallo que corrige no apareció, así que sigue sin confirmar.
  - Esas 30 las escribió Claude, que conocía el prompt y las anteriores: es una prueba más débil que si las hubiera escrito otra persona. Quedan dos fallos a la vista: al pedir solo otra hora, a veces cambia también el nombre de la cita; y dos veces entendió «el jueves» o «el martes» como el de una semana después.
- **Accesibilidad:** revisión automática con axe de todas las pantallas, en claro y oscuro, sin fallos en la última pasada. Eso no sustituye a probarla con un lector de pantalla.

## Límites
- Es para una persona por hoja: no hay registro ni cuentas.
- El plan se crea y se edita en la hoja, no en la app.
- No genera turnos rotativos: hay una semana normal y los días distintos se marcan en el calendario con «LABORABLE». Cuenta el hueco de después del trabajo y, con jornada partida, el descanso menos una hora para comer. No cuenta el de antes de entrar.
- Funciona con la hora de España y en español.
- Sin conexión enseña la última lectura, pero no guarda cambios.
- La voz se ha medido con texto escrito, no con audio. La IA tarda unos 3 segundos por frase.
- La IA se equivoca a veces. En la demostración se han dejado sus fallos: un miércoles entiende «dentista a las siete» como las 7:00 (y la app avisa de que lo compruebes), y un sábado no encuentra la matrícula.

## Probar en el ordenador
Hace falta Node 22 o posterior.
```
npm test          # todas las pruebas
npm run probar    # la app en http://localhost:8020 (la clave de prueba son 64 ceros)
npm run evaluar   # 75 frases contra el modelo real (hace falta una clave en .env)
npm run grabar    # guarda las respuestas del modelo para la demostración (también)
```

Para usarla con tu propia hoja: [PUBLICAR.md](PUBLICAR.md).

## Privacidad
- En el repositorio no hay datos reales, ni la dirección del servidor, ni claves.
- La dirección, la clave y la última lectura se guardan en el dispositivo. Apps Script solo guarda la huella (hash) de la clave.
- Al dictar, el audio va a Groq y la frase a Claude. La agenda y las tareas no salen de Google y del móvil.
- El script solo puede abrir su hoja, ver los calendarios y editar eventos. No toca eventos con invitados ni series enteras.

## Licencia
Solo consulta: puedes ver el código, usar la demostración y ejecutarla en tu equipo para evaluarla. Para reutilizarlo hace falta permiso. El texto completo está en [LICENSE](LICENSE).
