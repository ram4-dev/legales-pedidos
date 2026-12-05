---
task: issue-5-asociacion-orquestacion
type: tareas
repo: legales-pedidos
fuentes: 04-spec-funcional-asociacion.md (CA), 05-spec-tecnica-asociacion.md (§), 03-design-discussion-asociacion.md (D1–D17, RDQ1)
---

# Tareas: asociación y orquestación (issue 5)

Todas las rutas son relativas a `intake/` y los comandos se corren desde ahí. Cada tarea termina con `npm run typecheck && npm test` en verde, además de su comando propio. Se aplican las restricciones de §9 de la [spec técnica](05-spec-tecnica-asociacion.md): sin `enum`, imports con `.ts`, `import type`, guardas por `noUncheckedIndexedAccess`, `node:test` + `node:assert/strict` y solo datos `@empresa.test`. No se toca `src/tipos.ts` (D1), los módulos de #3, `test/ayudas.ts` ni `.github/workflows/`. No se commitea.

**Grupo acoplado G2 (un solo implementador): T8 → T9 → T10.** T9 usa `candidatoDe`, `confianzaDuplicado` y las constantes que crea T8. T10 usa `asociar`, que crea T9, y es el único dueño del estado de la corrida. **T10-E2E** la hace después el tester. Solo consume `procesarBandeja` y `evaluar`, cuyas firmas están congeladas en §2, y no escribe estado. Si encuentra un bug, lo reporta al dueño de G2 en vez de corregir `src/`.

Ayudas que puede definir cada test localmente, sin tocar `test/ayudas.ts`:

```ts
const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test', S = 'sofia.paz@empresa.test',
      D = 'diego.alvarez@empresa.test', A = 'ana.torres@empresa.test';
const en = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const vista = (p: Partial<VistaPedido> & { id: string; mensajes: MensajeEntrante[] }): VistaPedido =>
  ({ tipo: 'nda', solicitantes: [L], hashes: new Set(), ...p });
```

Textos de referencia, ya medidos en el prototipo ([02b](02b-research-texto.md)) con las funciones reales:
- **m01:** «NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos».
- **c01:** «Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail».
- **m02:** «Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias».
- **c02:** «Contrato de servicio con Limpiezas Sur por la limpieza de las oficinas, 12 meses».
- **m03:** «Revisar el contrato que nos mandó Gamma Software S.A. por licencias», con adjunto `sha256: 'aaa'` (T8 usa este texto: 0,75; el E2E usa la redacción ajustada de T10-E2E, que da 0,7).
- **c03:** «Les paso de nuevo el contrato de Gamma Software S.A. para revisar», con el mismo adjunto.
- **m07:** «NDA con Acme Logística S.A. para compartir el pronóstico de ventas».
- **m08:** «NDA con Beta Transportes S.A. para evaluar la integración del sistema de envíos».
- **c07:** «Contrato de servicio con Acme Logística, objeto transporte de muestras, para abastecer el laboratorio».
- **c05:** «Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?».
- **m12:** asunto «Consulta P-0001», cuerpo «¿En qué quedó el pedido?».

---

## T8 · Similitud y confianza (G2)

