# Tareas issue 6

**Acopladas: T-A, T-B, T-C y T-D las hace un solo implementador, en este orden.** El motivo:
- T-C y la prueba de demo de T-A leen los fixtures de T-B.
- `privacidad.test.ts` usa `resumen()` de T-A.
- Una calibración en T-C puede reescribir fixtures de T-B o constantes que T-D documenta.

Referencias: `05-spec.md` de esta carpeta (que abajo aparece como «spec») y las specs madre de `../intake-recepcion/`. Se trabaja en `intake/`.

## T-A · `resumen.ts` + `cli.ts` + `cli.test.ts`
- **Archivos:** `src/resumen.ts`, `src/cli.ts`, `test/cli.test.ts`, `.gitignore` (con `reporte.json`).
- **Estado:** ninguno.
- **Qué hacer:** §5.10 y §3.4 de 05 madre; decisiones 1 y 2 de la spec. Los tests corren `spawnSync(process.execPath, ['src/cli.ts', ...], { cwd: <intake> })` sobre carpetas de `mkdtemp`. Para armar la bandeja chica, reutilizar el helper `eml()` de `test/bandeja.e2e.test.ts` (copiarlo o moverlo a `test/ayudas.ts`).
- **Tests:** las filas CA-6, CA-I1, CA-I2 y §3.4 de la tabla de la spec. La prueba de la demo (CA-24, CA-I3) se agrega al final de T-B, cuando ya existen los fixtures.
- **CA:** CA-6, CA-I1, CA-I2, §3.4.
- **Verificación:** `node --test test/cli.test.ts && npm run typecheck`.
- **Depende de:** nada nuevo (#2, #4, #5 ya mergeados).

## T-B · Bandeja `fixtures/bandeja-demo/`
- **Archivos:** `fixtures/bandeja-demo/correo/m01.eml`…`m12.eml`, `chat/c01.json`…`c08.json`, `directorio.json` (`U01`–`U05`), `esperado.json`. También la prueba de la demo en `test/cli.test.ts`.
- **Estado:** los fixtures.
- **Qué hacer:**
  - Tabla «Bandeja de demo» de 04 madre, §3.1–§3.3 de 05 madre y decisión 3 de la spec: redacción, fechas, adjuntos y esperado.
  - Solo `empresa.test` y razones sociales inventadas.
  - Correr `npm start` y revisar a mano el resumen.
  - Agregar a `cli.test.ts` la prueba «demo» (fila CA-24/CA-I3).
- **CA:** CA-24, CA-I3 (y deja la base de CA-1…CA-23).
- **Verificación:** `npm start; echo $?` imprime el resumen y `0`; `node --test test/cli.test.ts`.
- **Depende de:** T-A.

## T-C · `escenario.test.ts` + `privacidad.test.ts` (+ calibración)
- **Archivos:** `test/escenario.test.ts`, `test/privacidad.test.ts`. Solo si hace falta calibrar: fixtures de T-B; con el paso (b), `src/similitud.ts`, `src/normalizar.ts`, `src/clasificar.ts`, `src/extraer.ts` y sus tests, y `test/intake.e2e.test.ts`.
- **Estado:** ninguno. Solo con el paso (b), constantes de §5.6.
- **Qué hacer:**
  - `escenario`: T13 punto 4 de 06 madre. Agregar los chequeos de lectura de la fila CA-1…CA-5 de la spec. La ruta es `new URL('../fixtures/bandeja-demo', import.meta.url)` convertida a path, así no depende del cwd.
  - `privacidad`: T13 punto 5 de 06 madre y decisión 4 de la spec.
  - Si algo falla, seguir la decisión 5 de la spec y anotar cada ajuste en `07-progreso.md`.
- **Tests:** las filas CA-1…CA-5, CA-7…CA-21, CA-23 y CA-22 de la tabla de la spec.
- **CA:** CA-1…CA-23.
- **Verificación:** `node --test test/escenario.test.ts test/privacidad.test.ts && npm test`.
- **Depende de:** T-A, T-B.

## T-D · README
- **Archivos:** `README.md` (de `intake/`).
- **Estado:** ninguno.
- **Qué hacer:**
  - T13 punto 7 de 06 madre. Explicar qué muestra el resumen con el ejemplo de la decisión 1 de la spec.
  - Explicar el uso de `--salida` y sus errores (CA-I1, CA-I2).
  - Poner los valores finales de las constantes de `similitud.ts` y los campos mínimos como supuestos a validar con Legales.
  - Sacar «Elegir el stack» y «Definir los campos mínimos» de «Pendiente».
- **CA:** criterio README del ticket.
- **Verificación:** `cd intake && npm install && npm run typecheck && npm test && npm start` en verde. Además, `grep -n "npm start -- --salida" README.md`.
- **Depende de:** T-C (por si cambian constantes).
