# Usar Ruta con tu hoja

## 1. La hoja
Una hoja de cálculo de Google con estas tres pestañas y los títulos en la primera fila:

| Pestaña | Columnas |
|---|---|
| Tareas | ID, Tarea, Frente, Fase, Empieza, Fecha límite, Horas previstas, Enlace, Estado, Nota |
| Hitos | Hito, Fecha, Nota |
| Horas | Etapa y una columna por cada bolsa de horas (por ejemplo, Temario y Test) |

**Estado** puede ser Pendiente, En curso, Hecha, Aplazada (quizá más adelante) o Descartada (ya no se hará). Las dos últimas no salen como pendientes ni cuentan en el avance.

En **Extensiones → Apps Script**, crea un archivo `Preparar`, pega `backend/Preparar.gs` y ejecuta `prepararHoja`. Crea las pestañas Horario, Sesiones y Frentes, y añade las columnas que faltan. No cambia ninguna celda que ya tenga algo, y si algo falla lo deshace.

Después, rellena:

- **Horario:** tu semana normal. «Minutos hasta casa» es lo que tardas en llegar; si trabajas en casa, 0.
- **Frentes:** la **Bolsa** de cada frente es la columna de Horas en la que cuenta. Varios frentes pueden compartirla y, si se deja vacía, en ese frente no se cuentan horas. En **Palabras**, separadas por comas, lo que escribes en los eventos «Estudio: …»; si un título encaja en varias filas, gana la primera.
- **Horas:** cuándo empieza cada etapa. Con un día («Desde el día»), con una tarea («Desde la tarea», su ID, y «En estado», por ejemplo Hecha) o con las dos cosas. Vale la última que ya haya empezado.

## 2. Apps Script
1. Crea un archivo `Codigo` y pega `backend/Codigo.gs`. Crea otro `Voz` y pega `backend/Voz.gs`.
2. En **Configuración del proyecto**, marca **Mostrar el archivo de manifiesto "appsscript.json" en el editor** y sustitúyelo por `backend/appsscript.json`.
3. Ejecuta `probarLectura` y acepta los permisos: esta hoja, ver tus calendarios, ver y editar eventos, y conectarse a un servicio externo (la voz). Google avisará de que la app no está verificada: es normal, porque el script es tuyo.
4. Compara los recuentos del registro con los tuyos y revisa los avisos.
5. Ejecuta `probarEdicion`. Crea dos eventos de prueba dentro de un año, los mueve, los borra, los recupera y no deja nada. Tienen que salir 10 ✅.
6. Ejecuta `crearClave` **una vez** y guarda la clave del registro en tu gestor de contraseñas.
7. **Voz (opcional):** en **Configuración del proyecto → Propiedades de la secuencia de comandos**, añade `GROQ_API_KEY` y `ANTHROPIC_API_KEY`. Ejecuta `probarVoz`: tienen que salir 2 ✅.
8. **Implementar → Nueva implementación → Aplicación web**. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario**. Copia la dirección que acaba en `/exec`.

«Cualquier usuario» significa que la dirección contesta a cualquiera, pero sin la clave solo devuelve un error.

## 3. En el móvil
Abre la app, añádela a la pantalla de inicio y, ya desde ahí, ve a **Ajustes → Usar mi hoja**. Pega la dirección y la clave. Se guardan solo en ese dispositivo.

## Cuando algo cambie
- **Pantallas y reglas:** sube el número `?v=` en `index.html` y en `app.js`.
- **`Codigo.gs` o `Voz.gs`:** pégalo otra vez y ve a **Implementar → Gestionar implementaciones → Editar → Versión: Nueva versión**. La dirección no cambia.
- **Si pierdes el móvil:** ejecuta `crearClave` otra vez. La clave anterior deja de valer al momento.