- **Archivos:** `src/similitud.ts` (crear) y `test/similitud.test.ts` (crear).
- **Estado que escribe:** ninguno. Solo constantes exportadas `PESO_*`, `UMBRAL_*` y `VENTANA_HORAS`.
- **Lee:** 05 previa §5.6 y [spec técnica](05-spec-tecnica-asociacion.md) §2 y §3.
- **Qué hacer:** exportar las constantes, `Candidato`, `jaccard`, `candidatoDe` y `confianzaDuplicado` según §3. Usa `textoDe` y `palabras` de `normalizar.ts`, `clasificar` y `extraerCampos`.
- **Tests (`test/similitud.test.ts`):**
  1. `jaccard`: `{a,b}` contra `{a,b}` da 1, `{a}` contra `{b}` da 0, vacío contra vacío da 0 y `{a,b}` contra `{b,c}` da 1/3.
  2. `candidatoDe(m01)`: `tipo: 'nda'`, `contraparte: 'Acme Logística S.A.'`, `palabras` contiene `acme` y `logistica`, `hashes` vacío. Un mensaje sin contraparte no tiene la clave `contraparte` (`'contraparte' in c === false`).
  3. CA-16: c01 contra la vista `[m01]` da ≥ `UMBRAL_FUSION` (esperado 0,633).
  4. CA-17: c02 contra `[m02]` (tipo `proveedor`, contraparte `Limpiezas Sur S.R.L.`) da ≥ `UMBRAL_FUSION` (0,65).
  5. CA-16: c03 contra `[m03]` con `hashes {'aaa'}` y contraparte `Gamma Software S.A.` da ≥ `UMBRAL_FUSION` (0,75).
  6. CA-18: m07 contra `[m01]` da un valor en `[UMBRAL_REVISION, UMBRAL_FUSION)` (0,45).
  7. CA-19: m08 contra `[m01]` da 0 (contraparte), c07 contra `[m01]` da 0 (tipo) y m02 contra `[m02]` con `recibidoEn` + 10 días da 0 (ventana).
  8. CA-19, borde de ventana: el mismo texto a exactamente `72 * 3_600_000` ms da > 0 y a 72 h + 1 ms da 0.
  9. CA-19: c05 (`desconocido`) contra una vista `tipo: 'nda'` con contraparte `Omega Datos S.A.` y un mensaje que la nombra da > 0. El tipo desconocido no veta.
  10. El resultado tiene como máximo 3 decimales (`Math.round(v * 1000) / 1000 === v`) y `confianzaDuplicado` no modifica la vista (`Object.freeze` de la vista y de sus arrays no rompe).
