---
task: issue-13-estado-sqlite
type: spec-funcional
repo: legales-pedidos
fuentes: ticket.md, 02-research-estado-sqlite.md, 02c-hallazgos-sqlite.md, 03-design-discussion-estado-sqlite.md (D1–D16, sin preguntas abiertas)
---

# Spec funcional: estado persistente en SQLite y procesamiento incremental (#13)

Comportamiento observable de la API de estado del Intake (`intake/src/store.ts`), de la función `armarReporte` y del CLI de #6, que no cambia. No hay UI ni comando nuevo. El comando `recibir` y el flag `--base` son de #14, así que no aplican anchos de pantalla.

**Numeración.** Los CA de este issue usan el prefijo `CA-S` para no chocar con `CA-1…CA-24` de [04-spec-funcional-intake](../intake-recepcion/04-spec-funcional-intake.md), que siguen vigentes y nombran tests existentes. Si algo no coincide, la precedencia es: [03-design-discussion](03-design-discussion-estado-sqlite.md) > [02-research](02-research-estado-sqlite.md) > [ticket](ticket.md).

**Datos.** Todos ficticios, con dominio `@empresa.test`: Laura Gómez `laura.gomez@empresa.test`, Martín Ruiz `martin.ruiz@empresa.test`, Sofía Paz `sofia.paz@empresa.test`. Empresas: Acme Logística S.A., Beta Transportes S.A. y Limpiezas Sur S.R.L. Las bases de los tests viven en carpetas `mkdtemp` del sistema, nunca dentro del repo.

## Vocabulario

- **Base:** archivo SQLite del Intake. Guarda los mensajes procesados completos, los pedidos, las fusiones, los posibles duplicados, las derivaciones, los avisos, los eventos, los errores de lectura y los cursores.
- **Tanda:** lo que un conector pasa de una vez: `{ mensajes, errores?, cursores? }`.
- **Resultado acumulado:** `ResultadoIntake` con todo lo guardado, en el mismo orden en que lo devolvería `procesarBandeja` (`store.leerResultado()`).
- **Orden de la demo:** los 19 mensajes de `fixtures/bandeja-demo/` ordenados por `(recibidoEn, idOrigen)` (comparación de strings, sin locale).

## Reglas (resumen de D5, D6 y D8)

1. **Idempotencia.** Un mensaje cuyo `idOrigen` ya está guardado, o ya apareció antes en la misma tanda, da `ya_procesado` y no cambia nada.
2. **Orden.** Cada tanda se ordena por `(recibidoEn, idOrigen)` y se procesa después de todo lo guardado. Lo guardado nunca se reprocesa ni se reordena.
3. **Mensajes fuera de orden.** Un mensaje con fecha anterior al último procesado se asocia igual contra los pedidos existentes, con las reglas de siempre:
   - por hilo, si su `hiloOrigen` cita un `idOrigen` guardado;
   - por ID en asunto o texto, si el pedido existe;
   - por duplicado, porque la ventana de 72 h es simétrica.

   Sus eventos, avisos y derivaciones llevan su propio `recibidoEn`, así que `en` puede no crecer a lo largo de las listas. **Límite:** la asociación no va hacia atrás. Un mensaje que cita un pedido que todavía no existe, o el original de un hilo que llega después de su respuesta, no se reasocia cuando aparece lo que faltaba.
4. **Atomicidad.** Cada tanda (mensajes, errores y cursores) queda guardada entera o no queda nada. Si falla, `procesarNuevos` lanza la excepción y la base queda como estaba.
5. **Resultado por entrada.** `procesarNuevos` devuelve una entrada por mensaje, en orden de procesamiento, y después una por error de lectura, en el orden en que llegaron. Cada entrada es `procesado` (con `pedidoId`), `ya_procesado` o `error`.

## Criterios de aceptación

### Ruta y archivo

**CA-S1 · La ruta se configura y no hay ruta por defecto.**
- Dado `resolverRutaBase('/srv/intake/estado.sqlite', { INTAKE_BASE: '/otra/base.sqlite' })`, cuando se resuelve, entonces da `/srv/intake/estado.sqlite`: el argumento gana.
- Dado `resolverRutaBase(undefined, { INTAKE_BASE: '/otra/base.sqlite' })`, cuando se resuelve, entonces da `/otra/base.sqlite`.
- Dado que no hay argumento ni `INTAKE_BASE`, o que el valor es `''` o `':memory:'`, cuando se resuelve, entonces lanza `RutaBaseInvalida`. El mensaje nombra `INTAKE_BASE` y la opción del argumento. No se crea ningún archivo.

