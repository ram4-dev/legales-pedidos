# Issue 4 · Intake · evaluación contra el resultado esperado

Fuentes: `ticket.md`, `02-research-evaluar.md`, `intake-recepcion/05-spec-tecnica-intake.md` §3.3, §5.9, §6; `04-spec-funcional-intake.md` CA-23; T11 de `06-tareas-intake.md`; tipos en `intake/src/tipos.ts` (#1). Función pura: sin estado, sin I/O, sin migraciones. Lee solo tipos; los tests arman `ResultadoIntake` a mano.

## Decisiones tomadas

| # | Hueco | Decisión | Motivo / evidencia |
|---|---|---|---|
| D1 | Denominador 0 | `precision = vp/(vp+fp)`, `recall = vp/(vp+fn)`; cada una vale 1 si su propio denominador es 0 (independientes). | CA-23: "si un denominador es 0, la métrica vale 1"; §5.9 `metrica`. |
| D2 | Pedido sin evento `pedido_incompleto` | Aporta 0 pares obtenidos. Se toma el primer evento (orden del arreglo `eventos`) con `accion === 'pedido_incompleto'` y `pedidoId` del pedido; `detalle.campos ?? []`. | §5.9 "primer `pedido_incompleto` de cada pedido"; §5.8 emite `pedido_incompleto` al crear, en orden. |
| D3 | Pedidos sobrantes en faltantes al ingresar | Se incluyen: sus pares (origen, campo) cuentan como FP. Origen = `pedido.mensajes[0]`. | Es la lectura literal de "de cada pedido"; un pedido sobrante es un error que debe penalizar. |
| D4 | `candidato` de `PosibleDuplicado` | Es un ID de pedido (spec técnica l.201: `"candidato": "P-0001"`). Se resuelve a `mensajes[0]` del pedido con ese id; si no existe, se usa el valor literal (queda como FP). | §4 y ejemplo §3.4; `esperado.candidatoOrigen` es un idOrigen. |
| D5 | Duplicado cuyo pedido destino no existe | `fusion.pedidoId` sin pedido en `r.pedidos` → origen literal = `pedidoId`; cuenta como FP. No lanza. | Función total; datos incoherentes se reflejan como error medido, no como excepción. |
| D6 | `pedidos.obtenidos` | `r.pedidos.length` (incluye sobrantes). `esperados = e.pedidos.length`. | Permite ver `obtenidos - esperados` junto con 'pedido sobrante'. |
| D7 | Clave de emparejamiento | Origen esperado = mensaje con `motivo === 'origen'` (si hubiera varios o ninguno, el primero con ese motivo; si ninguno, `mensajes[0]`). Origen obtenido = `pedido.mensajes[0]`. Si dos pedidos obtenidos tienen el mismo origen, el segundo es 'pedido sobrante'. | §5.9; ticket "no por su ID". Caso degenerado definido para que sea determinista. |
| D8 | `posiblesDuplicados` salida | `esperados = e.posiblesDuplicados.length`; `marcados = r.posiblesDuplicados.length`; `coinciden` = pares (idOrigen, origen candidato) únicos presentes en ambos. | §4 `Evaluacion`; CA-23 "esperados vs marcados". |
| D9 | Formato de `problema` | `falta pedido`; `pedido sobrante`; `tipo: esperado <a>, obtenido <b>`; `estado: esperado <a>, obtenido <b>`; `solicitantes: esperado [a, b], obtenido [c]` (arreglos con `, ` entre elementos y corchetes; mismo orden, comparación elemento a elemento); `faltantes: esperado [x, y], obtenido []`. Una `Diferencia` por cada campo distinto, en ese orden (tipo, estado, solicitantes, faltantes). | Ejemplo §5.9; solo IDs, tipos, estados, emails y nombres de campo (§6). |
| D10 | `Diferencia.origen` / `pedidoId` | `origen` = origen del par. `pedidoId` presente solo si existe pedido obtenido ('pedido sobrante' y desajustes); ausente en 'falta pedido'. | Tipo `Diferencia` (`pedidoId?`). |
| D11 | `faltantes` orden | Se compara **como conjunto** (sin importar el orden); solicitantes sí con orden. Texto de la diferencia muestra el arreglo tal cual vino. | §5.9 pide orden solo para `solicitantes`; el orden de faltantes lo fija el Intake y no es contrato de producto. |
| D12 | Orden de `diferencias` | Primero esperados en el orden de `e.pedidos` (falta/desajustes), luego sobrantes en el orden de `r.pedidos`. | Determinismo para tests. |
| D13 | Errores de lectura | Pares únicos `archivo + '\u0000' + motivo`. `esperados = e.erroresLectura.length`, `obtenidos = errores.length`, `coinciden` = pares únicos en ambos. | §5.9. |
| D14 | Pares/duplicados repetidos | Todos los conjuntos se tratan como conjuntos (se desduplican). | VP/FP/FN "por conjuntos" (§5.9). |
| D15 | Orden de `motivo` en esperado | Se toman como duplicados esperados los mensajes con `motivo === 'duplicado'`; los de `hilo`/`id_en_asunto` no entran en métricas. | CA-23: solo fusiones con motivo `duplicado`. |

## Criterios de aceptación

- **CA-1** Dado un resultado y un esperado con una fusión `duplicado` esperada y obtenida, cuando se evalúa, entonces `duplicados.vp = 1`. Los pares se arman con (`idOrigen`, origen del pedido destino) y no dependen del `pedidoId` (D5, D14).
- **CA-2** Dado una fusión `duplicado` obtenida pero no esperada (FP) y otra esperada no obtenida (FN) además del VP, cuando se evalúa, entonces `duplicados = { vp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 }`.
- **CA-3** Dado resultado sin fusiones `duplicado` y esperado sin mensajes `duplicado`, cuando se evalúa, entonces `duplicados` tiene `vp=fp=fn=0`, `precision=1`, `recall=1`. Con solo FP (sin esperados) `recall = 1` y `precision = 0`; con solo FN, `precision = 1` y `recall = 0` (D1).
- **CA-4** Dado fusiones con motivo `hilo` o `id_en_asunto`, cuando se evalúa, entonces no afectan las métricas de duplicados (D15).
- **CA-5** Dado un pedido obtenido cuyo `mensajes[0]` coincide con el origen esperado pero con otro `id` (p. ej. `P-0009`), cuando se evalúa, entonces se empareja y no genera 'falta pedido' ni 'pedido sobrante' (D7).
- **CA-6** Dado un pedido con eventos `pedido_incompleto` repetidos (el primero con `campos: ['plazo','contraparte']`, otro posterior con `['plazo']`), cuando se evalúa, entonces los obtenidos de ese pedido son los del primero. Los esperados son los de `faltantesAlIngresar`; VP/FP/FN y métrica se calculan sobre pares (origen, campo) (D2).
- **CA-7** Dado un pedido sin evento `pedido_incompleto` y `faltantesAlIngresar` vacío, cuando se evalúa, entonces aporta 0 pares y, sin otros datos, `faltantesAlIngresar` tiene precisión y recall 1. Con `faltantesAlIngresar` no vacío y sin evento, aporta FN.
- **CA-8** Dado un pedido obtenido sobrante con evento `pedido_incompleto`, cuando se evalúa, entonces sus pares cuentan como FP de faltantes al ingresar (D3).
- **CA-9** Dado un esperado sin pedido obtenido, cuando se evalúa, entonces `diferencias` incluye `{ origen, problema: 'falta pedido' }` sin `pedidoId`; dado un pedido obtenido sin esperado, incluye `{ origen, pedidoId, problema: 'pedido sobrante' }`. `pedidos.esperados` y `.obtenidos` son los largos de `e.pedidos` y `r.pedidos` (D6, D10).
- **CA-10** Dado un par emparejado con `tipo` distinto (esperado `nda`, obtenido `desconocido`), cuando se evalúa, entonces hay una diferencia `tipo: esperado nda, obtenido desconocido` con `origen` y `pedidoId` (D9).
- **CA-11** Dado un par con `estado` distinto, o con `solicitantes` distintos (otro email, o mismos emails en otro orden), o `faltantes` distintos como conjunto, cuando se evalúa, entonces hay una diferencia por cada campo con los textos de D9. Faltantes en distinto orden pero iguales como conjunto no generan diferencia (D11).
- **CA-12** Dado un par con tipo y estado distintos a la vez, entonces hay dos diferencias, en orden tipo, estado (D9, D12). Dado un par sin desajustes, entonces no hay diferencias.
- **CA-13** Dado un `PosibleDuplicado` con `candidato: 'P-0001'` y pedido `P-0001` con origen `m01`, esperado `{ idOrigen, candidatoOrigen: 'm01' }`, cuando se evalúa, entonces `posiblesDuplicados = { esperados: 1, marcados: 1, coinciden: 1 }`. Con candidato inexistente o distinto, `coinciden = 0` sin lanzar (D4, D8).
- **CA-14** Dado `errores` y `e.erroresLectura` con un par (`archivo`, `motivo`) igual y otro con mismo archivo y distinto motivo, cuando se evalúa, entonces `erroresLectura = { esperados: 2, obtenidos: 2, coinciden: 1 }` (D13).
- **CA-15** Dado cualquier entrada con contenido (`cuerpo`, asuntos, nombres de adjuntos, valores de `campos`) en pedidos y mensajes, cuando se evalúa, entonces el JSON de `Evaluacion` no contiene esos valores: los textos de `problema` solo tienen IDs, tipos, estados, emails y nombres de campos (CA-22 y §6).
- **CA-16** Dado `metrica(vp, fp, fn)`, entonces devuelve `{ vp, fp, fn, precision, recall }` con D1 (p. ej. `metrica(0,0,0)` → 1 y 1; `metrica(1,1,1)` → 0.5 y 0.5; `metrica(0,2,0)` → precision 0, recall 1).
- **CA-17** Dado un resultado vacío y un esperado vacío, cuando se evalúa, entonces todas las métricas valen 1, los contadores 0 y `diferencias` es `[]`. La función no muta sus argumentos.

Errores: la función es total; datos incoherentes (D4, D5) se miden, no lanzan. Estados vacíos: CA-3, CA-7, CA-17. UI: no aplica (sin anchos de pantalla). Afuera: leer `esperado.json` del disco y validar su forma (T6/T12), `resumen`, CLI, umbrales y toda lógica del Intake.

## Especificación técnica

**Forma de los datos.** Los tipos `Esperado`, `Metrica`, `Diferencia`, `Evaluacion` ya existen en `tipos.ts`; no se tocan. Dos formas consideradas para el cruce `evaluar` ↔ llamador (T12):
- A: `evaluar(r, errores, e)` recibe `ResultadoIntake` y errores por separado y devuelve `Evaluacion` (§5.9).
- B: `evaluar(reporte, e)` recibiendo el `Reporte` ya armado.
Se elige **A**: `Reporte` incluye `evaluacion`, así que B obligaría a construirlo con un campo aún vacío (estado a medio armar) y acoplaría a quien llama con la forma del reporte. A es una función pura de tres entradas inmutables; el único dueño del estado queda en el llamador (CLI) y `evaluar` no conoce `Reporte`. Es la firma de §5.9.

**Interfaz** (`intake/src/evaluar.ts`, exporta solo estas dos):
```ts
export function evaluar(r: ResultadoIntake, errores: readonly ErrorLectura[], e: Esperado): Evaluacion;
export function metrica(vp: number, fp: number, fn: number): Metrica;
```
Ayudas internas no exportadas: `origenDe(pedido)`, `clave(...partes)` (separador `\u0000`), `contar(a: Set, b: Set)` → `{vp, fp, fn}`. Se usa `import type` y `.ts` en imports, sin `enum` ni parameter properties (`erasableSyntaxOnly`). Sin dependencias nuevas; sin `any`.

**Algoritmo.**
1. Índices: `porId: Map<id, Pedido>`; `porOrigen: Map<origen, Pedido>` (primer pedido por origen; los repetidos van a sobrantes, D7).
2. Duplicados (D5, D14, D15): obtenidos = fusiones `duplicado` → `clave(idOrigen, origenDe(porId.get(pedidoId)) ?? pedidoId)`; esperados = por pedido esperado, mensajes `duplicado` → `clave(idOrigen, origenEsperado)`.
3. Posibles duplicados (D4, D8): `clave(idOrigen, porId.get(candidato)?.mensajes[0] ?? candidato)` vs `clave(idOrigen, candidatoOrigen)`.
4. Faltantes al ingresar (D2, D3): por cada pedido, primer evento `pedido_incompleto` con ese `pedidoId` → `clave(origen, campo)`; esperados desde `faltantesAlIngresar`.
5. Pedidos y diferencias (D6–D12).
6. Errores de lectura (D13).

**Seguridad y privacidad.** Solo lee IDs, tipos, estados, emails (`solicitantes`), nombres de campo, archivos y motivos; nunca `campos`, `adjuntos` ni mensajes. Sin I/O ni red. Sin migraciones.

**Archivos a tocar:** crear `intake/src/evaluar.ts` y `intake/test/evaluar.test.ts`. No tocar `tipos.ts`, `ayudas.ts` ni `package.json`. Estado que escribe: ninguno.

**Tests** (`node:test` + `node:assert/strict`, imports `.ts`, `import type`; helpers locales `pedido(parcial)`, `resultado(parcial)`, `esperado(parcial)` dentro del test para no tocar `ayudas.ts`).

## CA → test

| CA | Test (`intake/test/evaluar.test.ts`) |
|---|---|
| CA-1 | `duplicado esperado y obtenido es un VP, sin depender del id` |
| CA-2 | `VP + FP + FN dan precision 0.5 y recall 0.5` |
| CA-3 | `sin fusiones ni esperados: 1 y 1` (y variantes solo FP / solo FN) |
| CA-4 | `fusiones por hilo o id_en_asunto no cuentan como duplicados` |
| CA-5 | `empareja por mensaje de origen aunque el id difiera` |
| CA-6 | `faltantes al ingresar salen del primer pedido_incompleto` |
| CA-7 | `pedido sin pedido_incompleto aporta 0 pares` |
| CA-8 | `pedido sobrante con pedido_incompleto suma FP de faltantes` |
| CA-9 | `falta pedido y pedido sobrante` |
| CA-10 | `diferencia de tipo con el texto exacto` |
| CA-11 | `diferencias de estado, solicitantes (orden) y faltantes (conjunto)` |
| CA-12 | `varias diferencias en orden; sin diferencias → []` |
| CA-13 | `posibles duplicados: candidato resuelto por id de pedido; inexistente no lanza` |
| CA-14 | `errores de lectura coinciden por archivo y motivo` |
| CA-15 | `la evaluación no contiene contenido` (serializa y busca cuerpo, asunto, adjunto y valor de campo plantados) |
| CA-16 | `metrica: denominadores 0 y valores` |
| CA-17 | `entradas vacías` y `no muta los argumentos` (compara con `structuredClone`) |

## Tareas

### T11 · Evaluación (única tarea, no acoplada con otras)

- **Archivos:** `intake/src/evaluar.ts`, `intake/test/evaluar.test.ts`.
- **Estado que escribe:** ninguno.
- **CA:** CA-1 a CA-17.
- **Depende de:** #1 (ya integrado: `tipos.ts`, `ayudas.ts`).
- **Pasos:** (1) escribir los tests de la tabla (rojos); (2) implementar `metrica` y luego `evaluar` siguiendo el algoritmo y D1–D15; (3) correr verificación.
- **Verificación:** `cd intake && npm run typecheck && npm test`
- **Listo cuando:** typecheck y todos los tests en verde, sin cambios fuera de los dos archivos.

## Design Question

Ninguna abierta. Todo se resolvió con el repo y las specs (D1–D15). Única nota para el revisor: D11 (faltantes como conjunto) y D4 (candidato = ID de pedido) interpretan §5.9 donde era ambigua; si Producto quiere que el orden de `faltantes` sea contrato, solo cambia la comparación y el test de CA-11.
