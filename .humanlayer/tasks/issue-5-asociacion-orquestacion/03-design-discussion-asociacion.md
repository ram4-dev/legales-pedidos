---
task: issue-5-asociacion-orquestacion
type: design-discussion
repo: legales-pedidos
branch: agent/issue-5-intake-asociacion-y-orquestacion-duplica-9y5v
sha: 9feed48
---

# Design discussion: asociación y orquestación del Intake

Se apoya en el diseño y las specs del Intake completo, que tienen precedencia y no se reabren: [03-design-discussion-intake](../intake-recepcion/03-design-discussion-intake.md) (Q3, Q4), [04-spec-funcional-intake](../intake-recepcion/04-spec-funcional-intake.md) (CA-7, CA-9, CA-11..CA-21, bandeja de demo), [05-spec-tecnica-intake](../intake-recepcion/05-spec-tecnica-intake.md) (§1, §4, §5.6–§5.8, §6) y [06-tareas-intake](../intake-recepcion/06-tareas-intake.md) (T8, T9, T10). Acá solo quedan los huecos que el research y el prototipo encontraron.

## Summary of change request

Implementar `similitud.ts` (§5.6), `asociar.ts` (§5.7) e `intake.ts` (§5.8) con sus tests, para que `procesarBandeja(mensajes)` devuelva un `ResultadoIntake` con pedidos, fusiones, posibles duplicados, derivaciones, avisos y eventos. Es el grupo acoplado G2 (T8 → T9 → T10): lo hace un solo implementador.

## Current State

- `intake/src/tipos.ts:1-102` es idéntico a §4 (verificado con `diff`, [02-research](02-research-asociacion.md)). Ya existen `VistaPedido`, `Asociacion`, `DetalleEvento` (con `cuerpo?/asunto?/adjuntos?: never`) y `ResultadoIntake`.
- `normalizar.ts` ofrece `textoDe`, `palabras` y `mismaContraparte`, pero no `jaccard`. `clasificar`, `extraerCampos` y `camposFaltantes` se comportan como §5.3–§5.5 ([02b](02b-research-texto.md)).
- No existen `similitud.ts`, `asociar.ts`, `intake.ts`, `cli.ts` ni `fixtures/`. `evaluar.ts` ya consume `ResultadoIntake`: compara `solicitantes` en orden, usa solo fusiones `duplicado`, toma `candidato` como ID de pedido y el primer `pedido_incompleto` de cada pedido (`evaluar.ts:44-98`).
- `bandeja.ts` entrega primero los correos y después los chats, en orden alfabético. El orden cronológico es responsabilidad de `intake.ts`.
- Baseline: typecheck y 113 tests en verde.

## Desired End State

Se cumplen T8, T9 y T10 tal como están escritos, con las precisiones de "Decisiones tomadas" y la resolución de DQ1 (RDQ1), que ajusta la parte de hilo de CA-14. `cd intake && npm run typecheck && npm test` queda en verde. `tipos.ts` y los módulos de #3 no cambian.

## What we're not doing

- `cli.ts`, `resumen.ts`, `fixtures/bandeja-demo` ni la recalibración final de umbrales: son T12 y T13.
- Cambiar `tipos.ts`, `normalizar.ts`, `clasificar.ts`, `extraer.ts`, `validar.ts`, `evaluar.ts` o `test/regex-seguras.test.ts`.
- Deshacer fusiones o resolver posibles duplicados (fuera de alcance según 04).
- Ajustar la redacción de los mensajes de la demo. En el prototipo, m03, c07 y m09 sacan faltantes distintos de la tabla porque el texto se reconstruyó sin «para …» ni «Objeto:». Es redacción de T13 (04:217), no lógica de este issue.

## Proposed End State Architecture

**Forma de los datos.** El límite externo ya se decidió en §1, Forma A: `procesarBandeja(readonly MensajeEntrante[]): ResultadoIntake`, con el estado local a la función. El límite interno `intake → asociar → similitud` tenía dos formas posibles:

- **A (elegida):** `asociar(m, vistas: readonly VistaPedido[])` y `confianzaDuplicado(c: Candidato, p: VistaPedido)`. `intake.ts` arma una vista de solo lectura por pedido (`contraparte = campos.contraparte`, `mensajes` completos tomados de `mensajesPorId`, `hashes` desde `pedido.adjuntos`) y es el único que escribe.
- **B:** `asociar(m, pedidos: Pedido[], mensajesPorId: Map<…>)`. Obliga a `asociar` a conocer el índice interno del orquestador y le da acceso de escritura a `Pedido`.

Gana A: un solo dueño del estado, el tipo ya existe en `tipos.ts:69-76` y quien llama sabe menos. Rearmar las vistas en cada mensaje cuesta O(n²) en el peor caso, irrelevante para unos 20 mensajes.