**CA-S2 · La base nunca queda dentro del repo.**
- Dada una ruta dentro del repo (por ejemplo, `intake/estado.sqlite`, la raíz del repo o una carpeta fuera del repo que es un enlace simbólico a una carpeta del repo), cuando se llama a `abrirStore`, entonces lanza `RutaBaseInvalida` con la ruta en el mensaje y no crea el archivo.
- Dada una ruta cuya carpeta padre no existe, cuando se llama a `abrirStore`, entonces lanza `RutaBaseInvalida` con la ruta y el código (`ENOENT`) y no crea carpetas.
- Dada una ruta relativa, cuando se llama a `abrirStore`, entonces se resuelve contra el directorio de trabajo, igual que `--salida`.

**CA-S3 · Base nueva, permisos y persistencia.**
- Dada una ruta a un archivo que no existe, en una carpeta temporal fuera del repo, cuando se llama a `abrirStore`, entonces:
  - el archivo queda creado con modo `0600`;
  - tiene `PRAGMA user_version = 1` y las tablas `mensajes`, `pedidos`, `fusiones`, `posibles_duplicados`, `derivaciones`, `avisos`, `eventos`, `errores_lectura` y `cursores`;
  - `leerResultado()` da los seis arreglos vacíos, `leerErroresLectura()` da `[]` y `leerCursor('gmail')` da `null`.
- Dada una base con una tanda procesada, cuando se cierra y se vuelve a abrir, entonces `leerResultado()`, `leerErroresLectura()` y los cursores dan lo mismo que antes de cerrar.

**CA-S4 · Base incompatible: falla cerrado.**
- Dado un archivo con `user_version = 2`, o con `user_version = 0` y una tabla ajena, o que no es SQLite (texto plano), cuando se llama a `abrirStore`, entonces lanza `BaseIncompatible` con la ruta en el mensaje y el archivo queda byte a byte igual.
- Dada una base cuyos pedidos no son `P-0001…P-n` contiguos (alguien editó el archivo), cuando se llama a `procesarNuevos`, entonces lanza `BaseIncompatible`, la base no cambia y el store se puede seguir usando para leer.

**CA-S5 · Git ignora los archivos de base.**
Dado el `.gitignore` de la raíz, cuando se lo lee, entonces incluye `*.sqlite`, `*.sqlite-*`, `*.db` y `*.db-*` (este último cubre los `-journal`).

### Procesamiento incremental

**CA-S6 · Una tanda da lo mismo que `procesarBandeja`.**
Dada una base vacía y la bandeja de demo leída con `leerBandeja`, cuando se llama a `procesarNuevos({ mensajes, errores })`, entonces:
- `JSON.stringify(store.leerResultado())` es igual a `JSON.stringify(procesarBandeja(mensajes))`: 12 pedidos, 7 fusiones, 1 posible duplicado, 10 derivaciones y 6 avisos;
- devuelve 19 entradas `procesado` en el orden de la demo, cada una con su `idOrigen` y el `pedidoId` del pedido que creó o al que se sumó, y después 1 entrada `{ clase: 'error', archivo: 'chat/c08.json', motivo: 'autor_desconocido' }`;
- `leerErroresLectura()` da ese único error.

**CA-S7 · Idempotencia por `idOrigen`.**
- Dada la base con la demo ya procesada, cuando se vuelve a llamar a `procesarNuevos({ mensajes, errores })`, entonces devuelve 19 `ya_procesado` y 1 `error`. `leerResultado()` da el mismo JSON, ninguna tabla gana filas y `errores_lectura` sigue con 1 fila.
- Dada una tanda con el mismo mensaje dos veces, cuando se procesa, entonces la primera aparición es `procesado` y la segunda `ya_procesado`. La tanda `[...demo, ...demo]` sobre una base vacía da 19 `procesado`, 19 `ya_procesado` y el mismo resultado que CA-S6.

**CA-S8 · La numeración y las derivaciones siguen lo guardado.**
- Dada una base con `P-0001` y `P-0002` (NDA con Acme Logística S.A. y contrato de servicio con Limpiezas Sur S.R.L.), cuando se cierra, se reabre y llega un mensaje sin relación (NDA con Beta Transportes S.A.), entonces se crea `P-0003`.
- Dado un pedido completo y derivado en una tanda anterior, cuando en una tanda nueva se le suma otro mensaje por hilo, entonces no se agrega otra derivación ni otro evento `derivado_a_triage`.

