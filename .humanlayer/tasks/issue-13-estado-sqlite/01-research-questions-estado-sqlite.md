---
type: research-questions
task: issue-13-estado-sqlite
---

# Research questions

## A · Orquestación del Intake (`intake/src/intake.ts`, `asociar.ts`, `evaluar.ts`, `similitud.ts`)
1. ¿Cómo fluye hoy `procesarBandeja` de punta a punta: qué contiene `Estado`, en qué orden se procesan los mensajes, cómo se asignan los IDs `P-NNNN`, y qué datos de cada pedido/mensaje anterior consultan la asociación por hilo, por ID en asunto y la detección de duplicados (incluida la ventana temporal)? ¿Qué partes de `Estado` son derivables de otras?
2. ¿Qué forma exacta tienen `ResultadoIntake`, `Pedido`, `Mensaje`, `Evento`, `Aviso`, fusiones, posibles duplicados, derivaciones y `ErrorLectura` en `intake/src/tipos.ts`? ¿Qué campos son opcionales, fechas (Date vs string), arrays anidados? ¿Cómo se serializan hoy (p. ej. en `esperado.json`)?
3. ¿Cómo se construye hoy el resultado final (orden de pedidos, eventos, avisos) y hay dependencia del orden de llegada (p. ej. sort por `recibidoEn`, desempates)? ¿Qué pasa con un mensaje cuyo `recibidoEn` es anterior a otros ya procesados?

## B · CLI, resumen, lectores y tests (`intake/src/cli.ts`, `resumen.ts`, `bandeja.ts`, `lectores/`, `test/`)
4. ¿Cómo arma `cli.ts` el `Reporte` y qué consume `resumen()`? ¿Cómo devuelven los lectores/`bandeja.ts` los mensajes y los `ErrorLectura` y qué es `idOrigen` para cada tipo de entrada?
5. ¿Qué cubren `test/escenario.test.ts`, `test/privacidad.test.ts`, `test/cli.test.ts` y `test/ayudas.ts`, y qué patrones usan (node:test, fixtures, comparación con `esperado.json`, chequeo de "sin contenido")? ¿Qué es CA-22?

## C · `node:sqlite` y entorno
6. ¿Qué API ofrece `node:sqlite` en la versión de Node del repo (`DatabaseSync`, `prepare`, `exec`, transacciones, tipos devueltos, `:memory:`, flags experimentales/warnings, soporte de `tsc` con `@types/node` 26)? ¿Cómo se manejan transacciones (BEGIN/COMMIT/ROLLBACK) y qué pasa ante una excepción a mitad? ¿Emite ExperimentalWarning en stderr y afecta a `node --test`?
7. ¿Qué dice `tsconfig.json` (modo de ejecución TS directa con node, `erasableSyntaxOnly`, extensiones `.ts` en imports) y `package.json` (`engines`)?

## D · Documentación y decisiones previas
8. ¿Qué dicen `docs/decisiones.md`, `intake/README.md` y `.humanlayer/tasks/intake-recepcion/` (03 design discussion, 05 spec) sobre privacidad del contenido, eventos/avisos, la orquestación de #5 y la lectura real fuera de alcance?

## Key Context Pointers
- `intake/src/intake.ts:12` (`Estado`), `intake/src/intake.ts:159` (`procesarBandeja`)
- `intake/src/cli.ts`, `intake/src/resumen.ts`, `intake/src/tipos.ts`, `intake/src/bandeja.ts`, `intake/src/lectores/`
- `intake/fixtures/bandeja-demo/` (incluye `esperado.json`), `intake/test/escenario.test.ts`, `intake/test/privacidad.test.ts`
- `.humanlayer/tasks/intake-recepcion/`, `.humanlayer/tasks/issue-5-asociacion-orquestacion/`, `.humanlayer/tasks/issue-6-cli-demo-e2e/`
- `docs/decisiones.md`, `intake/README.md`, `.gitignore`
- Node: https://nodejs.org/api/sqlite.html (local: Node v24.23.0; `engines` dice >=26)
