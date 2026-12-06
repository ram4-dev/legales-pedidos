# #13 Intake · estado persistente en SQLite y procesamiento incremental

## Problema
Hoy el Intake procesa una carpeta entera en memoria y numera desde `P-0001` en cada corrida (`intake/src/intake.ts:159`, `procesarBandeja`). Para recibir mails reales que llegan de a poco (issues siguientes), el Intake tiene que recordar qué mensajes ya procesó, qué pedidos existen y cuál es el próximo ID. Si no, cada corrida duplica pedidos y rompe la detección de duplicados entre mensajes de distintas corridas.

## Resultado esperado
El Intake guarda su estado en una base SQLite local y procesa mensajes nuevos de forma incremental: un mensaje ya procesado (mismo `idOrigen`) no se vuelve a procesar, los IDs siguen la numeración anterior y la asociación (hilo, ID en asunto, duplicado dentro de la ventana) compara contra los pedidos guardados. Procesar la bandeja de demo de una vez o en dos tandas da los mismos pedidos.

## Criterios de aceptación
- [ ] Base SQLite con `node:sqlite` (sin dependencias nuevas). La ruta se configura (variable de entorno o argumento) y nunca queda dentro del repo; `.gitignore` cubre `*.sqlite`/`*.db`.
- [ ] API incremental (p. ej. `procesarNuevos(store, mensajes)`) con el resultado como unión de tipos: procesado, ya procesado (no hace nada) o error. Idempotente por `idOrigen`. Cada tanda en una transacción: si falla, no queda nada a medias.
- [ ] Guarda lo que hoy vive en memoria en `Estado` (`intake/src/intake.ts:12`: `mensajesPorId`, `pedidos`, `siguiente`, `derivados`, fusiones, posibles duplicados, derivaciones, avisos, eventos) y los errores de lectura (`ErrorLectura`) que le pasen los conectores en la tanda, para que un mail que no se puede leer quede registrado sin frenar el cursor.
- [ ] Mensajes que llegan fuera de orden: hoy `procesarBandeja` ordena la tanda por `recibidoEn`. Entre tandas no se reprocesa lo anterior; un mensaje con fecha anterior al último procesado se asocia contra los pedidos existentes igual (documentar la regla y testearla).
- [ ] API de cursores clave-valor (p. ej. `leerCursor(fuente)` / `guardarCursor(fuente, valor)`) para que los conectores guarden hasta dónde leyeron, en la misma transacción que la tanda.
- [ ] Test sobre `fixtures/bandeja-demo/` (de #6, base de `test/escenario.test.ts`): la bandeja de demo procesada en una tanda y en dos tandas (partida en cualquier punto) da el mismo `ResultadoIntake`; reprocesar la misma tanda no cambia nada; una tanda que falla a la mitad no deja estado.
- [ ] `procesarBandeja`, `npm start` y `npm start -- --salida` (CLI de #6) siguen funcionando igual, sin crear ninguna base; los 182 tests existentes pasan sin cambios en `esperado.json`.
- [ ] Una función reutilizable arma el `Reporte` (hoy se arma dentro de `intake/src/cli.ts`) para que el CLI y el comando `recibir` de #14 impriman el mismo `resumen()` (`intake/src/resumen.ts`).
- [ ] Eventos, avisos y logs siguen sin contenido (CA-22); `test/privacidad.test.ts` se extiende a lo que se lea de la base (eventos, avisos y errores persistidos). El contenido de los mensajes en la base es necesario para comparar duplicados: documentar en el README que el archivo SQLite tiene contenido y debe vivir en infraestructura aprobada.

## Módulos y estado
- Le pertenecen: `intake/src/store.ts` (o similar), cambios en `intake/src/intake.ts` para el modo incremental, sus tests, `.gitignore`, README.
- Es dueño del estado persistente del Intake: mensajes procesados, pedidos y próximo ID, y de la tabla de cursores. Los conectores (Gmail) solo usan la API de cursores; no escriben tablas.
- No toca lectores (`intake/src/lectores/`) ni la bandeja de demo salvo para tests.

## Contexto
- Decisión del dueño: estado en SQLite. Recepción real desde Gmail con OAuth de `legales@` y avisos por Pub/Sub pull (issues siguientes, que dependen de este).
- Diseño original: `.humanlayer/tasks/intake-recepcion/03-design-discussion-intake.md` (lectura real fuera de alcance de la v1 simulada) y orquestación de #5.

