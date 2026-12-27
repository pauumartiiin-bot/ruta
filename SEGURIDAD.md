# Repaso de seguridad

Se pasa en cada versión grande y siempre que cambie el servidor, los permisos o la clave de acceso. La pregunta de fondo: ¿qué
puede hacer alguien que solo tenga el enlace? Que todo salga bien no demuestra que la app sea segura: la lista no lo cubre todo.

Último repaso: 27 dic 2026.

| Prueba | Cómo se comprueba | Resultado |
|---|---|---|
| Entrar sin permiso | Leer `doPost` (`Codigo.gs`): la clave se comprueba antes que nada. No hay `doGet` | Bien |
| Ver datos de otra persona | Cada persona publica su propio servidor sobre su propia hoja | No aplica |
| Claves a la vista | Buscar claves en los archivos y en todo el historial de Git | Bien: ninguna. La dirección del servidor tampoco está |
| `.env` en Git | `git check-ignore .env` y buscarlo en el historial | Bien: ignorado y nunca subido |
| Cantidades no válidas | Fechas, horas, minutos, estados e identificadores se validan en el servidor | Bien |
| Límite de uso | `contarDictado_` (`Voz.gs`): 150 dictados al día | Bien, con un matiz: cuenta sin cerrojo y varias peticiones a la vez podrían pasarse. Hace falta la clave |
| Adivinar la clave | 64 caracteres hexadecimales al azar; el servidor solo guarda su huella | Bien. No hay bloqueo por intentos |
| Engañar a la IA | Al modelo solo le llegan la frase, la fecha y los frentes; nada se guarda sin confirmar | Bien |
| Código en un texto | Nada de `innerHTML`; la CSP bloquea lo incrustado; los enlaces de la hoja solo pueden ser `http` o `https` | Bien |
| Fórmulas en la hoja | La app solo escribe estados de una lista, frentes que ya existen, fechas y minutos | Bien |
| Archivos subidos | Solo audio, con lista de formatos y tamaño máximo | Bien |
| Permisos de Google | `appsscript.json`: esta hoja, leer calendarios y editar eventos | Bien: no llega a otros archivos de Drive |

No aplican: precios, pagos, cupones, roles al registrarse y SQL.

## A mano, en Apps Script
- **Gestionar implementaciones:** solo una activa, la que usa la app.
- **Ejecuciones:** ninguna función que no reconozcas y que no sea `doPost`.