**CA-S9 · La asociación compara contra los pedidos guardados.**
Dada una base con `P-0001` creado en la tanda 1 por un correo de Laura (`idOrigen` `nda-acme@empresa.test`, «NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos»), cuando en la tanda 2 llega:
- un correo de Laura con `hiloOrigen: ['nda-acme@empresa.test']`, entonces se suma a `P-0001` con fusión `hilo`;
- un correo de Laura con asunto «Consulta P-0001» (el ID en asunto exige ser solicitante, CA-13), entonces se suma a `P-0001` con fusión `id_en_asunto`;
- un chat de Martín con el mismo pedido redactado parecido dentro de las 72 h, entonces se suma a `P-0001` con fusión `duplicado` y Martín queda como solicitante.

**CA-S10 · Una tanda o varias dan lo mismo.**
- Dada la demo en su orden, cuando se parte en k = 0, 1, …, 19 y se procesan las dos partes como dos tandas en una base nueva, entonces para cada k el resultado acumulado es igual (por `JSON.stringify`) a `procesarBandeja(demo)`.
- Dada la demo en su orden, cuando se procesa en tres tandas (0–5, 5–12 y 12–19) cerrando y reabriendo el store entre cada una, entonces el resultado es el mismo.

**CA-S11 · Mensajes fuera de orden (regla 3).**
- Dada una base con `P-0001` creado por Laura a las 13:00 (NDA con Acme Logística S.A.), cuando en una tanda nueva llega un chat de Martín con el mismo pedido redactado parecido y fecha de las 12:30, entonces se fusiona por `duplicado` con `P-0001` (fusión con su `idOrigen`), Martín queda como solicitante, sus eventos `mensaje_asociado` y `solicitante_agregado` llevan `en` = 12:30 (anterior al `pedido_creado` de 13:00) y `P-0001.mensajes` queda `[original, chat]`, en orden de procesamiento.
- Dada una base donde una respuesta con `hiloOrigen: ['original@empresa.test']` creó `P-0001` porque el original no estaba, cuando en una tanda nueva llega el original con fecha anterior y otro texto, entonces crea `P-0002` y la respuesta sigue en `P-0001`.
- Dada la demo **en el orden de `leerBandeja`** (correos y después chats, sin ordenar por fecha), cuando se corta en k = 12 y se procesan las dos tandas, entonces salen 13 pedidos en vez de 12: `m06` («P-0005…») llega antes que `chat:c04`, que en la demo completa crea `P-0005`. Esto es la regla, no un error. Los pedidos de la tanda 1 conservan sus IDs.

**CA-S12 · Errores de lectura.**
- Dada una tanda con mensajes y errores, cuando se procesa, entonces los errores se guardan y se devuelven como `error`, después de las entradas de los mensajes y en su orden de llegada.
- Dado el mismo error (`archivo` y `motivo` iguales) en dos tandas, cuando se procesan, entonces se devuelve como `error` las dos veces pero queda una sola fila.
- Dada una tanda sin mensajes, con un error y un cursor, cuando se procesa, entonces el error queda registrado y el cursor avanza: un mail ilegible no frena la lectura.

**CA-S13 · Cursores clave-valor.**
- Dada una base nueva, cuando se lee `leerCursor('gmail')`, entonces da `null`.
- Dada `procesarNuevos({ mensajes: [], cursores: { gmail: '1001' } })`, cuando se lee el cursor, entonces da `'1001'`. Otra tanda con `{ gmail: '1002' }` lo sobrescribe, y `leerCursor('chat')` sigue en `null`.
- Dado un cursor guardado, cuando se cierra y se reabre la base, entonces el valor sigue ahí.
- No hay forma pública de escribir un cursor fuera de una tanda.

**CA-S14 · Una tanda que falla no deja nada.**
- Dada una base con la primera parte de la demo y el cursor `demo = 'a'`, cuando se procesa el resto con el cursor `demo = 'b'` y la escritura falla a la mitad (un trigger aborta un insert en `eventos`), entonces:
  - `procesarNuevos` lanza;
  - las 9 tablas, leídas desde otra conexión, quedan idénticas a antes;
  - `leerCursor('demo')` sigue en `'a'`;
  - después de sacar el trigger, la misma tanda se procesa bien en el mismo store (no quedó una transacción abierta).