- **CA:** CA-16, CA-17, CA-18 y CA-19 (unitario).
- **Verificación:** `node --test test/similitud.test.ts && npm run typecheck`.
- **Depende de:** nada nuevo (#3 ya está).

## T9 · Asociación (G2, acoplada a T8)

- **Archivos:** `src/asociar.ts` (crear) y `test/asociar.test.ts` (crear).
- **Estado que escribe:** ninguno. Lee `VistaPedido`.
- **Lee:** 05 previa §5.7 y [spec técnica](05-spec-tecnica-asociacion.md) §4 (**con el cambio de RDQ1 en el paso 1**). En la [spec funcional](04-spec-funcional-asociacion.md): CA-12, CA-13 y CA-14a/b.
- **Qué hacer:** exportar `PATRON_ID = /\bP-\d{4}\b/gi` y `asociar` como en el pseudocódigo de §4. El hilo **no** exige que el remitente sea solicitante. El ID sí lo exige. `PATRON_ID` se usa solo con `matchAll`.
- **Tests (`test/asociar.test.ts`), con vistas armadas a mano y `idOrigen` explícitos (`m01@empresa.test`, `chat:c05`):**
  1. CA-12: hilo de Laura con `hiloOrigen: ['m01@empresa.test']` contra P-0001 (solicitante Laura) devuelve `{ clase: 'existente', pedidoId: 'P-0001', motivo: 'hilo', confianza: 1 }`.
  2. CA-12: `hiloOrigen: ['x@empresa.test', 'm01@empresa.test']` (References) devuelve lo mismo. Un chat con `['chat:c05']` contra el pedido que tiene `chat:c05` devuelve `hilo`.
  3. **CA-14a:** Ana con `hiloOrigen: ['m01@empresa.test']` contra P-0001 (solicitantes `[L]`) devuelve `existente`/`hilo`/1.
  4. CA-14a: el hilo gana sobre el ID. Hilo a P-0001 con asunto `P-0002`, enviado por el solicitante de P-0002, devuelve P-0001 `hilo`.
  5. CA-14a: el hilo gana sobre el duplicado. Ana responde en el hilo de P-0001 con el texto de m02, cuando existe P-0002 con m02, y devuelve P-0001 `hilo`.
  6. CA-14a: un `hiloOrigen` que coincide con mensajes de P-0001 y de P-0002 devuelve P-0001 (D16).
  7. CA-13: Martín, solicitante de P-0002, con asunto `P-0002 datos del NDA` devuelve `id_en_asunto`/1. Con `P-0002` solo en el cuerpo, lo mismo. Con `p-0002` en minúsculas, lo mismo.
  8. CA-13: `P-9999` en el asunto, con el texto c01 y P-0001 = `[m01]`, devuelve `existente`/`duplicado`. Sin parecido, devuelve `{ clase: 'nuevo' }`.
  9. **CA-14b:** m12 (Ana, «Consulta P-0001») contra P-0001 = `[m01]` (solicitante Laura) devuelve exactamente `{ clase: 'nuevo' }`.
  10. **CA-14b:** Ana con asunto `P-0001` y el texto c01, contra P-0001 = `[m01]`, devuelve `existente`/`duplicado` con confianza ≥ `UMBRAL_FUSION`. Sigue a la detección normal (Q1b).
  11. CA-13: el texto `P-0001 y P-0002`, de un remitente que solo es solicitante de P-0002, devuelve P-0002.
  12. CA-16: c01 contra `[P-0001 = m01]` devuelve `existente`/`duplicado`/0,633.
  13. CA-18: m07 contra `[P-0001 = m01]` devuelve `{ clase: 'nuevo', posibleDuplicado: { candidato: 'P-0001', confianza: 0.45 } }`.
  14. CA-18: dos vistas con el mismo contenido (P-0001 y P-0002) y un mensaje que empata devuelven P-0001.
  15. Sin pedidos devuelve `{ clase: 'nuevo' }`. Llamar dos veces seguidas con el mismo mensaje con ID da el mismo resultado (no queda `lastIndex` sucio).
- **CA:** CA-12, CA-13, CA-14a, CA-14b, CA-16 y CA-18 (unitario).
- **Verificación:** `node --test test/asociar.test.ts && npm run typecheck`.
- **Depende de:** T8 (acoplada).

## T10 · Orquestación del Intake (G2, acoplada a T9)

- **Archivos:** `src/intake.ts` (crear) y `test/intake.test.ts` (crear).
- **Estado que escribe:** el estado de la corrida (`pedidos`, `mensajesPorId`, `siguiente`, `derivados` y los seis arrays de salida). Es el único dueño (§1, §5).
- **Lee:** 05 previa §5.8 y [spec técnica](05-spec-tecnica-asociacion.md) §5 (**con el cambio de RDQ1 en el paso 2**) y §6. Toda la [spec funcional](04-spec-funcional-asociacion.md).
- **Qué hacer:** exportar `formatearId` y `procesarBandeja` según §5: orden y repetidos, vistas, pedido nuevo, pedido existente, avisos y eventos con las claves exactas de CA-21.
- **Tests (`test/intake.test.ts`), con `mensaje()` y `recibidoEn: en(n)` explícito y creciente (D4):**
  1. CA-7: `formatearId(1) === 'P-0001'` y `formatearId(12) === 'P-0012'`. `procesarBandeja([])` devuelve los seis arrays vacíos.
  2. CA-7, CA-20: m01 devuelve `P-0001` `recibido`, `solicitantes [L]`, `mensajes [id]`, eventos `['pedido_creado', 'derivado_a_triage']` y una derivación `{ pedidoId, tipo: 'nda', en }`. Dos adjuntos con el mismo `sha256` en el mensaje quedan en uno.
  3. CA-7: dos mensajes sin relación pasados en orden inverso dan P-0001 al de menor `recibidoEn`. Un segundo mensaje con el mismo `idOrigen` no agrega eventos (misma cantidad que con uno solo). El arreglo de entrada no se modifica (`deepEqual` contra una copia previa).
  4. CA-11: un contrato de servicio con Limpiezas Sur S.R.L., «Servicio de limpieza de oficinas», con propósito y sin plazo, devuelve `incompleto`, `pedido_incompleto` con `{ campos: ['plazo'] }` y un aviso con exactamente las claves `pedidoId, para, canal, faltantes, texto, en`. `texto === 'Pedido P-0001: faltan datos (plazo). Responda en este mismo hilo o incluya P-0001 en el asunto o el texto.'`.
  5. CA-12, CA-20: respuesta de la misma persona en el hilo con «Plazo: 6 meses» da `mensaje_asociado` `{ idOrigen, canal, motivo: 'hilo', confianza: 1 }`, `datos_completados` `{ idOrigen, motivo: 'hilo', campos: ['plazo'] }`, `recibido` y una sola derivación.
  6. CA-9, CA-15: c05 da `desconocido`, `faltantes ['tipo']` y un aviso. Una respuesta en el hilo, «Es un NDA para compartir el modelo de datos», da `tipo 'nda'`, `datos_completados` con `campos` que incluye `tipo` y `proposito`, `recibido` y la contraparte de c05 conservada.
  7. CA-15: un pedido NDA con `contraparte` recibe por hilo «Contraparte: Beta Transportes S.A.» y mantiene la original. Un tipo conocido no cambia con un mensaje asociado que tiene señales de otro tipo.
  8. CA-15: proveedor con faltantes `[objeto_servicio, plazo]`. Una respuesta en el hilo con solo «Plazo: 6 meses» emite `pedido_incompleto` `['objeto_servicio']` y un aviso nuevo. Otra respuesta sin datos nuevos no emite ni `pedido_incompleto` ni aviso.
  9. **CA-14a, CA-15:** Martín crea un pedido «Contrato con proveedor Epsilon Catering S.R.L. para ofrecer catering en eventos internos» (faltantes `[objeto_servicio, plazo]`). Ana responde en el hilo con «¿En qué quedó el pedido?»:
     - no se crea pedido y queda `solicitantes [MR, A]`;
     - los eventos nuevos son `['mensaje_asociado', 'solicitante_agregado']`, este último con `{ solicitante: A, motivo: 'hilo', confianza: 1 }`;
     - la fusión es `{ motivo: 'hilo', confianza: 1 }`;
     - no hay aviso nuevo, porque los faltantes no cambiaron (D17).

     Después Martín responde en el hilo con «Plazo: 6 meses»: hay `pedido_incompleto` `['objeto_servicio']` y dos avisos, para MR y para A, en ese orden.
  10. **CA-14a:** Ana responde en el hilo de P-0001 con el texto idéntico a otro pedido P-0002: se asocia a P-0001 por `hilo`. P-0002 no cambia y no hay `posiblesDuplicados`.
  11. **CA-14b:** P-0001 = m01 (Laura). m12 de Ana da `P-0002` `desconocido`, sin fusiones, y P-0001 sigue con `solicitantes [L]`.
  12. **CA-14b, CA-17:** P-0001 = m01 (Laura). Ana con asunto `P-0001` y el texto c01 se fusiona por `duplicado` y emite `solicitante_agregado` `{ solicitante: A, motivo: 'duplicado', confianza }`.
  13. CA-16: m01 y después c01 (Laura) dan 1 pedido, una fusión `duplicado`, `solicitantes [L]` y ningún `solicitante_agregado`.
  14. CA-17: m02 (Martín) y después c02 (Sofía) dan `solicitantes [MR, S]` y `solicitante_agregado` justo después de `mensaje_asociado`.
  15. CA-18: m01 y después m07 (Diego) dan P-0002 con eventos `['pedido_creado', 'posible_duplicado', 'derivado_a_triage']`, `posible_duplicado` `{ idOrigen, candidato: 'P-0001', confianza: 0.45 }` y `posiblesDuplicados[0]` `{ pedidoId: 'P-0002', candidato: 'P-0001', idOrigen, confianza: 0.45 }`. P-0001 sigue con `solicitantes [L]` y un solo mensaje.
  16. CA-20: m01, después c01 y después otra respuesta en el hilo dan exactamente una derivación y un `derivado_a_triage` para P-0001.
  17. CA-21: en una corrida con todos los casos anteriores encadenados, todo evento tiene `actor === 'intake'`, `en` igual al `recibidoEn` de un mensaje de entrada, `Object.keys(detalle)` igual (como conjunto) a las claves de la tabla de CA-21 para su acción y ningún valor `undefined`. Los avisos tienen exactamente sus 6 claves.
- **CA:** CA-7, CA-9, CA-11, CA-12, CA-14a, CA-14b, CA-15, CA-16, CA-17, CA-18, CA-20 y CA-21 (unitario).
- **Verificación:** `node --test test/intake.test.ts && npm run typecheck && npm test`.
- **Depende de:** T9 (acoplada).

## T10-E2E · Recorrido de `procesarBandeja` sobre la demo en memoria (tester)

- **Archivos:** `test/intake.e2e.test.ts` (crear). No toca `src/`.
- **Estado que escribe:** ninguno.
- **Lee:** [spec funcional](04-spec-funcional-asociacion.md) (todos los CA y «Impacto en la demo»), tabla «Bandeja de demo» de la [04 previa](../intake-recepcion/04-spec-funcional-intake.md) y [spec técnica](05-spec-tecnica-asociacion.md) §10.
- **Qué hacer:** armar con `mensaje()` las filas 1–19 de la tabla (sin c08, que es un error de lectura). Usar `idOrigen` `mNN@empresa.test` o `chat:cNN`, `canal` según el prefijo, los textos de referencia de arriba y estos hilos: m05 → `['m04@empresa.test']`, c06 → `['chat:c05']`, m10 → `['m09@empresa.test']`. m06 lleva el asunto «P-0005 datos del NDA» y m12 el asunto «Consulta P-0001». m03 y c03 comparten un adjunto y m10 lleva otro. Fechas `en(10 * fila)`, salvo m11 = `en(10 * 14 * 24 * 6)` (unos 10 días después de m02) y m12 = m11 + 1 h para conservar el orden de IDs. m12 queda fuera de la ventana, lo que no cambia el resultado (J = 0). Ajustes de redacción permitidos (04 previa: «el implementador puede ajustar la redacción»), necesarios para que los faltantes coincidan con la tabla:
  - m03 con «para renovar las licencias de la oficina»;
  - c07 con «Objeto: transporte de muestras» en una línea propia;
  - m09 con «para la consultoría de procesos».

  Pasar el arreglo **mezclado** (por ejemplo, chats primero, como los entrega `bandeja.ts`) a `procesarBandeja` y correr `evaluar(r, [], esperado)` con un `Esperado` inline según la tabla.
- **Tests (prefijo `CA-n:`):**
  1. CA-7: 12 pedidos P-0001..P-0012, cuyo `mensajes[0]` sigue el orden de la tabla. `JSON.stringify` de dos corridas es idéntico.
  2. CA-9, CA-11: 6 pedidos con faltantes al ingresar (P-0004 `[objeto_servicio, plazo]`, P-0005 `[contraparte, proposito]`, P-0006 `[tipo]`, P-0009 `[plazo]`, P-0010 `[documento_adjunto]`, P-0012 `[tipo]`), con un aviso por cada `pedido_incompleto`.
  3. CA-12, CA-13: fusiones `hilo` = {m05→P-0004, c06→P-0006, m10→P-0010} y `id_en_asunto` = {m06→P-0005}.
  4. CA-16, CA-17: fusiones `duplicado` = {c01→P-0001, c02→P-0002, c03→P-0003}. P-0002 tiene `solicitantes [MR, S]` y P-0001 y P-0003 tienen uno solo.
  5. CA-18: `posiblesDuplicados` = [{ pedidoId: 'P-0007', candidato: 'P-0001', idOrigen: 'm07@empresa.test' }].
  6. CA-19: m08, c07 y m11 crean P-0008, P-0009 y P-0011 sin fusión ni posible duplicado.
  7. CA-14b: P-0012 tiene `tipo 'desconocido'` y P-0001 `solicitantes [L]`.
  8. CA-15: P-0006 termina `nda` y `recibido`.
  9. CA-20: 10 derivaciones con `pedidoId` distintos. Incompletos finales: P-0009 y P-0012.
  10. CA-21: todas las claves de `detalle` pertenecen a `DetalleEvento` y ninguna es `undefined`. `JSON.stringify(eventos)` y `JSON.stringify(avisos)` no contienen ningún asunto, ninguna línea de cuerpo de más de 12 caracteres ni ningún valor de `campos` de los pedidos.
  11. `evaluar`: precisión y recall de duplicados = 1, de faltantes al ingresar = 1 y `pedidos.diferencias` vacía.
  12. CA-14a (corrida aparte): m01, c01 y un correo de Ana con `hiloOrigen ['m01@empresa.test']`, asunto «Re: NDA Acme» y cuerpo «¿En qué quedó el pedido?» dan 1 pedido con `solicitantes [L, A]`, una fusión `hilo`/1 y `solicitante_agregado` con motivo `hilo`. Repetir con el cuerpo idéntico a m01: sigue siendo `hilo`, no `duplicado`.
- **CA:** de punta a punta CA-7, CA-9, CA-11, CA-12, CA-13, CA-14a, CA-14b, CA-15, CA-16, CA-17, CA-18, CA-19, CA-20 y CA-21.
- **Verificación:** `node --test test/intake.e2e.test.ts && npm run typecheck && npm test`.
- **Depende de:** T10. Consume la interfaz y no la cambia. Si un caso falla por redacción, se ajusta el texto del test. Si falla por lógica, se reporta a G2.

---

## Cobertura CA → test → tarea

| CA | Tests | Tarea |
|---|---|---|
| CA-7 | I1, I2, I3; E1 | T10, T10-E2E |
| CA-9 | I6; E2 | T10, T10-E2E |
| CA-11 | I4; E2 | T10, T10-E2E |
| CA-12 | A1, A2; I5; E3 | T9, T10, T10-E2E |
| CA-13 | A7, A8, A11; E3 | T9, T10-E2E |
| CA-14a | A3–A6; I9, I10; E12 | T9, T10, T10-E2E |
| CA-14b | A9, A10; I11, I12; E7 | T9, T10, T10-E2E |
| CA-15 | I6, I7, I8, I9; E8 | T10, T10-E2E |
| CA-16 | S3, S5; A12; I13; E4 | T8, T9, T10, T10-E2E |
| CA-17 | S4; I12, I14; E4 | T8, T10, T10-E2E |
| CA-18 | S6; A13, A14; I15; E5 | T8, T9, T10, T10-E2E |
| CA-19 | S7, S8, S9, S1; E6 | T8, T10-E2E |
| CA-20 | I2, I5, I16; E9 | T10, T10-E2E |
| CA-21 | I17; E10 | T10, T10-E2E |

(S = `similitud.test.ts`, A = `asociar.test.ts`, I = `intake.test.ts`, E = `intake.e2e.test.ts`; el número es el ítem de la lista de tests de cada tarea.)

**Fuera de este issue (T12/T13):** CLI, `fixtures/bandeja-demo` en disco, `esperado.json`, `escenario.test.ts`, `privacidad.test.ts` (CA-22, CA-24), actualizar CA-14 en la 04 previa y §5.7/§6 en la 05 previa, y un eventual caso de hilo ajeno en la demo.