**Reglas de asociación (con RDQ1).** El orden de §5.7 se mantiene: hilo → ID → duplicado.

1. **Hilo:** el primer pedido, en orden de creación, que tenga un mensaje cuyo `idOrigen` esté en `m.hiloOrigen`. **No se exige que el remitente sea solicitante.** Devuelve `existente`/`hilo`/1, sin pasar por la detección de duplicados y sin crear pedido.
2. **ID en asunto o texto:** igual que §5.7. Se exige que el remitente sea solicitante (CA-14 se mantiene para el ID).
3. **Duplicado:** igual que §5.7. Incluye los mensajes que citan un ID ajeno y no tienen hilo de ningún pedido.

**Dentro de `intake.ts`.** Un objeto `estado` local (`pedidos`, `mensajesPorId`, `siguiente`, `derivados` y los seis arrays de salida) que reciben funciones privadas del módulo (`crearPedido`, `aplicarExistente`, `emitir`, `avisar`, `derivar`). Solo se exportan `formatearId` y `procesarBandeja`. El flujo y el orden de eventos son los de §5.8, con un único cambio en el paso 2. Antes decía «si `motivo === 'duplicado'` y el remitente no es solicitante». Ahora dice «si el remitente no es solicitante»: se agrega al final y se emite `solicitante_agregado` {solicitante, motivo, confianza}, con motivo `hilo` y confianza 1, o motivo `duplicado` y su confianza. Con `id_en_asunto` el remitente ya es solicitante por construcción, así que la condición no cambia nada en ese caso.

**Validación con prototipo.** `scratchpad/proto-asociar.ts` implementa §5.6/§5.7 de forma mínima sobre las funciones reales de `src/` y procesa los 19 mensajes de la demo con textos reconstruidos. Resultado: 12 pedidos (P-0001..P-0012 en el orden de la tabla), 3 fusiones `duplicado` (0,633, 0,65 y 0,75), 3 `hilo`, 1 `id_en_asunto`, 1 posible duplicado (m07 → P-0001, 0,45), m08 y c07 sin fusión (por veto), m11 fuera de ventana, m12 no se asocia a P-0001, y c06 reclasifica P-0006 a `nda`. `scratchpad/proto-asociar-dq1.ts` aplica RDQ1: hilo sin chequear solicitante, y suma a cualquier remitente que no lo sea. La salida de la demo es idéntica (`diff` vacío en esas 19 líneas). Los cuatro casos G1–G4 (Ana responde en el hilo de m01) pasan a `P-0001 hilo 1` con 2 solicitantes. Antes daban: pedido nuevo, posible duplicado 0,488, duplicado 0,738 y duplicado 0,738.

## Decisiones tomadas