- Dada una tanda donde el procesamiento falla en memoria con un mensaje malformado (`adjuntos: null`), cuando se procesa, entonces lanza, no queda ningún mensaje de la tanda guardado y el store sigue usable.

**CA-S15 · Un solo escritor.**
Dada otra conexión con una transacción de escritura abierta sobre la misma base, cuando se llama a `procesarNuevos`, entonces lanza (base bloqueada) sin escribir nada. Cuando la otra conexión termina, la misma tanda se procesa bien.

### Compatibilidad

**CA-S16 · El CLI y `procesarBandeja` no cambian ni crean bases.**
- Dado `npm start` y `npm start -- --salida <archivo>`, cuando se ejecutan, entonces stdout y el JSON son byte a byte iguales a los de antes del cambio. Los 182 tests existentes pasan sin cambios y `fixtures/bandeja-demo/esperado.json` no cambia.
- Dado el CLI corrido sobre la demo con `--salida`, con un directorio de trabajo temporal y `INTAKE_BASE` apuntando a un archivo de esa carpeta, cuando termina, entonces en la carpeta no aparece ningún `*.sqlite*` ni `*.db*` y el archivo de `INTAKE_BASE` no existe.
- Dados `src/intake.ts`, `src/cli.ts`, `src/reporte.ts` y `src/resumen.ts`, cuando se leen, entonces ninguno importa `node:sqlite` ni `store.ts`.
- Dada cualquier entrada, cuando se llama a `procesarBandeja`, entonces no modifica el arreglo de entrada y da lo mismo que hoy (sigue cubierto por `test/intake.test.ts` y `test/escenario.test.ts`).

**CA-S17 · Un solo armado del `Reporte`.**
- Dados `mensajesLeidos`, `erroresLectura`, `resultado` y `esperado`, cuando se llama a `armarReporte`, entonces las claves salen en este orden: `mensajesLeidos`, `erroresLectura`, `pedidos`, `fusiones`, `posiblesDuplicados`, `derivaciones`, `avisos`, `eventos`, `evaluacion`. `evaluacion` es `null` si `esperado` es `null`, y si no, es `evaluar(resultado, erroresLectura, esperado)`.
- Dada la demo, cuando se imprime `resumen(armarReporte(...))`, entonces es igual al stdout de `npm start` sin el salto de línea final.

### Privacidad

**CA-S18 · Lo que se lee de la base no tiene contenido (extiende CA-22).**
Dada la demo procesada en una base temporal, cuando se leen desde una segunda conexión todas las filas de `eventos`, `avisos` y `errores_lectura`, entonces su `JSON.stringify` no contiene ninguna de las cadenas sensibles que ya usa `test/privacidad.test.ts`: asuntos, líneas de cuerpo de más de 12 caracteres, nombres de adjuntos, base64 y valores de campos. Las tablas `mensajes` y `pedidos` sí guardan contenido, a propósito (regla del README, CA-S19). La API no imprime nada y los mensajes de `RutaBaseInvalida` y `BaseIncompatible` llevan solo la ruta, códigos, versiones e IDs de pedido.

**CA-S19 · El README documenta la base.**
Dado `intake/README.md`, cuando se lee, entonces:
- explica que el CLI de demo no persiste nada (reemplaza «todo el estado vive en memoria»);
- documenta la API para conectores (`resolverRutaBase` con argumento o `INTAKE_BASE`, `abrirStore`, `procesarNuevos`, `leerCursor`), la regla de mensajes fuera de orden y que no hay ruta por defecto;
- dice que el archivo SQLite **contiene el contenido de los mensajes y de los pedidos**, que tiene que vivir en infraestructura aprobada y fuera del repo, y que se crea con permisos `0600`.

## Qué queda afuera

- El comando `recibir`, el flag `--base`, la lectura de Gmail y el uso real de cursores (#14). Pub/Sub (#15).
- Que el CLI de #6 use la base.
- Reprocesar o reordenar tandas anteriores cuando llega un mensaje con fecha vieja (regla 3).
- Retención o purga del contenido guardado, cifrado en reposo y respaldo. Si hace falta, va en otro issue del dueño.
- Varios procesos escribiendo a la vez (CA-S15 solo garantiza que no se pisan) y optimizar la carga del estado.
- Migraciones: la base es nueva (v1). Cambiar `docs/decisiones.md` (no le pertenece a este issue).
- Tocar `intake/src/lectores/`, `fixtures/bandeja-demo/esperado.json` o `.github/workflows/`.
