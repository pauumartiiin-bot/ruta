# Ruta: qué toca ahora y cuánto tiempo libre tienes de verdad

[Probar la demostración](https://pauumartiiin-bot.github.io/ruta/), sin registro y con datos inventados · [Vídeo de 30 segundos](https://pauumartiiin-bot.github.io/ruta/docs/video.mp4) · [Código y detalles técnicos](README.md)

## El problema
Trabajo y estudio a la vez. Tenía el plan en un sitio, las citas en otro y el turno en la cabeza. El plan pedía unas horas por semana sin saber cuáles existían de verdad.

## La solución
Una web app para el móvil que lee el plan de una hoja de cálculo y las citas de Google Calendar. Dice qué toca ahora, calcula los huecos reales y propone cómo repartir el estudio.

## La decisión más importante
La IA solo entiende lo que dicto. Los huecos y el reparto son reglas, porque así son gratis, dan siempre el mismo resultado y se pueden explicar. Nada dictado se guarda sin que yo lo confirme.

## Cómo sé que funciona
Medí la voz con frases de respuesta conocida. La primera versión acertó 19 de 30. Tras cambiar las instrucciones y repetir la medida, llegó a 131 de 135. Los fallos que quedaban se parecían, así que los corregí con una regla y no con más instrucciones: 135 de 135.

Ese último dato era optimista, porque usaba las mismas frases con las que encontré los fallos. Con 30 frases nuevas, escritas por la IA y medidas tres veces, acertó 86 de 90. Los fallos que quedan están contados en el [repositorio](README.md#cómo-se-comprueba).

## Cómo la hice
Con Claude Code. Yo definí el problema, las reglas y los límites, elegí entre opciones y la probé con mi día a día. El código lo escribió la IA.

## Qué no hace
Es para una persona por hoja, no genera turnos rotativos y la voz no se ha medido con audio.

## Qué aprendí
Creía que, si a mí me funcionaba, estaba terminada. Pero mis áreas y mis horas estaban dentro del código, y nadie más podía usarla. También creía completas las reglas del horario, hasta que puse mi jornada partida y no contaba el descanso. Y con la IA vi que una nota perfecta engaña si pruebas con las mismas frases con las que corregiste: con frases nuevas bajó de 135 de 135 a 86 de 90.