| # | Decisión | Evidencia / motivo |
|---|---|---|
| D1 | No se toca `tipos.ts`. `Candidato` se exporta desde `similitud.ts` (§5.6). | `diff` de tipos contra §4 sin diferencias (02-research). |
| D2 | Pesos, umbrales y `VENTANA_HORAS` quedan como en §5.6. | Prototipo: los 7 casos de T8 caen donde corresponde (duplicados entre 0,633 y 0,75; zona gris en 0,45; vetos en 0). |
| D3 | Orden: se copia el array y se ordena por `recibidoEn` y después por `idOrigen`, con comparación de strings `<`/`>`, sin `localeCompare`. Si el `idOrigen` ya se vio, se ignora sin eventos. | `recibidoEn` es ISO UTC de `toISOString` (02-research P4), así que el orden lexicográfico coincide con el cronológico y no depende del locale. |
| D4 | En los tests de `intake`, cada mensaje lleva un `recibidoEn` explícito y creciente. | `mensaje()` usa siempre la misma fecha e `idOrigen` `msg-N@empresa.test` con un contador global (`test/ayudas.ts:3-18`): `msg-10` queda antes que `msg-9` y el desempate rompe el orden esperado. |
| D5 | `solicitantes` arranca con el remitente del origen. Solo `solicitante_agregado` agrega uno, siempre al final y sin repetir. | CA-17 («después de Martín») y `evaluar.ts:44-62`, que compara en orden. |
| D6 | Los adjuntos se deduplican por `sha256`, también dentro de un mismo mensaje, y se queda la primera aparición. `documento_adjunto` cuenta `pedido.adjuntos.length` después de deduplicar. `VistaPedido.hashes` sale de `pedido.adjuntos`. | `Pedido.adjuntos` es «sin repetir sha256» (§4). Así, un PDF reenviado no infla nada. |
| D7 | Reclasificación: solo si `tipo === 'desconocido'`, con `clasificar(pedido.mensajes.map(id => textoDe(mensajesPorId.get(id))).join('\n'))` en orden de llegada, después de agregar el mensaje actual. Los campos se extraen solo del mensaje actual. | `extraerCampos` saca los cuatro campos sin importar el tipo (§5.3), así que los mensajes anteriores ya aportaron los suyos al crearse. Prototipo c05/c06: P-0006 pasa a `nda`, con `contraparte` del primero y `proposito` del segundo. |
| D8 | Un pedido `recibido` no vuelve a `incompleto`. `derivados` queda como guarda adicional. | El tipo conocido no cambia (CA-15) y campos y adjuntos solo crecen: los faltantes de un tipo conocido nunca aumentan. |
| D9 | `detalle` se arma como literal con las claves exactas de §5.8 por acción, sin spread de mensajes ni claves con `undefined`. El test recorre todos los eventos y exige `Object.keys(detalle) ⊆ CLAVES_DETALLE`, además de `deepEqual` por caso. | Ticket y CA-21. `assert.deepStrictEqual` distingue una clave ausente de una clave en `undefined`. |
| D10 | `PATRON_ID` busca con `matchAll`/`match`, nunca con `.test()` (la `g` deja `lastIndex` sucio). Recorre primero `m.asunto` y después `m.cuerpo`, cada uno con `toUpperCase()`. `formatearId` usa `padStart(4, '0')`. | §5.7. Riesgo conocido de `lastIndex` en una regex global compartida. |
| D11 | Ventana: `Math.abs(Date.parse(a) - Date.parse(b)) <= VENTANA_HORAS * 3_600_000` (inclusiva). Empate de confianza: gana el pedido creado antes (se recorre en orden de creación y solo se reemplaza con `>`). | §5.6 paso 1 («o menos») y §5.7 paso 3. |
| D12 | Canal del aviso: el del último mensaje de ese solicitante en el pedido. Como respaldo, `m.canal`. Un aviso por solicitante, en el orden de `solicitantes`, con el texto fijo de §5.8. | El texto dice «responda en este mismo hilo», y cada solicitante tiene su hilo en el canal que usó. Al crear el pedido coincide con `m.canal`. Ningún consumidor lee el canal (`evaluar.ts`). |
| D13 | Un solicitante que entra por duplicado a un pedido `incompleto` no recibe aviso propio si los faltantes no cambian. | Literal de CA-15 («si la lista no cambió, no se repite el aviso»). Ningún caso de la demo lo ejercita. |
| D14 | *(Reemplazada por RDQ1.)* Hilo: se asocia aunque el remitente no sea solicitante, y se lo suma. ID ajeno sin hilo: no asocia y sigue a la detección de duplicados normal, que puede fusionar y sumar por Q4 o crear un pedido nuevo, con o sin posible duplicado. | RDQ1. |
| D16 | Si `m.hiloOrigen` coincide con mensajes de varios pedidos, gana el primero en orden de creación, sea o no el remitente solicitante de cada uno. | §5.7 paso 1 sin el filtro. Con RDQ1 todos los mensajes de un hilo terminan en el mismo pedido, así que el caso solo aparece con hilos armados a mano. |
| D17 | Quien se suma por hilo recibe avisos como cualquier solicitante y con la misma regla de D13: si el pedido está `incompleto` y la lista de faltantes no cambia, no recibe aviso al sumarse. Si después cambia, recibe el aviso con los demás. | Respuesta del dueño («recibe avisos como cualquier solicitante») y CA-15. |
| D15 | Tests unitarios con `VistaPedido` armadas a mano en `asociar`/`similitud`, y con `mensaje()` en `intake`. Los textos de la demo se usan redactados como en 02b (04:217 permite ajustarlos). | Patrones de 02-research P6 y T8–T10. |

## Design Questions

_(ninguna abierta)_

## Resolved Design Questions

### RDQ1 · ¿Puede un no solicitante que responde en el hilo, o cita el ID, terminar sumado por duplicado?

**Respuesta del dueño (ram4-dev), literal:** «los pedidos nuevos solo van a venir de mensajes nuevos, no de hilos, así que nunca se tiene que tomar un duplicado de ahí. Luego si por alguna razón una persona distinta puede responder un pedido significa que esa persona también tiene permisos para saber la info (pero igualmente se chequea de forma individual)».

**Aclaraciones del dueño:**
- **Q1a, hilo.** Un mensaje que responde en el hilo de un pedido (algún `idOrigen` de un mensaje del pedido está en `m.hiloOrigen`) se asocia por `hilo` aunque el remitente no sea solicitante. Nunca pasa por la detección de duplicados ni crea un pedido nuevo. Si el remitente no es solicitante, se suma al final de `solicitantes` y se emite `solicitante_agregado` (motivo `hilo`, confianza 1). Recibe avisos como cualquier solicitante. Esto reemplaza la parte de hilo de CA-14. El acceso al contenido lo sigue decidiendo la API de permisos.
- **Q1b, ID.** Un mensaje nuevo, sin hilo de ningún pedido, que cita el ID de un pedido del que el remitente no es solicitante: se mantiene CA-14. El ID no lo asocia y el mensaje sigue a la detección de duplicados normal. Si supera el umbral, puede fusionarse y sumar al remitente por Q4. Si no, termina en pedido nuevo o en posible duplicado.

**Resolución:** ninguna de las opciones A, B o C tal como estaban. Para el hilo, se asocia siempre (opción nueva). Para el ID, se aplica A, el literal de la spec. Cambios que esto implica:
- Spec funcional de este issue: CA-14 ajustado (CA-14a hilo, CA-14b ID).
- Spec técnica de este issue: delta de §5.7 paso 1, §5.8 paso 2 y §6 «Acceso por ID o hilo».
- Demo: no cambia (prototipo `proto-asociar-dq1.ts`, `diff` vacío). Ningún mensaje de la tabla responde en un hilo ajeno. m12 cita P-0001 sin hilo y sigue en P-0012 (J = 0).
- Riesgo aceptado: `hiloOrigen` sale de `In-Reply-To`/`References`, que el remitente puede escribir a mano si conoce un `Message-ID`, o de un `hilo` de chat. Lo mitigan dos cosas: la traza en `solicitante_agregado` (motivo `hilo`) y el chequeo individual de la API de permisos, que está fuera del Intake.

**Contexto original de la pregunta.** CA-14 impide asociar por hilo o por ID a quien no es solicitante, con el motivo de que «conocer un ID no puede dar acceso al estado de un pedido ajeno». Pero ese mensaje sigue a la detección de duplicados, y por Q4 un duplicado con confianza alta suma al remitente. El prototipo muestra que el bloqueo se esquiva fácil: si Ana responde en el hilo de m01 con un asunto «Re: NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos» y cuerpo «¿En qué quedó?» (caso G3), o pega el texto sin `>` (G4), la confianza es 0,738. Se fusiona y Ana queda como solicitante. Con un asunto corto «Re: NDA Acme» y la cita con `>`, no pasa nada (G1). Con un asunto que incluye la contraparte, cae en zona gris, 0,488 (G2). Es una decisión de permisos y ninguna prueba la resuelve.

- **A. Literal de la spec.** Se evalúa como cualquier duplicado y, si supera `UMBRAL_FUSION`, se fusiona y se suma.
  Trade-off: no cambia ninguna spec, pero una respuesta que copia el asunto le da acceso al estado a quien CA-14 quería dejar afuera.
- **B. Tope en posible duplicado (recomendada).** Si `m.hiloOrigen` o un ID de `m` apuntan al pedido P y el remitente no es solicitante de P, el resultado contra P nunca pasa de `{ clase: 'nuevo', posibleDuplicado }`: se crea un pedido nuevo y Legales decide. Los demás pedidos se evalúan normal.
  Trade-off: cierra el atajo sin esconder el caso. El costo es que un compañero que responde «a todos» con el mismo pedido no se suma solo: queda un pedido extra marcado. Son unas 5 líneas en `asociar.ts`, un test más en T9 y otro en T10. La demo no cambia (m12 tiene J = 0 contra P-0001).
- **C. Excluir P de la comparación.** Se crea un pedido nuevo sin marca.
  Trade-off: la más estricta, pero esconde un posible duplicado real y Legales no se entera.

## Patterns to follow

- Imports con `.ts`, `import type` para los tipos, sin `enum` ni parameter properties (`tsconfig.json`: `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`). Por eso los accesos `mensajesPorId.get(id)` y `arr[0]` necesitan guarda.
- Tests: `test(...)` plano de `node:test`, `assert` de `node:assert/strict`, nombres en español y `mensaje(parcial)` de `test/ayudas.ts` (con `recibidoEn` explícito, D4). Verificación: `cd intake && npm run typecheck && npm test`, y por módulo `node --test test/similitud.test.ts` (después `asociar` e `intake`).
- Datos: solo personas y empresas ficticias con `@empresa.test`, nada a servicios externos y sin tocar `.github/workflows/`.
- Prototipo de referencia (descartable, fuera de `src`): `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-5-intake-as-48c9be3c31fa7266/0c04cf1f-be90-4d3c-b4ef-2d3e44f20edb/scratchpad/proto-asociar.ts` (`node proto-asociar.ts`). Variante con RDQ1: `proto-asociar-dq1.ts` en la misma carpeta.
